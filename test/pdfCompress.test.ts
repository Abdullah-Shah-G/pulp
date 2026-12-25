import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, PDFRawStream, StandardFonts } from "pdf-lib";
import { zlibSync } from "fflate";
import { buildRasterPdf, optimisePdfImages, type JpegEncoder } from "../src/lib/pdfCompress";

/** Deterministic xorshift noise so Flate can't compress it well — easy to beat with a fake JPEG. */
function noiseRgb(width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height * 3);
  let state = 0x9e3779b9;
  for (let index = 0; index < out.length; index += 1) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    out[index] = state & 0xff;
  }
  return out;
}

/** Minimal structurally valid JPEG bytes (JFIF + SOF0 with dimensions) for embedJpg tests. */
function fakeJpeg(width: number, height: number, extraBytes = 0): Uint8Array {
  const body = new Uint8Array(extraBytes);
  for (let index = 0; index < extraBytes; index += 1) body[index] = index & 0xff;
  return Uint8Array.from([
    0xff, 0xd8, // SOI
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    0xff, 0xc0, 0x00, 0x11, 0x08, (height >> 8) & 0xff, height & 0xff, (width >> 8) & 0xff, width & 0xff,
    0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    ...body,
    0xff, 0xd9, // EOI
  ]);
}

async function pdfWithImage(options: { width: number; height: number; rgb?: Uint8Array; compress?: boolean }): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 300]);
  const rgb = options.rgb ?? noiseRgb(options.width, options.height);
  const dict = doc.context.obj({
    Type: "XObject",
    Subtype: "Image",
    Width: options.width,
    Height: options.height,
    ColorSpace: "DeviceRGB",
    BitsPerComponent: 8,
    ...(options.compress === false ? {} : { Filter: "FlateDecode" }),
  });
  const stream = PDFRawStream.of(dict, options.compress === false ? rgb : zlibSync(rgb));
  const ref = doc.context.register(stream);
  page.node.set(PDFName.of("Resources"), doc.context.obj({ XObject: { Photo: ref } }));
  return doc.save({ useObjectStreams: false });
}

/** A fake "JPEG encoder" that returns a small fixed payload, for deterministic tests. */
function tinyJpegEncoder(bytes = 200): JpegEncoder {
  return async (_rgba, width, height) => {
    const data = new Uint8Array(bytes);
    data[0] = 0xff;
    data[1] = 0xd8;
    data[data.length - 1] = 0xd9;
    return { width, height, bytes: data };
  };
}

describe("buildRasterPdf", () => {
  it("creates one page per JPEG with the requested point size", async () => {
    const jpeg = fakeJpeg(400, 500);
    const bytes = await buildRasterPdf({
      pages: [
        { widthPx: 800, heightPx: 1000, widthPt: 595.28, heightPt: 841.89, jpeg },
        { widthPx: 800, heightPx: 1000, widthPt: 595.28, heightPt: 841.89, jpeg },
      ],
    });
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPage(0).getWidth()).toBeCloseTo(595.28, 2);
    expect(doc.getPage(0).getHeight()).toBeCloseTo(841.89, 2);
    expect(doc.getCreator()).toBe("All For One");
  });

  it("rejects empty page lists and empty JPEGs", async () => {
    await expect(buildRasterPdf({ pages: [] })).rejects.toThrow(/no pages/i);
    await expect(
      buildRasterPdf({ pages: [{ widthPx: 1, heightPx: 1, widthPt: 10, heightPt: 10, jpeg: new Uint8Array(0) }] }),
    ).rejects.toThrow(/no JPEG/i);
  });
});

