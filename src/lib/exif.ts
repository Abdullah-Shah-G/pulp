/**
 * Read the EXIF orientation tag (1–8) from a JPEG without decoding the pixels.
 * Returns 1 (upright / no EXIF) when anything is missing or unreadable.
 */
export function jpegExifOrientation(bytes: Uint8Array): number {
  // SOI marker
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  let offset = 2;

  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) return 1;
    let marker = bytes[offset + 1]!;
    // Markers may be padded with extra 0xFF fill bytes.
    while (marker === 0xff && offset + 3 < bytes.length) {
      offset += 1;
      marker = bytes[offset + 1]!;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break; // start of image data / end of image
    const length = (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
    if (length < 2) break;

    if (marker === 0xe1) {
      const data = offset + 4;
      const isExif =
        data + 6 <= bytes.length &&
        bytes[data] === 0x45 && // E
        bytes[data + 1] === 0x78 && // x
        bytes[data + 2] === 0x69 && // i
        bytes[data + 3] === 0x66 && // f
        bytes[data + 4] === 0x00 &&
        bytes[data + 5] === 0x00;
      if (isExif) return parseTiffOrientation(bytes, data + 6);
    }
    offset += 2 + length;
  }
  return 1;
}

function parseTiffOrientation(bytes: Uint8Array, start: number): number {
  if (start + 8 > bytes.length) return 1;
  const littleEndian = bytes[start] === 0x49 && bytes[start + 1] === 0x49;
  const bigEndian = bytes[start] === 0x4d && bytes[start + 1] === 0x4d;
  if (!littleEndian && !bigEndian) return 1;

  const view = new DataView(bytes.buffer, bytes.byteOffset + start, bytes.length - start);
  const u16 = (offset: number) => view.getUint16(offset, littleEndian);
  const u32 = (offset: number) => view.getUint32(offset, littleEndian);

  if (u16(2) !== 42) return 1;
  const ifd = u32(4);
  if (ifd + 2 > view.byteLength) return 1;
  const entries = u16(ifd);
  for (let index = 0; index < entries; index += 1) {
    const entry = ifd + 2 + index * 12;
    if (entry + 12 > view.byteLength) break;
    if (u16(entry) === 0x0112) {
      const type = u16(entry + 2);
      const count = u32(entry + 4);
      if (type !== 3 || count < 1) return 1;
      const value = u16(entry + 8);
      return value >= 1 && value <= 8 ? value : 1;
    }
  }
  return 1;
}
