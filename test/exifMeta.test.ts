import { describe, expect, it } from "vitest";
import {
  containerLabel,
  detectContainer,
  injectSampleExif,
  inspectMetadata,
  sampleExifTiff,
  stripMetadata,
} from "../src/lib/exifMeta";

function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

function ascii(text: string): Uint8Array {
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

function jpegSegment(marker: number, payload: Uint8Array): Uint8Array {
  const length = payload.length + 2;
  return concat(new Uint8Array([0xff, marker, (length >> 8) & 0xff, length & 0xff]), payload);
}

/** A tiny baseline-shaped JPEG: SOI, metadata segments, DQT-ish, SOS, scan bytes, EOI. */
function makeJpeg(metadata: Uint8Array[] = []): Uint8Array {
  const scan = new Uint8Array([0x77, 0x88, 0x99, 0xaa]);
  return concat(
    new Uint8Array([0xff, 0xd8]),
    ...metadata,
    jpegSegment(0xdb, new Uint8Array([0x00, 0x01, 0x02, 0x03])),
    jpegSegment(0xda, new Uint8Array([0x01])),
    scan,
    new Uint8Array([0xff, 0xd9]),
  );
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const output = new Uint8Array(12 + data.length);
  const view = new DataView(output.buffer);
  view.setUint32(0, data.length, false);
  output.set(ascii(type), 4);
  output.set(data, 8);
  view.setUint32(8 + data.length, 0x12345678, false); // CRC is not validated by the stripper
  return output;
}

function makePng(extraChunks: Uint8Array[] = []): Uint8Array {
  const ihdr = new Uint8Array(13);
  new DataView(ihdr.buffer).setUint32(0, 4, false);
  new DataView(ihdr.buffer).setUint32(4, 2, false);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return concat(
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    ...extraChunks,
    pngChunk("IDAT", new Uint8Array([0x10, 0x20, 0x30])),
    pngChunk("IEND", new Uint8Array(0)),
  );
}

function webpChunk(fourcc: string, data: Uint8Array): Uint8Array {
  const size = data.length;
  const output = new Uint8Array(8 + size + (size & 1));
  output.set(ascii(fourcc), 0);
  new DataView(output.buffer).setUint32(4, size, true);
  output.set(data, 8);
  return output;
}

function makeWebp(flags: number, chunks: Uint8Array[]): Uint8Array {
  const vp8x = new Uint8Array(10);
  vp8x[0] = flags;
  vp8x[4] = 0x10;
  vp8x[5] = 0x00;
  vp8x[6] = 0x00;
  vp8x[7] = 0x10;
  vp8x[8] = 0x00;
  vp8x[9] = 0x00;
  const body = concat(ascii("WEBP"), webpChunk("VP8X", vp8x), ...chunks);
  const output = new Uint8Array(8 + body.length);
  output.set(ascii("RIFF"), 0);
  new DataView(output.buffer).setUint32(4, body.length, true);
  output.set(body, 8);
  return output;
}

describe("EXIF & metadata reader", () => {
  it("detects JPEG, PNG, WebP and unknown containers", () => {
    expect(detectContainer(makeJpeg())).toBe("jpeg");
    expect(detectContainer(makePng())).toBe("png");
    expect(detectContainer(makeWebp(0, []))).toBe("webp");
    expect(detectContainer(new Uint8Array([1, 2, 3, 4]))).toBe("unknown");
    expect(containerLabel("jpeg")).toBe("JPEG");
    expect(containerLabel("webp")).toBe("WebP");
    expect(containerLabel("unknown")).toBe("Other");
  });

  it("reads camera, capture, date and GPS tags from the sample EXIF block", () => {
    const jpeg = injectSampleExif(makeJpeg());
    const report = inspectMetadata(jpeg);
    expect(report.container).toBe("jpeg");
    expect(report.hasGps).toBe(true);
    const byLabel = Object.fromEntries(report.entries.map((entry) => [entry.label, entry.value]));
    expect(byLabel["Camera make"]).toBe("All For One");
    expect(byLabel["Camera model"]).toBe("Sample Camera");
    expect(byLabel["Software"]).toBe("All For One Local Toolbox");
    expect(byLabel["Exposure time"]).toBe("1/250 s");
    expect(byLabel["Aperture"]).toBe("f/2.8");
    expect(byLabel["ISO"]).toBe("200");
    expect(byLabel["Focal length"]).toBe("35 mm");
    expect(byLabel["35 mm equivalent"]).toBe("35 mm");
    expect(byLabel["Date taken"]).toBe("2026-12-25 10:30:00");
    expect(byLabel["File changed"]).toBe("2026-12-25 10:30:00");
    expect(byLabel["Lens model"]).toBe("Local 35mm f/2.8");
    expect(byLabel["Exposure program"]).toBe("Aperture priority");
    expect(byLabel["Metering"]).toBe("Pattern");
    expect(byLabel["Flash"]).toBe("Fired");
    expect(byLabel["Exposure bias"]).toBe("-0.3 EV");
    expect(byLabel["Orientation"]).toBe("Upright");
    expect(byLabel["Pixel width"]).toBe("360");
    expect(byLabel["User comment"]).toBe("Synthetic sample metadata");
    expect(byLabel["Latitude"]).toBe("51.507200° N");
    expect(byLabel["Longitude"]).toBe("0.127933° W");
    expect(byLabel["Altitude"]).toBe("15.5 m");
    expect(byLabel["GPS date"]).toBe("2026-12-25");
    expect(report.gps?.latitude).toBeCloseTo(51.5072, 4);
    expect(report.gps?.longitude).toBeCloseTo(-0.127933, 4);
    expect(report.gps?.altitude).toBeCloseTo(15.5, 1);
    expect(report.count).toBe(report.entries.length);
    for (const entry of report.entries) {
      expect(entry.group).toMatch(/^(Camera|Capture|Dates|GPS|Descriptive|XMP|Comment)$/);
      expect(entry.label.length).toBeGreaterThan(0);
      expect(entry.value.length).toBeGreaterThan(0);
    }
  });

  it("reads XMP, IPTC, APP12 and JPEG comments as entries", () => {
    const xmp = concat(ascii("http://ns.adobe.com/xap/1.0/\0"), ascii("<x:xmpmeta/>"));
    const iptc = concat(ascii("Photoshop 3.0\0"), new Uint8Array([0x38, 0x42, 0x49, 0x4d]));
    const app12 = concat(ascii("Ducky"), ascii("hello"));
    const comment = ascii("A plain JPEG comment");
    const jpeg = makeJpeg([
      jpegSegment(0xe1, xmp),
      jpegSegment(0xed, iptc),
      jpegSegment(0xec, app12),
      jpegSegment(0xfe, comment),
    ]);
    const report = inspectMetadata(jpeg);
    const labels = report.entries.map((entry) => entry.label);
    expect(labels).toContain("XMP packet");
    expect(labels).toContain("IPTC / Photoshop block");
    expect(labels).toContain("APP12 (Ducky) block");
    expect(labels).toContain("JPEG comment");
    expect(report.entries.find((entry) => entry.label === "JPEG comment")?.value).toBe("A plain JPEG comment");
    expect(report.entries.find((entry) => entry.label === "XMP packet")?.group).toBe("XMP");
  });

  it("ignores malformed EXIF blocks without throwing", () => {
    const broken = jpegSegment(0xe1, concat(ascii("Exif\0\0"), new Uint8Array([0x49, 0x49, 0x00, 0x00, 1, 2, 3])));
    const jpeg = makeJpeg([broken]);
    const report = inspectMetadata(jpeg);
    expect(report.container).toBe("jpeg");
    expect(report.entries).toEqual([]);
    expect(report.hasGps).toBe(false);
  });

  it("reads PNG text, iTXt, eXIf and tIME chunks", () => {
    const text = concat(ascii("Author\0Ada Lovelace"));
    const itxt = concat(ascii("Comment\0"), new Uint8Array([0, 0]), ascii("\0\0Hello PNG"));
    const compressed = concat(ascii("Description\0"), new Uint8Array([0, 1]), ascii("\0\0"), new Uint8Array([1, 2, 3]));
    const time = new Uint8Array([0x07, 0xea, 12, 25, 10, 30, 0]);
    const png = makePng([
      pngChunk("tEXt", text),
      pngChunk("iTXt", itxt),
      pngChunk("zTXt", compressed),
      pngChunk("eXIf", sampleExifTiff()),
      pngChunk("tIME", time),
    ]);
    const report = inspectMetadata(png);
    expect(report.container).toBe("png");
    const byLabel = Object.fromEntries(report.entries.map((entry) => [entry.label, entry.value]));
    expect(byLabel["Author"]).toBe("Ada Lovelace");
    expect(byLabel["Comment"]).toBe("Hello PNG");
    expect(byLabel["Description"]).toBe("compressed text present");
    expect(byLabel["Last modified"]).toBe("2026-12-25 10:30:00 UTC");
    expect(byLabel["Camera model"]).toBe("Sample Camera");
    expect(report.entries.some((entry) => entry.group === "GPS" && entry.label === "GPS present")).toBe(true);
  });

  it("reads WebP EXIF and XMP chunks", () => {
    const webp = makeWebp(
      0x0c,
      [webpChunk("EXIF", sampleExifTiff()), webpChunk("XMP ", ascii("<x:xmpmeta/>")), webpChunk("VP8 ", new Uint8Array([1, 2, 3, 4]))],
    );
    const report = inspectMetadata(webp);
    expect(report.container).toBe("webp");
    expect(report.hasGps).toBe(true);
    expect(report.entries.find((entry) => entry.label === "Camera make")?.value).toBe("All For One");
    expect(report.entries.find((entry) => entry.label === "XMP packet")?.value).toBe("12 bytes present");
  });
});

describe("metadata stripping", () => {
  it("strips JPEG metadata losslessly and leaves the scan bytes untouched", () => {
    const jpeg = injectSampleExif(
      makeJpeg([
        jpegSegment(0xe1, concat(ascii("http://ns.adobe.com/xap/1.0/\0"), ascii("<x:xmpmeta/>"))),
        jpegSegment(0xfe, ascii("private comment")),
        jpegSegment(0xed, concat(ascii("Photoshop 3.0\0"), new Uint8Array([1, 2, 3]))),
      ]),
    );
    expect(inspectMetadata(jpeg).count).toBeGreaterThan(8);
    const result = stripMetadata(jpeg);
    expect(result.container).toBe("jpeg");
    expect(result.stripped).toBe(true);
    expect(result.bytes.length).toBeLessThan(jpeg.length);
    expect(inspectMetadata(result.bytes).count).toBe(0);
    // Still a JPEG: SOI at the start, EOI at the end, scan payload intact.
    expect(Array.from(result.bytes.subarray(0, 2))).toEqual([0xff, 0xd8]);
    expect(Array.from(result.bytes.subarray(-2))).toEqual([0xff, 0xd9]);
    const tail = Array.from(result.bytes.subarray(-6));
    expect(tail).toEqual([0x77, 0x88, 0x99, 0xaa, 0xff, 0xd9]);
    // A second strip is a no-op.
    expect(stripMetadata(result.bytes).bytes).toEqual(result.bytes);
  });

  it("keeps the ICC profile (APP2) segment while stripping personal metadata", () => {
    const icc = jpegSegment(0xe2, concat(ascii("ICC_PROFILE\0"), new Uint8Array([1, 1, 9, 9])));
    const comment = jpegSegment(0xfe, ascii("secret"));
    const jpeg = makeJpeg([icc, comment]);
    const result = stripMetadata(jpeg);
    expect(inspectMetadata(result.bytes).count).toBe(0);
    const text = Array.from(result.bytes, (value) => String.fromCharCode(value)).join("");
    expect(text).toContain("ICC_PROFILE");
    expect(text).not.toContain("secret");
  });

  it("strips PNG text, time and eXIf chunks and keeps pixel chunks", () => {
    const png = makePng([
      pngChunk("tEXt", concat(ascii("Author\0Ada"))),
      pngChunk("eXIf", sampleExifTiff()),
      pngChunk("tIME", new Uint8Array([0x07, 0xea, 12, 25, 10, 30, 0])),
    ]);
    const result = stripMetadata(png);
    expect(result.container).toBe("png");
    expect(result.stripped).toBe(true);
    expect(inspectMetadata(result.bytes).count).toBe(0);
    expect(result.bytes.length).toBeLessThan(png.length);
    const text = Array.from(result.bytes, (value) => String.fromCharCode(value)).join("");
    expect(text).toContain("IHDR");
    expect(text).toContain("IDAT");
    expect(text).toContain("IEND");
    expect(text).not.toContain("tEXt");
    expect(text).not.toContain("eXIf");
    expect(Array.from(result.bytes.subarray(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  });

  it("strips WebP EXIF/XMP chunks and clears the VP8X flags", () => {
    const webp = makeWebp(
      0x0c,
      [webpChunk("EXIF", sampleExifTiff()), webpChunk("XMP ", ascii("<x:xmpmeta/>")), webpChunk("VP8 ", new Uint8Array([1, 2, 3, 4]))],
    );
    const result = stripMetadata(webp);
    expect(result.container).toBe("webp");
    expect(result.stripped).toBe(true);
    expect(inspectMetadata(result.bytes).count).toBe(0);
    const view = new DataView(result.bytes.buffer, result.bytes.byteOffset, result.bytes.byteLength);
    expect(view.getUint32(4, true)).toBe(result.bytes.length - 8);
    expect(String.fromCharCode(...result.bytes.subarray(0, 4))).toBe("RIFF");
    expect(String.fromCharCode(...result.bytes.subarray(8, 12))).toBe("WEBP");
    // VP8X is the first chunk after "WEBP": fourcc at 12, flags at 20.
    expect(String.fromCharCode(...result.bytes.subarray(12, 16))).toBe("VP8X");
    expect(result.bytes[20]! & 0x0c).toBe(0);
    // The image chunk survives.
    const text = Array.from(result.bytes, (value) => String.fromCharCode(value)).join("");
    expect(text).toContain("VP8 ");
    expect(text).not.toContain("EXIF");
  });

  it("returns unknown containers unchanged", () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5]);
    const result = stripMetadata(bytes);
    expect(result.stripped).toBe(false);
    expect(result.container).toBe("unknown");
    expect(result.bytes).toBe(bytes);
    expect(inspectMetadata(bytes)).toEqual({ container: "unknown", entries: [], count: 0, hasGps: false, gps: null });
  });

  it("sample injector leaves non-JPEG inputs alone and builds a valid TIFF header", () => {
    const notJpeg = new Uint8Array([1, 2, 3]);
    expect(injectSampleExif(notJpeg)).toBe(notJpeg);
    const tiff = sampleExifTiff();
    expect(String.fromCharCode(tiff[0]!, tiff[1]!)).toBe("II");
    expect(new DataView(tiff.buffer).getUint16(2, true)).toBe(42);
  });
});