describe("optimisePdfImages", () => {
  it("replaces a large Flate image with a smaller DCTDecode JPEG and reports the saving", async () => {
    const original = await pdfWithImage({ width: 80, height: 80 });
    // sanity: the Flate noise compresses poorly and is larger than the fake 200-byte JPEG
    const result = await optimisePdfImages(original, { quality: 0.7, encodeJpeg: tinyJpegEncoder(200) });
    expect(result.recompressed).toBe(1);
    expect(result.kept).toBe(0);
    expect(result.images[0]!.action).toBe("recompressed");
    expect(result.images[0]!.before).toBeGreaterThan(200);
    expect(result.images[0]!.after).toBe(200);
    expect(result.afterBytes).toBeLessThan(result.beforeBytes);
    const doc = await PDFDocument.load(result.bytes, { updateMetadata: false });
    const resources = doc.getPage(0).node.Resources()!;
    const xObjects = resources.lookup(PDFName.of("XObject")) as unknown as { entries(): Array<[ReturnType<typeof PDFName.of>, unknown]> };
    const stream = doc.context.lookup(xObjects.entries()[0]![1] as never) as PDFRawStream;
    expect(stream.dict.lookup(PDFName.of("Filter"))?.toString()).toBe("/DCTDecode");
    expect(stream.contents.length).toBe(200);
  });

  it("keeps the image when re-encoding wouldn't shrink it", async () => {
    const original = await pdfWithImage({ width: 80, height: 80 });
    const result = await optimisePdfImages(original, { quality: 0.7, encodeJpeg: tinyJpegEncoder(500_000) });
    expect(result.recompressed).toBe(0);
    expect(result.kept).toBe(1);
    expect(result.images[0]!.reason).toMatch(/wouldn't be smaller/i);
    expect(Array.from(result.bytes.slice(0, 5))).toEqual(Array.from(original.slice(0, 5)));
    // Re-saving drops pdf-lib's creation date, so the bytes can shrink slightly
    // without any image change; the image stream itself is untouched.
    expect(result.images[0]!.after).toBe(result.images[0]!.before);
  });

  it("skips tiny images and leaves text intact", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([300, 300]);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    page.drawText("Keep this text selectable", { x: 20, y: 280, size: 12, font });
    const stream = PDFRawStream.of(
      doc.context.obj({ Type: "XObject", Subtype: "Image", Width: 4, Height: 4, ColorSpace: "DeviceRGB", BitsPerComponent: 8, Filter: "FlateDecode" }),
      zlibSync(noiseRgb(4, 4)),
    );
    const ref = doc.context.register(stream);
    const existing = page.node.Resources()!;
    existing.set(PDFName.of("XObject"), doc.context.obj({ Small: ref }));
    const bytes = await doc.save({ useObjectStreams: false });
    const result = await optimisePdfImages(bytes, { quality: 0.7, encodeJpeg: tinyJpegEncoder(10) });
    expect(result.recompressed).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.images[0]!.reason).toMatch(/too small/i);
    const reloaded = await PDFDocument.load(result.bytes, { updateMetadata: false });
    expect(reloaded.getPageCount()).toBe(1);
    expect(reloaded.getPage(0).node.Resources()?.lookup(PDFName.of("XObject"))).toBeDefined();
  });

  it("leaves already-JPEG images alone and explains why", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([200, 200]);
    const jpeg = fakeJpeg(100, 100, 40);
    const ref = doc.context.register(
      PDFRawStream.of(
        doc.context.obj({ Type: "XObject", Subtype: "Image", Width: 100, Height: 100, ColorSpace: "DeviceRGB", BitsPerComponent: 8, Filter: "DCTDecode" }),
        jpeg,
      ),
    );
    page.node.set(PDFName.of("Resources"), doc.context.obj({ XObject: { Photo: ref } }));
    const bytes = await doc.save({ useObjectStreams: false });
    const result = await optimisePdfImages(bytes, { quality: 0.7, encodeJpeg: tinyJpegEncoder(10) });
    expect(result.kept).toBe(1);
    expect(result.images[0]!.reason).toMatch(/already JPEG/i);
  });

  it("preserves an SMask reference when recompressing a masked Flate image", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([200, 200]);
    const mask = doc.context.register(
      PDFRawStream.of(
        doc.context.obj({ Type: "XObject", Subtype: "Image", Width: 80, Height: 80, ColorSpace: "DeviceGray", BitsPerComponent: 8, Filter: "FlateDecode" }),
        zlibSync(new Uint8Array(80 * 80).fill(255)),
      ),
    );
    const rgb = noiseRgb(80, 80);
    const ref = doc.context.register(
      PDFRawStream.of(
        doc.context.obj({
          Type: "XObject",
          Subtype: "Image",
          Width: 80,
          Height: 80,
          ColorSpace: "DeviceRGB",
          BitsPerComponent: 8,
          Filter: "FlateDecode",
          SMask: mask,
        }),
        zlibSync(rgb),
      ),
    );
    page.node.set(PDFName.of("Resources"), doc.context.obj({ XObject: { Photo: ref, Mask: mask } }));
    const bytes = await doc.save({ useObjectStreams: false });
    const result = await optimisePdfImages(bytes, { quality: 0.6, encodeJpeg: tinyJpegEncoder(300) });
    expect(result.recompressed).toBeGreaterThanOrEqual(1);
    const reloaded = await PDFDocument.load(result.bytes, { updateMetadata: false });
    const xObjects = reloaded.getPage(0).node.Resources()!.lookup(PDFName.of("XObject"))!;
    const entries = (xObjects as unknown as { entries(): Array<[ReturnType<typeof PDFName.of>, unknown]> }).entries();
    const photo = entries.find(([key]) => key.asString() === "/Photo")![1];
    const stream = reloaded.context.lookup(photo as never) as PDFRawStream;
    expect(stream.dict.get(PDFName.of("SMask"))).toBeDefined();
  });

  it("returns the document unchanged in spirit when there are no images", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]);
    const bytes = await doc.save();
    const result = await optimisePdfImages(bytes, { quality: 0.7, encodeJpeg: tinyJpegEncoder(10) });
    expect(result.images).toEqual([]);
    expect(result.recompressed).toBe(0);
    expect(result.afterBytes).toBe(result.bytes.length);
    const reloaded = await PDFDocument.load(result.bytes);
    expect(reloaded.getPageCount()).toBe(1);
  });
});
