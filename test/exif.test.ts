import { describe, expect, it } from "vitest";
import { jpegExifOrientation } from "../src/lib/exif";

function buildJpegWithOrientation(orientation: number, littleEndian = true): Uint8Array {
  // Minimal JPEG: SOI, APP1 (Exif\0\0 + TIFF with one orientation entry), EOI.
  const tiff = new Uint8Array(26);
  const view = new DataView(tiff.buffer);
  if (littleEndian) {
    tiff[0] = 0x49;
    tiff[1] = 0x49;
    view.setUint16(2, 42, true);
    view.setUint32(4, 8, true);
    view.setUint16(8, 1, true);
    view.setUint16(10, 0x0112, true);
    view.setUint16(12, 3, true);
    view.setUint32(14, 1, true);
    view.setUint16(18, orientation, true);
  } else {
    tiff[0] = 0x4d;
    tiff[1] = 0x4d;
    view.setUint16(2, 42, false);
    view.setUint32(4, 8, false);
    view.setUint16(8, 1, false);
    view.setUint16(10, 0x0112, false);
    view.setUint16(12, 3, false);
    view.setUint32(14, 1, false);
    view.setUint16(18, orientation, false);
  }

  const exifHeader = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00];
  const payloadLength = exifHeader.length + tiff.length;
  const bytes = new Uint8Array(2 + 4 + payloadLength + 2);
  let offset = 0;
  bytes[offset++] = 0xff;
  bytes[offset++] = 0xd8;
  bytes[offset++] = 0xff;
  bytes[offset++] = 0xe1;
  bytes[offset++] = (payloadLength + 2) >> 8;
  bytes[offset++] = (payloadLength + 2) & 0xff;
  bytes.set(exifHeader, offset);
  offset += exifHeader.length;
  bytes.set(tiff, offset);
  offset += tiff.length;
  bytes[offset++] = 0xff;
  bytes[offset] = 0xd9;
  return bytes;
}

describe("jpegExifOrientation", () => {
  it("returns the orientation from little-endian and big-endian EXIF", () => {
    for (let orientation = 1; orientation <= 8; orientation += 1) {
      expect(jpegExifOrientation(buildJpegWithOrientation(orientation, true))).toBe(orientation);
      expect(jpegExifOrientation(buildJpegWithOrientation(orientation, false))).toBe(orientation);
    }
  });

  it("skips non-EXIF APP segments before the EXIF block", () => {
    const withExif = buildJpegWithOrientation(6);
    // SOI + a complete APP0/JFIF segment (length 16 covers the 14-byte payload).
    const jfif = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00,
      0x01, 0x00, 0x00,
    ]);
    const combined = new Uint8Array(jfif.length + withExif.length - 2);
    combined.set(jfif, 0);
    combined.set(withExif.subarray(2), jfif.length);
    expect(jpegExifOrientation(combined)).toBe(6);
  });

  it("returns 1 for non-JPEG, truncated or malformed data", () => {
    expect(jpegExifOrientation(new Uint8Array())).toBe(1);
    expect(jpegExifOrientation(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(1);
    expect(jpegExifOrientation(new Uint8Array([0xff, 0xd8]))).toBe(1);
    expect(jpegExifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x02]))).toBe(1);
    expect(jpegExifOrientation(buildJpegWithOrientation(9, true))).toBe(1);
    expect(jpegExifOrientation(buildJpegWithOrientation(0, true))).toBe(1);
  });

  it("handles a plain JPEG with no EXIF", () => {
    expect(jpegExifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02]))).toBe(1);
  });
});
