/**
 * Best-effort extraction of embedded images from PDFs. Walks each page's
 * XObject resources (including nested Form XObjects), copies JPEG streams out
 * byte-for-byte when they aren't wrapped in another filter, and inflates
 * Flate-encoded 8-bit gray/RGB bitmaps so they can be saved as PNGs (the UI
 * decodes the BMPS we hand back via a canvas).
 *
 * The heavy lifting is pdf-lib's decoder + fflate's inflate; no new dependency
 * and no worker.
 */

import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  decodePDFRawStream,
  type PDFDocument,
  type PDFPage,
} from "pdf-lib";
import { inflateSync } from "fflate";

export interface PdfImageEntry {
  /** Resource name, e.g. "Im0". */
  name: string;
  /** 1-based page where the XObject was first found. */
  page: number;
  kind: "jpeg" | "bmp" | "unsupported";
  /** Encoded bytes ready for Blob(): JPEG as stored, BMP for decoded bitmaps. */
  bytes?: Uint8Array;
  /** MIME type for bytes (image/jpeg or image/bmp). */
  mime?: string;
  width: number;
  height: number;
  bitsPerComponent: number;
  colorSpace: string;
  /** True when an /SMask or /Mask is attached (the mask isn't applied). */
  hasMask: boolean;
  /** Why an image was skipped, or a note about what was decoded. */
  note?: string;
  /** Object number when the stream is indirect; used to de-duplicate shared XObjects. */
  refId?: number;
  /** File extension without the dot. */
  extension: string;
}

export interface ExtractImagesOptions {
  /** Only pages whose 1-based number is in this set. Defaults to every page. */
  pages?: Set<number>;
  /** Stop after collecting this many images (default 200). */
  maxImages?: number;
}

const JPEG_FILTERS = new Set(["DCTDecode", "DCT"]);
const FLATE_FILTERS = new Set(["FlateDecode", "Fl"]);

function nameOf(value: unknown): string {
  try {
    if (value && typeof (value as { asString?: () => string }).asString === "function") {
      return (value as { asString: () => string }).asString();
    }
  } catch {
    // Ignore malformed values and fall through.
  }
  return "";
}

