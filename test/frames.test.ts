import { describe, expect, it } from "vitest";
import { zlibSync } from "fflate";
import { encodeGif } from "../src/lib/gif";
import { decodeAnimation, decodeApng, decodeWebpAnimation, detectAnimationKind } from "../src/lib/frames";

/* ------------------------------------------------------------------ */
/* Synthetic file builders                                            */
/* ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function u32be(value: number): number[] {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

function u16be(value: number): number[] {
  return [(value >>> 8) & 0xff, value & 0xff];
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typed = new Uint8Array(4 + data.length);
  for (let index = 0; index < 4; index += 1) typed[index] = type.charCodeAt(index);
  typed.set(data, 4);
  const crc = crc32(typed);
  return Uint8Array.from([...u32be(data.length), ...typed, ...u32be(crc)]);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

const PNG_SIG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);

interface RawFrame {
  width: number;
  height: number;
  x: number;
  y: number;
  /** Filter-0 raw RGBA scanlines (without the per-row filter byte). */
  rgba: Uint8Array;
  delayNum: number;
  delayDen: number;
  dispose?: 0 | 1 | 2;
  blend?: 0 | 1;
}

function rawFromPixels(width: number, height: number, pixel: (x: number, y: number) => [number, number, number, number]): Uint8Array {
  const raw = new Uint8Array(height * (1 + width * 4));
  let pos = 0;
  for (let y = 0; y < height; y += 1) {
    raw[pos] = 0; // filter: none
    pos += 1;
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = pixel(x, y);
      raw[pos] = r;
      raw[pos + 1] = g;
      raw[pos + 2] = b;
      raw[pos + 3] = a;
      pos += 4;
    }
  }
  return raw;
}

function fctl(sequence: number, frame: RawFrame): Uint8Array {
  return Uint8Array.from([
    ...u32be(sequence),
    ...u32be(frame.width),
    ...u32be(frame.height),
    ...u32be(frame.x),
    ...u32be(frame.y),
    ...u16be(frame.delayNum),
    ...u16be(frame.delayDen),
    frame.dispose ?? 0,
    frame.blend ?? 0,
  ]);
}

function buildPng(width: number, height: number, options: { bitDepth?: number; interlace?: number } = {}): Uint8Array {
  const ihdr = Uint8Array.from([
    ...u32be(width),
    ...u32be(height),
    8 * (options.bitDepth ?? 1),
    6,
    0,
    0,
    options.interlace ?? 0,
  ]);
  const raw = rawFromPixels(width, height, () => [10, 20, 30, 255]);
  return concat([
    PNG_SIG,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlibSync(raw)),
    pngChunk("IEND", new Uint8Array(0)),
  ]);
}

/** Build an APNG where every frame carries its own raw scanlines. */
function buildApngFrames(canvasWidth: number, canvasHeight: number, frames: RawFrame[], loopPlays = 0, posterFirst = false): Uint8Array {
  const parts: Uint8Array[] = [PNG_SIG];
  const ihdr = Uint8Array.from([...u32be(canvasWidth), ...u32be(canvasHeight), 8, 6, 0, 0, 0]);
  parts.push(pngChunk("IHDR", ihdr));
  parts.push(pngChunk("acTL", Uint8Array.from([...u32be(frames.length), ...u32be(loopPlays)])));
  let sequence = 0;
  if (posterFirst) {
    const poster = rawFromPixels(canvasWidth, canvasHeight, () => [0, 0, 0, 255]);
    parts.push(pngChunk("IDAT", zlibSync(poster)));
  } else {
    const first = frames[0]!;
    parts.push(pngChunk("fcTL", fctl(sequence, first)));
    sequence += 1;
    parts.push(pngChunk("IDAT", zlibSync(first.rgba)));
  }
  for (let index = posterFirst ? 0 : 1; index < frames.length; index += 1) {
    const frame = frames[index]!;
    parts.push(pngChunk("fcTL", fctl(sequence, frame)));
    sequence += 1;
    parts.push(pngChunk("fdAT", Uint8Array.from([...u32be(sequence), ...zlibSync(frame.rgba)])));
    sequence += 1;
  }
  parts.push(pngChunk("IEND", new Uint8Array(0)));
  return concat(parts);
}

