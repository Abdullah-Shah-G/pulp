/**
 * PDF compression helpers.
 *
 * Mode "rasterise" is fully handled here in pure-ish code: every selected page
 * is rendered to a canvas by the caller-supplied renderer, encoded as JPEG at
 * the chosen quality, and the output PDF is rebuilt with one JPEG image per
 * page (text becomes part of the image). That is ideal for scans.
 *
 * Mode "optimise" walks image XObjects and replaces large Flate/JPEG streams
 * with smaller JPEG encodings produced by the supplied encoder, keeping text
 * selectable. It reports honestly when nothing got smaller.
 */

import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  decodePDFRawStream,
} from "pdf-lib";
import { inflateSync } from "fflate";

export interface JpegCandidate {
  width: number;
  height: number;
  /** Encoded JPEG bytes. */
  bytes: Uint8Array;
}

export type JpegEncoder = (rgba: Uint8ClampedArray, width: number, height: number, quality: number) => Promise<JpegCandidate>;

export interface OptimiseOptions {
  /** JPEG quality 0..1 for re-encoded images. */
  quality: number;
  /** Skip images whose pixel count is below this (tiny logos don't help). */
  minPixels?: number;
  /** Only attempt images whose existing stream is at least this many bytes. */
  minStreamBytes?: number;
  /** Encode the image using the browser canvas (injected so tests stay pure). */
  encodeJpeg: JpegEncoder;
}

export interface OptimisedImage {
  name: string;
  page: number;
  before: number;
  after: number;
  width: number;
  height: number;
  action: "recompressed" | "kept";
  reason?: string;
}

export interface OptimiseResult {
  bytes: Uint8Array;
  beforeBytes: number;
  afterBytes: number;
  images: OptimisedImage[];
  recompressed: number;
  kept: number;
  skipped: number;
}

export interface BuildRasterPdfOptions {
  /** JPEG bytes for each page in order. */
  pages: Array<{ widthPx: number; heightPx: number; widthPt: number; heightPt: number; jpeg: Uint8Array }>;
}

/** Build a PDF whose pages are the supplied full-page JPEGs. */
export async function buildRasterPdf(options: BuildRasterPdfOptions): Promise<Uint8Array> {
  if (options.pages.length === 0) throw new Error("There are no pages to build a PDF from.");
  const doc = await PDFDocument.create();
  for (const spec of options.pages) {
    if (spec.jpeg.length === 0) throw new Error("A raster page has no JPEG data.");
    const image = await doc.embedJpg(spec.jpeg);
    const page = doc.addPage([spec.widthPt, spec.heightPt]);
    page.drawImage(image, { x: 0, y: 0, width: spec.widthPt, height: spec.heightPt });
  }
  doc.setProducer("All For One");
  doc.setCreator("All For One");
  return doc.save();
}

function nameOf(value: unknown): string {
  try {
    if (value && typeof (value as { asString?: () => string }).asString === "function") {
      return (value as { asString: () => string }).asString();
    }
  } catch {
    // ignore
  }
  return "";
}

function num(dict: PDFDict, key: string): number | undefined {
  try {
    const value = dict.lookup(PDFName.of(key));
    if (value instanceof PDFNumber) return value.asNumber();
  } catch {
    // ignore
  }
  return undefined;
}

