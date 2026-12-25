import { describe, expect, it } from "vitest";
import { decodeGif, encodeGif, type GifEncodeFrame } from "../src/lib/gif";

function solidFrame(width: number, height: number, rgba: [number, number, number, number?]): GifEncodeFrame {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    data[index * 4] = rgba[0];
    data[index * 4 + 1] = rgba[1];
    data[index * 4 + 2] = rgba[2];
    data[index * 4 + 3] = rgba[3] ?? 255;
  }
  return { width, height, data };
}

function pixelAt(frame: { rgba: ArrayLike<number> }, width: number, x: number, y: number): number[] {
  const offset = (y * width + x) * 4;
  return [frame.rgba[offset]!, frame.rgba[offset + 1]!, frame.rgba[offset + 2]!, frame.rgba[offset + 3]!];
}

describe("GIF encoder", () => {
  it("writes a valid GIF89a header, logical screen, global palette, loop block and trailer", () => {
    const bytes = encodeGif([solidFrame(4, 3, [255, 90, 54])], { loopForever: true, delayMs: 250 });
    expect(String.fromCharCode(...bytes.subarray(0, 6))).toBe("GIF89a");
    expect(bytes[6] | (bytes[7] << 8)).toBe(4);
    expect(bytes[8] | (bytes[9] << 8)).toBe(3);
    expect(bytes[10]).toBe(0xf7);
    expect(bytes[13 + 768]).toBe(0x21);
    expect(bytes[13 + 768 + 1]).toBe(0xff);
    expect(bytes[13 + 768 + 2]).toBe(0x0b);
    expect(String.fromCharCode(...bytes.subarray(13 + 768 + 3, 13 + 768 + 14))).toBe("NETSCAPE2.0");
    expect(bytes[bytes.length - 1]).toBe(0x3b);
  });

  it("omits the looping block when asked to play once", () => {
    const bytes = encodeGif([solidFrame(2, 2, [12, 16, 15])], { loopForever: false });
    expect(String.fromCharCode(...bytes)).not.toContain("NETSCAPE2.0");
  });

  it("round-trips a single frame's colours through its own decoder", () => {
    const bytes = encodeGif([solidFrame(8, 6, [255, 90, 54])], { loopForever: false });
    const gif = decodeGif(bytes);
    expect(gif.width).toBe(8);
    expect(gif.height).toBe(6);
    expect(gif.loopCount).toBeNull();
    expect(gif.frames).toHaveLength(1);
    expect(gif.frames[0]!.delayMs).toBe(400);
    const pixel = pixelAt(gif.frames[0]!, 8, 4, 3);
    // 5-bit quantisation + palette averaging keeps this within a few steps of press orange.
    expect(Math.abs(pixel[0]! - 255)).toBeLessThanOrEqual(8);
    expect(Math.abs(pixel[1]! - 90)).toBeLessThanOrEqual(12);
    expect(Math.abs(pixel[2]! - 54)).toBeLessThanOrEqual(12);
    expect(pixel[3]).toBe(255);
  });

  it("round-trips multiple frames, delays and the loop flag", () => {
    const frames: GifEncodeFrame[] = [
      solidFrame(10, 10, [255, 0, 0]),
      solidFrame(10, 10, [0, 255, 0]),
      solidFrame(10, 10, [0, 0, 255]),
    ];
    const bytes = encodeGif(frames, { delayMs: 120, loopForever: true });
    const gif = decodeGif(bytes);
    expect(gif.loopCount).toBe(0);
    expect(gif.frames).toHaveLength(3);
    expect(gif.frames.map((frame) => frame.delayMs)).toEqual([120, 120, 120]);
    const colors = gif.frames.map((frame) => pixelAt(frame, 10, 5, 5));
    expect(colors[0]![0]).toBeGreaterThan(240);
    expect(colors[0]![1]).toBeLessThan(15);
    expect(colors[1]![1]).toBeGreaterThan(240);
    expect(colors[2]![2]).toBeGreaterThan(240);
  });

  it("handles a 40 × 40 gradient with enough palette entries and varies pixels", () => {
    const width = 40;
    const height = 40;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4;
        data[offset] = x * 6;
        data[offset + 1] = y * 6;
        data[offset + 2] = 128;
        data[offset + 3] = 255;
      }
    }
    const gif = decodeGif(encodeGif([{ width, height, data }], { loopForever: false }));
    const frame = gif.frames[0]!;
    const topLeft = pixelAt(frame, width, 0, 0);
    const bottomRight = pixelAt(frame, width, 39, 39);
    expect(topLeft).not.toEqual(bottomRight);
    expect(bottomRight[0]!).toBeGreaterThan(200);
    expect(bottomRight[1]!).toBeGreaterThan(200);
    expect(Math.abs(bottomRight[2]! - 130)).toBeLessThan(20);
  });

  it("flattens transparency onto the chosen matte colour", () => {
    const transparent = solidFrame(3, 3, [255, 0, 0, 0]);
    const gif = decodeGif(encodeGif([transparent], { loopForever: false, backgroundColor: [12, 16, 15] }));
    const pixel = pixelAt(gif.frames[0]!, 3, 1, 1);
    expect(Math.abs(pixel[0]! - 12)).toBeLessThanOrEqual(6);
    expect(Math.abs(pixel[1]! - 16)).toBeLessThanOrEqual(6);
    expect(Math.abs(pixel[2]! - 15)).toBeLessThanOrEqual(6);
    expect(pixel[3]).toBe(255);
  });

  it("clamps odd options and rejects bad input", () => {
    expect(() => encodeGif([])).toThrow(/at least one frame/i);
    expect(() => encodeGif([solidFrame(2, 2, [0, 0, 0]), solidFrame(3, 2, [0, 0, 0])])).toThrow(/same size/i);
    expect(() => encodeGif([{ width: 2, height: 2, data: new Uint8Array(3) }])).toThrow(/fewer pixels/i);
    const gif = decodeGif(encodeGif([solidFrame(2, 2, [0, 0, 0])], { delayMs: Number.NaN, maxColors: 1, backgroundColor: [0, 0, 0] }));
    expect(gif.frames[0]!.delayMs).toBe(400);
  });
});