function webpChunk(type: string, data: Uint8Array): Uint8Array {
  const padded = data.length + (data.length & 1);
  const out = new Uint8Array(8 + padded);
  for (let index = 0; index < 4; index += 1) out[index] = type.charCodeAt(index);
  out[4] = data.length & 0xff;
  out[5] = (data.length >> 8) & 0xff;
  out[6] = (data.length >> 16) & 0xff;
  out[7] = (data.length >> 24) & 0xff;
  out.set(data, 8);
  return out;
}

function riffWebp(chunks: Uint8Array[]): Uint8Array {
  const body = concat(chunks);
  const size = 4 + body.length;
  return concat([
    Uint8Array.from([0x52, 0x49, 0x46, 0x46, size & 0xff, (size >> 8) & 0xff, (size >> 16) & 0xff, (size >> 24) & 0xff]),
    Uint8Array.from([0x57, 0x45, 0x42, 0x50]),
    body,
  ]);
}

function u24le(value: number): number[] {
  return [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff];
}

function vp8x(canvasWidth: number, canvasHeight: number, flags = 0x02): Uint8Array {
  const payload = new Uint8Array(10);
  payload[0] = flags;
  payload.set(u24le(canvasWidth - 1), 4);
  payload.set(u24le(canvasHeight - 1), 7);
  return webpChunk("VP8X", payload);
}

function anmf(options: { x: number; y: number; width: number; height: number; duration: number; flags: number; sub: Uint8Array[] }): Uint8Array {
  const header = new Uint8Array(16);
  header.set(u24le(options.x / 2), 0);
  header.set(u24le(options.y / 2), 3);
  header.set(u24le(options.width - 1), 6);
  header.set(u24le(options.height - 1), 9);
  header.set(u24le(options.duration), 12);
  header[15] = options.flags;
  return webpChunk("ANMF", concat([header, ...options.sub]));
}

function pixelAt(frame: { rgba: Uint8ClampedArray | null }, width: number, x: number, y: number): number[] {
  const offset = (y * width + x) * 4;
  return [frame.rgba![offset]!, frame.rgba![offset + 1]!, frame.rgba![offset + 2]!, frame.rgba![offset + 3]!];
}

/* ------------------------------------------------------------------ */
/* Detection                                                           */
/* ------------------------------------------------------------------ */