function filterList(dict: PDFDict): string[] {
  try {
    const filter = dict.lookup(PDFName.of("Filter"));
    if (filter instanceof PDFName) return [filter.asString().replace(/^\//, "")];
    if (filter instanceof PDFArray) {
      const out: string[] = [];
      for (let index = 0; index < filter.size(); index += 1) out.push(nameOf(filter.lookup(index)).replace(/^\//, ""));
      return out;
    }
  } catch {
    // ignore
  }
  return [];
}

function colorSpaceName(dict: PDFDict): string {
  try {
    const cs = dict.lookup(PDFName.of("ColorSpace"));
    if (cs instanceof PDFName) return cs.asString();
    if (cs instanceof PDFArray) {
      const first = nameOf(cs.lookup(0));
      if (first === "/ICCBased") {
        const stream = cs.lookup(1);
        const n = stream instanceof PDFStream ? num(stream.dict, "N") : undefined;
        if (n === 1) return "/DeviceGray";
        if (n === 4) return "/DeviceCMYK";
        return "/DeviceRGB";
      }
      return first || "unknown";
    }
  } catch {
    // ignore
  }
  return "unknown";
}

interface GatheredImage {
  page: number;
  name: string;
  ref: PDFRef;
  stream: PDFRawStream;
}

function gatherImages(doc: PDFDocument, pages: Set<number>): GatheredImage[] {
  const found: GatheredImage[] = [];
  const seen = new Set<number>();
  const visit = (resources: PDFDict | undefined, pageNumber: number, depth: number) => {
    if (!resources || depth > 4) return;
    let xObjects: PDFDict | undefined;
    try {
      const value = resources.lookup(PDFName.of("XObject"));
      if (value instanceof PDFDict) xObjects = value;
    } catch {
      return;
    }
    if (!xObjects) return;
    for (const [key, value] of xObjects.entries()) {
      const ref = value instanceof PDFRef ? value : undefined;
      if (!ref) continue;
      const id = ref.objectNumber;
      if (seen.has(id)) continue;
      const object = doc.context.lookup(ref);
      if (!(object instanceof PDFRawStream)) continue;
      const subtype = nameOf(object.dict.lookup(PDFName.of("Subtype")));
      if (subtype === "/Form") {
        seen.add(id);
        let nested: PDFDict | undefined;
        try {
          const value = object.dict.lookup(PDFName.of("Resources"));
          if (value instanceof PDFDict) nested = value;
        } catch {
          nested = undefined;
        }
        visit(nested, pageNumber, depth + 1);
        continue;
      }
      if (subtype !== "/Image") continue;
      seen.add(id);
      found.push({ page: pageNumber, name: key.asString().replace(/^\//, ""), ref, stream: object });
    }
  };
  const total = doc.getPageCount();
  for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
    if (!pages.has(pageNumber)) continue;
    let resources: PDFDict | undefined;
    try {
      resources = doc.getPage(pageNumber - 1).node.Resources();
    } catch {
      resources = undefined;
    }
    visit(resources, pageNumber, 0);
  }
  return found;
}

function decodeToRgba(stream: PDFRawStream, filters: string[]): { rgba: Uint8ClampedArray; width: number; height: number } | null {
  const width = num(stream.dict, "Width") ?? 0;
  const height = num(stream.dict, "Height") ?? 0;
  const bpc = num(stream.dict, "BitsPerComponent") ?? 8;
  const colorSpace = colorSpaceName(stream.dict);
  if (width < 1 || height < 1 || bpc !== 8) return null;
  if (colorSpace !== "/DeviceRGB" && colorSpace !== "/DeviceGray" && colorSpace !== "/DeviceCMYK") return null;

  let pixels: Uint8Array;
  try {
    if (filters.length === 1 && filters[0] === "FlateDecode") pixels = inflateSync(stream.contents);
    else pixels = decodePDFRawStream(stream).decode();
  } catch {
    try {
      pixels = decodePDFRawStream(stream).decode();
    } catch {
      return null;
    }
  }

  const channels = colorSpace === "/DeviceGray" ? 1 : colorSpace === "/DeviceCMYK" ? 4 : 3;
  const expected = width * height * channels;
  if (pixels.length < expected) return null;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    const src = index * channels;
    const dst = index * 4;
    if (channels === 1) {
      const g = pixels[src]!;
      rgba[dst] = g;
      rgba[dst + 1] = g;
      rgba[dst + 2] = g;
      rgba[dst + 3] = 255;
    } else if (channels === 3) {
      rgba[dst] = pixels[src]!;
      rgba[dst + 1] = pixels[src + 1]!;
      rgba[dst + 2] = pixels[src + 2]!;
      rgba[dst + 3] = 255;
    } else {
      // CMYK → RGB (simple conversion; PDFs may carry CMYK profiles).
      const c = pixels[src]! / 255;
      const m = pixels[src + 1]! / 255;
      const y = pixels[src + 2]! / 255;
      const k = pixels[src + 3]! / 255;
      rgba[dst] = Math.round(255 * (1 - c) * (1 - k));
      rgba[dst + 1] = Math.round(255 * (1 - m) * (1 - k));
      rgba[dst + 2] = Math.round(255 * (1 - y) * (1 - k));
      rgba[dst + 3] = 255;
    }
  }
  return { rgba, width, height };
}

/**
 * DCT-encoded pixels can't be decoded without a JPEG decoder; the caller can
 * pass a pre-decoded JPEG (from the browser's ImageDecoder/canvas) through
 * `decodeJpegPixels`. For purity this optimiser only recompresses Flate/raw
 * 8-bit gray/RGB/CMYK images; already-JPEG streams are counted as kept.
 */
export async function optimisePdfImages(bytes: Uint8Array, options: OptimiseOptions): Promise<OptimiseResult> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const pages = new Set<number>();
  for (let number = 1; number <= doc.getPageCount(); number += 1) pages.add(number);
  const images = gatherImages(doc, pages);
  const minPixels = options.minPixels ?? 4_000;
  const minStreamBytes = options.minStreamBytes ?? 8 * 1024;
  const results: OptimisedImage[] = [];
  let recompressed = 0;
  let kept = 0;
  let skipped = 0;

  for (const image of images) {
    const { stream } = image;
    const width = num(stream.dict, "Width") ?? 0;
    const height = num(stream.dict, "Height") ?? 0;
    const filters = filterList(stream.dict);
    const before = stream.contents.length;
    const base = { name: image.name, page: image.page, before, after: before, width, height };
    const hasMask = Boolean(stream.dict.get(PDFName.of("SMask")) ?? stream.dict.get(PDFName.of("Mask")));
    const isJpeg = filters.some((filter) => filter === "DCTDecode" || filter === "DCT");
    const flateOnly = filters.length === 1 && filters[0] === "FlateDecode";

    if (width * height < minPixels) {
      skipped += 1;
      results.push({ ...base, action: "kept", reason: "Too small to be worth re-encoding." });
      continue;
    }
    if (before < minStreamBytes && !isJpeg) {
      skipped += 1;
      results.push({ ...base, action: "kept", reason: "Stream is already small." });
      continue;
    }
    if (!flateOnly) {
      kept += 1;
      results.push({
        ...base,
        action: "kept",
        reason: isJpeg ? "Already JPEG — left as is." : `Filter ${filters.join(", ") || "none"} isn't re-encoded here.`,
      });
      continue;
    }
    const decoded = decodeToRgba(stream, filters);
    if (!decoded) {
      kept += 1;
      results.push({ ...base, action: "kept", reason: "Couldn't decode this image's pixels." });
      continue;
    }
    let encoded: JpegCandidate;
    try {
      encoded = await options.encodeJpeg(decoded.rgba, decoded.width, decoded.height, options.quality);
    } catch {
      kept += 1;
      results.push({ ...base, action: "kept", reason: "JPEG encoding failed for this image." });
      continue;
    }
    if (encoded.bytes.length >= before) {
      kept += 1;
      results.push({ ...base, action: "kept", reason: "Re-encoding wouldn't be smaller." });
      continue;
    }
    // JPEG supports 1 or 3 components; DeviceGray is fine, CMYK becomes RGB.
    const jpegDict = doc.context.obj({
      Type: "XObject",
      Subtype: "Image",
      Width: decoded.width,
      Height: decoded.height,
      ColorSpace: "DeviceRGB",
      BitsPerComponent: 8,
      Filter: "DCTDecode",
    });
    if (hasMask) {
      const smask = stream.dict.get(PDFName.of("SMask"));
      if (smask) jpegDict.set(PDFName.of("SMask"), smask);
    }
    const replacement = PDFRawStream.of(jpegDict, encoded.bytes);
    doc.context.assign(image.ref, replacement);
    recompressed += 1;
    results.push({ ...base, action: "recompressed", after: encoded.bytes.length });
  }

  const out = await doc.save();
  return {
    bytes: out,
    beforeBytes: bytes.length,
    afterBytes: out.length,
    images: results,
    recompressed,
    kept,
    skipped,
  };
}