describe("GIF decoder", () => {
  it("rejects non-GIF data and truncated files", () => {
    expect(() => decodeGif(new Uint8Array([1, 2, 3]))).toThrow(/too short/i);
    expect(() => decodeGif(new TextEncoder().encode("not a gif at all"))).toThrow(/isn't a GIF/i);
    const valid = encodeGif([solidFrame(4, 4, [255, 90, 54])]);
    expect(() => decodeGif(valid.subarray(0, 40))).toThrow(/GIF/i);
  });

  it("parses a hand-built 2 × 2 two-colour GIF with a hand-written LZW stream", () => {
    // 2×2 image, 2-colour palette (min code size 2 -> clear=4, end=5, first codes 6+).
    // Pixel indices row-major: 0,1,0,1. LZW codes: clear(4), 0, 1, 0 at 3 bits,
    // then the dictionary reaches 8 entries so 1 and end(5) are written at 4 bits.
    const header = new TextEncoder().encode("GIF89a");
    const lsd = new Uint8Array([2, 0, 2, 0, 0x80, 0, 0]); // GCT flag, 2 entries
    const palette = new Uint8Array([255, 0, 0, 0, 0, 255]);
    // LSB-first bits: 4(3) 0(3) 1(3) 0(3) 1(4) 5(4) => bytes 68, 16, 5.
    const image = new Uint8Array([0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0, 2, 3, 68, 16, 5, 0, 0x3b]);
    const gif = decodeGif(new Uint8Array([...header, ...lsd, ...palette, ...image]));
    expect(gif.width).toBe(2);
    expect(gif.height).toBe(2);
    expect(gif.frames).toHaveLength(1);
    const frame = gif.frames[0]!;
    expect(pixelAt(frame, 2, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(frame, 2, 1, 0)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(frame, 2, 0, 1)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(frame, 2, 1, 1)).toEqual([0, 0, 255, 255]);
  });
});