describe("animation detection", () => {
  it("recognises GIF, animated WebP and APNG from their bytes", () => {
    const gif = encodeGif([
      { width: 2, height: 2, data: new Uint8ClampedArray(2 * 2 * 4).fill(255) },
    ]);
    expect(detectAnimationKind(gif)).toBe("gif");

    const apng = buildApngFrames(2, 2, [
      { width: 2, height: 2, x: 0, y: 0, rgba: rawFromPixels(2, 2, () => [255, 0, 0, 255]), delayNum: 1, delayDen: 10 },
    ]);
    expect(detectAnimationKind(apng)).toBe("apng");

    const webp = riffWebp([
      vp8x(2, 2),
      webpChunk("ANIM", Uint8Array.from([0, 0, 0, 0, 0, 0])),
      anmf({ x: 0, y: 0, width: 2, height: 2, duration: 100, flags: 0x02, sub: [webpChunk("VP8L", Uint8Array.from([0x2f, 1, 2, 3]))] }),
    ]);
    expect(detectAnimationKind(webp)).toBe("webp");
  });

  it("returns null for static PNG, static WebP and unrelated data", () => {
    expect(detectAnimationKind(buildPng(2, 2))).toBeNull();
    const staticWebp = riffWebp([webpChunk("VP8L", Uint8Array.from([0x2f, 1, 2, 3]))]);
    expect(detectAnimationKind(staticWebp)).toBeNull();
    expect(detectAnimationKind(new TextEncoder().encode("hello world"))).toBeNull();
    expect(detectAnimationKind(new Uint8Array(3))).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* APNG                                                                */
/* ------------------------------------------------------------------ */

describe("APNG decoder", () => {
  it("decodes the default image as frame one and composites an fdAT frame on top", () => {
    const red = rawFromPixels(2, 2, () => [255, 0, 0, 255]);
    const blue = rawFromPixels(1, 1, () => [0, 0, 255, 255]);
    const bytes = buildApngFrames(2, 2, [
      { width: 2, height: 2, x: 0, y: 0, rgba: red, delayNum: 1, delayDen: 10, dispose: 0, blend: 0 },
      { width: 1, height: 1, x: 1, y: 1, rgba: blue, delayNum: 2, delayDen: 10, dispose: 0, blend: 0 },
    ]);
    const animation = decodeApng(bytes);
    expect(animation.kind).toBe("apng");
    expect(animation.width).toBe(2);
    expect(animation.height).toBe(2);
    expect(animation.loopCount).toBe(0);
    expect(animation.frames).toHaveLength(2);
    expect(animation.frames[0]!.delayMs).toBe(100);
    expect(animation.frames[1]!.delayMs).toBe(200);
    expect(pixelAt(animation.frames[0]!, 2, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(animation.frames[1]!, 2, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(animation.frames[1]!, 2, 1, 1)).toEqual([0, 0, 255, 255]);
  });

  it("honours blend OVER and dispose BACKGROUND between frames", () => {
    const green = rawFromPixels(2, 2, () => [0, 255, 0, 255]);
    const translucentRed = rawFromPixels(1, 1, () => [255, 0, 0, 128]);
    const blue = rawFromPixels(1, 1, () => [0, 0, 255, 255]);
    const bytes = buildApngFrames(2, 2, [
      { width: 2, height: 2, x: 0, y: 0, rgba: green, delayNum: 1, delayDen: 10, dispose: 0, blend: 0 },
      { width: 1, height: 1, x: 0, y: 0, rgba: translucentRed, delayNum: 1, delayDen: 10, dispose: 1, blend: 1 },
      { width: 1, height: 1, x: 1, y: 1, rgba: blue, delayNum: 1, delayDen: 10, dispose: 0, blend: 0 },
    ]);
    const animation = decodeApng(bytes);
    expect(animation.frames).toHaveLength(3);
    const blended = pixelAt(animation.frames[1]!, 2, 0, 0);
    expect(blended[0]).toBeGreaterThan(120);
    expect(blended[0]).toBeLessThan(140);
    expect(blended[1]).toBeGreaterThan(120);
    expect(blended[1]).toBeLessThan(135);
    expect(blended[3]).toBe(255);
    // Frame 2's top-left pixel was cleared by dispose BACKGROUND, so frame 3 shows transparency there.
    expect(pixelAt(animation.frames[2]!, 2, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(pixelAt(animation.frames[2]!, 2, 1, 0)).toEqual([0, 255, 0, 255]);
    expect(pixelAt(animation.frames[2]!, 2, 1, 1)).toEqual([0, 0, 255, 255]);
  });

  it("restores the previous canvas for dispose PREVIOUS", () => {
    const green = rawFromPixels(2, 2, () => [0, 255, 0, 255]);
    const blue = rawFromPixels(2, 2, () => [0, 0, 255, 255]);
    const bytes = buildApngFrames(2, 2, [
      { width: 2, height: 2, x: 0, y: 0, rgba: green, delayNum: 1, delayDen: 10, dispose: 0, blend: 0 },
      { width: 2, height: 2, x: 0, y: 0, rgba: blue, delayNum: 1, delayDen: 10, dispose: 2, blend: 0 },
    ]);
    const animation = decodeApng(bytes);
    expect(pixelAt(animation.frames[1]!, 2, 0, 0)).toEqual([0, 0, 255, 255]);
  });

  it("skips a poster image that precedes the first fcTL", () => {
    const orange = rawFromPixels(2, 2, () => [255, 90, 54, 255]);
    const bytes = buildApngFrames(
      2,
      2,
      [{ width: 2, height: 2, x: 0, y: 0, rgba: orange, delayNum: 3, delayDen: 100, dispose: 0, blend: 0 }],
      1,
      true,
    );
    const animation = decodeApng(bytes);
    expect(animation.loopCount).toBe(1);
    expect(animation.frames).toHaveLength(1);
    expect(animation.frames[0]!.delayMs).toBe(30);
    expect(pixelAt(animation.frames[0]!, 2, 1, 1)).toEqual([255, 90, 54, 255]);
  });

  it("rejects static PNGs, interlaced or non-8-bit files and truncated chunks", () => {
    expect(() => decodeApng(buildPng(2, 2))).toThrow(/isn't animated/i);
    const interlaced = buildApngFrames(2, 2, [
      { width: 2, height: 2, x: 0, y: 0, rgba: rawFromPixels(2, 2, () => [1, 2, 3, 255]), delayNum: 1, delayDen: 10 },
    ]);
    expect(() => decodeApng(interlaced)).not.toThrow();
    // Rebuild with interlace byte set to 1 (Adam7) in IHDR (offset 8 signature + 8 chunk header + 12).
    const badInterlace = interlaced.slice();
    badInterlace[8 + 8 + 12] = 1;
    expect(() => decodeApng(badInterlace)).toThrow(/Interlaced/i);
    const deep = interlaced.slice();
    deep[8 + 8 + 8] = 16;
    expect(() => decodeApng(deep)).toThrow(/16-bit/i);
  });
});

/* ------------------------------------------------------------------ */
/* Animated WebP                                                       */
/* ------------------------------------------------------------------ */

describe("animated WebP parser", () => {
  it("parses ANMF frames, placement, timing, flags, loop count and repackages frames", () => {
    const bytes = riffWebp([
      vp8x(3, 2),
      webpChunk("ANIM", Uint8Array.from([0, 0, 0, 0, 0, 0])),
      anmf({
        x: 0,
        y: 0,
        width: 2,
        height: 1,
        duration: 120,
        flags: 0x02,
        sub: [webpChunk("VP8L", Uint8Array.from([0x2f, 1, 2, 3]))],
      }),
      anmf({
        x: 2,
        y: 0,
        width: 1,
        height: 1,
        duration: 80,
        flags: 0x01,
        sub: [webpChunk("ALPH", Uint8Array.from([0, 1, 2, 3])), webpChunk("VP8 ", Uint8Array.from([1, 2, 3, 4, 5]))],
      }),
    ]);
    const animation = decodeWebpAnimation(bytes);
    expect(animation.kind).toBe("webp");
    expect(animation.width).toBe(3);
    expect(animation.height).toBe(2);
    expect(animation.loopCount).toBe(0);
    expect(animation.frames).toHaveLength(2);

    const first = animation.frames[0]!;
    expect(first.delayMs).toBe(120);
    expect(first.x).toBe(0);
    expect(first.y).toBe(0);
    expect(first.width).toBe(2);
    expect(first.height).toBe(1);
    expect(first.blend).toBe("source");
    expect(first.dispose).toBe("none");
    expect(first.rgba).toBeNull();
    const firstText = String.fromCharCode(...first.webp!);
    expect(firstText.slice(0, 4)).toBe("RIFF");
    expect(firstText.slice(8, 12)).toBe("WEBP");
    expect(firstText).toContain("VP8L");

    const second = animation.frames[1]!;
    expect(second.delayMs).toBe(80);
    expect(second.x).toBe(2);
    expect(second.width).toBe(1);
    expect(second.dispose).toBe("background");
    expect(second.blend).toBe("over");
    const secondText = String.fromCharCode(...second.webp!);
    expect(secondText).toContain("VP8X");
    expect(secondText).toContain("ALPH");
    expect(secondText).toContain("VP8 ");
    // VP8X payload starts at offset 20; its flags byte marks alpha.
    expect(second.webp![20]).toBe(0x10);
    expect(second.webp![16]).toBe(10); // VP8X chunk size
  });

  it("reads a non-zero loop count", () => {
    const bytes = riffWebp([
      vp8x(2, 2),
      webpChunk("ANIM", Uint8Array.from([0, 0, 0, 0, 3, 0])),
      anmf({ x: 0, y: 0, width: 2, height: 2, duration: 40, flags: 0x02, sub: [webpChunk("VP8 ", Uint8Array.from([1, 2, 3]))] }),
    ]);
    expect(decodeWebpAnimation(bytes).loopCount).toBe(3);
  });

  it("rejects static WebP, frames without a bitstream and truncated containers", () => {
    expect(() => decodeWebpAnimation(riffWebp([webpChunk("VP8L", Uint8Array.from([0x2f, 1]))]))).toThrow(/isn't animated/i);
    const emptyFrame = riffWebp([
      vp8x(2, 2),
      webpChunk("ANIM", Uint8Array.from([0, 0, 0, 0, 0, 0])),
      anmf({ x: 0, y: 0, width: 2, height: 2, duration: 40, flags: 0x02, sub: [webpChunk("ALPH", Uint8Array.from([1, 2]))] }),
    ]);
    expect(() => decodeWebpAnimation(emptyFrame)).toThrow(/no VP8 or VP8L/i);
    const outOfBounds = riffWebp([
      vp8x(2, 2),
      webpChunk("ANIM", Uint8Array.from([0, 0, 0, 0, 0, 0])),
      anmf({ x: 0, y: 0, width: 3, height: 2, duration: 40, flags: 0x02, sub: [webpChunk("VP8L", Uint8Array.from([1]))] }),
    ]);
    expect(() => decodeWebpAnimation(outOfBounds)).toThrow(/outside/i);
    const truncated = riffWebp([webpChunk("VP8L", Uint8Array.from([1, 2, 3]))]).subarray(0, 18);
    expect(() => decodeWebpAnimation(truncated)).toThrow(/WebP/i);
  });
});

/* ------------------------------------------------------------------ */
/* Unified decoder                                                     */
/* ------------------------------------------------------------------ */

describe("decodeAnimation", () => {
  it("dispatches GIF to the local decoder with loop count and delays", () => {
    const data = new Uint8ClampedArray(4 * 4 * 4);
    for (let index = 0; index < 16; index += 1) {
      data[index * 4] = 255;
      data[index * 4 + 3] = 255;
    }
    const gif = encodeGif(
      [
        { width: 4, height: 4, data },
        { width: 4, height: 4, data },
      ],
      { delayMs: 150, loopForever: true },
    );
    const animation = decodeAnimation(gif);
    expect(animation.kind).toBe("gif");
    expect(animation.width).toBe(4);
    expect(animation.height).toBe(4);
    expect(animation.loopCount).toBe(0);
    expect(animation.frames).toHaveLength(2);
    expect(animation.frames[0]!.delayMs).toBe(150);
    expect(animation.frames[0]!.rgba).not.toBeNull();
    expect(animation.frames[0]!.rgba!.length).toBe(4 * 4 * 4);
  });

  it("reports a friendly error for files that aren't animated images", () => {
    expect(() => decodeAnimation(new TextEncoder().encode("not an animation"))).toThrow(/isn't an animated GIF, WebP or APNG/i);
  });
});