function numberIn(dict: PDFDict, key: string): number | undefined {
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
        const n = stream instanceof PDFStream ? numberIn(stream.dict, "N") : undefined;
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

/** Inflate a Flate/unfiltered bitmap with fflate, falling back to pdf-lib's decoder. */
function decodeStreamPixels(stream: PDFRawStream, unfiltered: boolean, filters: string[]): Uint8Array | null {
  try {
    if (unfiltered) return stream.contents;
    if (filters.length === 1 && filters[0] === "FlateDecode") return inflateSync(stream.contents);
    return decodePDFRawStream(stream).decode();
  } catch {
    // Fallback for streams where the zlib wrapper or PDF predictor differs from what fflate expects.
    try {
      return unfiltered ? stream.contents : decodePDFRawStream(stream).decode();
    } catch {
      return null;
    }
  }
}

function toSlug(value: string): string {
  return value.replace(/^\//, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "") || "image";
}

/** Wrap raw 8-bit gray or RGB pixels as a 24-bit (uncompressed) BMP. */
export function pixelsToBmp(pixels: Uint8Array, width: number, height: number, channels: 1 | 3): Uint8Array {
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const pixelBytes = rowSize * height;
  const out = new Uint8Array(54 + pixelBytes);
  const view = new DataView(out.buffer);
  out[0] = 0x42; // B
  out[1] = 0x4d; // M
  view.setUint32(2, out.length, true);
  view.setUint32(10, 54, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  view.setUint32(30, 0, true);
  view.setUint32(34, pixelBytes, true);
  view.setInt32(38, 2835, true);
  view.setInt32(42, 2835, true);
  for (let y = 0; y < height; y += 1) {
    const srcRow = y * width * channels;
    const dstRow = 54 + (height - 1 - y) * rowSize; // BMP rows are stored bottom-up
    for (let x = 0; x < width; x += 1) {
      const src = srcRow + x * channels;
      const r = pixels[src]!;
      const g = channels === 3 ? pixels[src + 1]! : r;
      const b = channels === 3 ? pixels[src + 2]! : r;
      const dst = dstRow + x * 3;
      out[dst] = b;
      out[dst + 1] = g;
      out[dst + 2] = r;
    }
  }
  return out;
}

function inspectStream(name: string, page: number, refId: number | undefined, stream: PDFStream): PdfImageEntry | null {
  const dict = stream.dict;
  const subtype = nameOf(dict.lookup(PDFName.of("Subtype")));
  if (subtype !== "/Image") return null;
  const width = numberIn(dict, "Width") ?? 0;
  const height = numberIn(dict, "Height") ?? 0;
  const bpc = numberIn(dict, "BitsPerComponent") ?? 8;
  const colorSpace = colorSpaceName(dict);
  const filters = filterList(dict);
  const hasMask = Boolean(dict.get(PDFName.of("SMask")) ?? dict.get(PDFName.of("Mask")));
  const base = { name, page, width, height, bitsPerComponent: bpc, colorSpace, hasMask, refId };
  const unsupported = (note: string): PdfImageEntry => ({ ...base, kind: "unsupported", extension: "bin", note });

  if (width < 1 || height < 1) return unsupported("Image has no size.");
  if (!(stream instanceof PDFRawStream)) return unsupported("Image stream wasn't raw data.");

  const isJpeg = filters.some((filter) => JPEG_FILTERS.has(filter));
  const flateOnly = !isJpeg && filters.length > 0 && filters.every((filter) => FLATE_FILTERS.has(filter));
  const unfiltered = filters.length === 0;

  if (isJpeg) {
    const beforeDct = filters.slice(0, filters.findIndex((filter) => JPEG_FILTERS.has(filter)));
    if (beforeDct.length === 0) {
      return { ...base, kind: "jpeg", bytes: stream.contents, mime: "image/jpeg", extension: "jpg" };
    }
    return unsupported("This JPEG is wrapped in another filter, so it can't be copied out directly.");
  }
  if (!flateOnly && !unfiltered) return unsupported(`Unsupported filter (${filters.join(", ") || "unknown"}).`);
  if (bpc !== 8) return unsupported(`${bpc}-bit images aren't decoded here.`);
  const channels = colorSpace === "/DeviceGray" ? 1 : colorSpace === "/DeviceRGB" ? 3 : 0;
  if (channels === 0) {
    return unsupported(
      colorSpace === "/DeviceCMYK"
        ? "CMYK images aren't decoded here — export the page as an image instead."
        : `Colour space ${colorSpace} isn't decoded here.`,
    );
  }

  const pixels = decodeStreamPixels(stream, unfiltered, filters);
  if (!pixels) return unsupported("The image stream couldn't be decompressed.");
  const expected = width * height * channels;
  if (pixels.length < expected) return unsupported("Image data is shorter than its size expects.");
  const note = hasMask ? "Had a transparency mask (SMask/Mask) — saved without the mask." : undefined;
  const bytes = pixelsToBmp(pixels.subarray(0, expected), width, height, channels);
  return { ...base, kind: "bmp", bytes, mime: "image/bmp", extension: "bmp", note };
}

function collectFromResources(
  doc: PDFDocument,
  resources: PDFDict | undefined,
  pageNumber: number,
  seen: Set<number>,
  out: PdfImageEntry[],
  maxImages: number,
  depth: number,
): void {
  if (!resources || depth > 4 || out.length >= maxImages) return;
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
    const refId = ref?.objectNumber;
    if (refId !== undefined && seen.has(refId)) continue;
    let stream: unknown;
    try {
      stream = ref ? doc.context.lookup(ref) : value;
    } catch {
      continue;
    }
    if (!(stream instanceof PDFStream)) continue;
    const subtype = nameOf(stream.dict.lookup(PDFName.of("Subtype")));
    if (subtype === "/Form") {
      if (refId !== undefined) seen.add(refId);
      let formResources: PDFDict | undefined;
      try {
        const nested = stream.dict.lookup(PDFName.of("Resources"));
        if (nested instanceof PDFDict) formResources = nested;
      } catch {
        formResources = undefined;
      }
      collectFromResources(doc, formResources, pageNumber, seen, out, maxImages, depth + 1);
      continue;
    }
    if (subtype !== "/Image") continue;
    if (refId !== undefined) seen.add(refId);
    const name = key.asString().replace(/^\//, "");
    const entry = inspectStream(name, pageNumber, refId, stream);
    if (entry) out.push(entry);
    if (out.length >= maxImages) return;
  }
}

function pageImages(doc: PDFDocument, page: PDFPage, pageNumber: number, seen: Set<number>, out: PdfImageEntry[], maxImages: number): void {
  let resources: PDFDict | undefined;
  try {
    resources = page.node.Resources();
  } catch {
    resources = undefined;
  }
  collectFromResources(doc, resources, pageNumber, seen, out, maxImages, 0);
}

/**
 * Walk the given pages (or all when omitted) and return one entry per unique
 * image XObject. Images are de-duplicated by indirect reference so a logo
 * repeated on every page appears once, tagged with the first page it was
 * found on.
 */
export function extractPdfImages(doc: PDFDocument, options: ExtractImagesOptions = {}): PdfImageEntry[] {
  const maxImages = options.maxImages ?? 200;
  const out: PdfImageEntry[] = [];
  const seen = new Set<number>();
  const total = doc.getPageCount();
  for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
    if (options.pages && !options.pages.has(pageNumber)) continue;
    pageImages(doc, doc.getPage(pageNumber - 1), pageNumber, seen, out, maxImages);
    if (out.length >= maxImages) break;
  }
  return out;
}

/** Build a stable, readable filename for an extracted image. */
export function pdfImageFileName(entry: PdfImageEntry, index: number, stem: string): string {
  const safeStem = stem.replace(/[^a-z0-9._-]+/gi, "-").replace(/^-+|-+$/g, "") || "document";
  const name = toSlug(entry.name);
  return `${safeStem}-p${entry.page}-${name}-${String(index + 1).padStart(2, "0")}.${entry.extension}`;
}
