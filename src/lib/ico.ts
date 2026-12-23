export interface IcoImage {
  /** Square icon edge in pixels (1–256). */
  size: number;
  /** PNG-encoded image bytes. */
  png: Uint8Array;
}

/**
 * Pack PNG images into a Windows .ico container (ICONDIR + ICONDIRENTRY table
 * + PNG payloads). Windows Vista+, every modern browser and macOS can read
 * PNG-compressed ICO entries.
 */
export function buildIco(images: IcoImage[]): Uint8Array {
  if (images.length === 0) throw new Error("An ICO needs at least one image.");
  const headerSize = 6 + images.length * 16;
  const total = headerSize + images.reduce((sum, image) => sum + image.png.length, 0);
  const output = new Uint8Array(total);
  const view = new DataView(output.buffer);

  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type: 1 = icon
  view.setUint16(4, images.length, true);

  let offset = headerSize;
  images.forEach((image, index) => {
    const entry = 6 + index * 16;
    const edge = image.size >= 256 ? 0 : image.size;
    output[entry] = edge;
    output[entry + 1] = edge;
    output[entry + 2] = 0; // palette size
    output[entry + 3] = 0; // reserved
    view.setUint16(entry + 4, 1, true); // colour planes
    view.setUint16(entry + 6, 32, true); // bits per pixel
    view.setUint32(entry + 8, image.png.length, true);
    view.setUint32(entry + 12, offset, true);
    output.set(image.png, offset);
    offset += image.png.length;
  });

  return output;
}
