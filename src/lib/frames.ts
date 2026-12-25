/**
 * Animation frame extraction helpers. No dependency, no WASM:
 * - GIF: decoded by the local GIF89a decoder in `gif.ts`.
 * - APNG: PNG chunks are parsed and frames are inflated with fflate's
 *   `unzlibSync`, unfiltered and composited here (8-bit, non-interlaced).
 * - Animated WebP: the RIFF container is parsed here and each ANMF frame is
 *   repackaged as a standalone WebP blob for the browser's own image decoder,
 *   so the UI can composite frames without shipping a VP8/VP8L decoder.
 */

import { unzlibSync } from "fflate";
import { decodeGif } from "./gif";

export type AnimationKind = "gif" | "apng" | "webp";

export interface AnimationFrame {
  /** Frame delay in milliseconds. */
  delayMs: number;
  /** Full-canvas composited RGBA pixels (GIF and APNG only). */
  rgba: Uint8ClampedArray | null;
  /** Standalone WebP bytes for one frame (animated WebP only). */
  webp?: Uint8Array;
  /** Placement and size of the source frame on the logical canvas. */
  x: number;
  y: number;
  width: number;
  height: number;
  blend: "source" | "over";
  dispose: "none" | "background" | "previous";
}

export interface DecodedAnimation {
  kind: AnimationKind;
  width: number;
  height: number;
  /** 0 means loop forever; null when the file doesn't say. */
  loopCount: number | null;
  frames: AnimationFrame[];
}

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  let out = "";
  for (let index = 0; index < length; index += 1) out += String.fromCharCode(bytes[offset + index] ?? 0);
  return out;
}

function readU32(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) * 0x1000000 + ((bytes[offset + 1] ?? 0) << 16) + ((bytes[offset + 2] ?? 0) << 8) + (bytes[offset + 3] ?? 0)) >>> 0;
}

function readU16(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}

function readU24LE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8) | ((bytes[offset + 2] ?? 0) << 16);
}

function readU16LE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

function isPng(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  for (let index = 0; index < 8; index += 1) if (bytes[index] !== PNG_SIGNATURE[index]) return false;
  return true;
}

function isRiffWebp(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP";
}

interface PngChunk {
  type: string;
  data: Uint8Array;
}

function readPngChunks(bytes: Uint8Array): PngChunk[] {
  if (!isPng(bytes)) throw new Error("This file isn't a PNG.");
  const chunks: PngChunk[] = [];
  let pos = 8;
  while (pos + 12 <= bytes.length) {
    const length = readU32(bytes, pos);
    const type = ascii(bytes, pos + 4, 4);
    const start = pos + 8;
    const end = start + length;
    if (end + 4 > bytes.length) throw new Error("This PNG is truncated — a chunk runs past the end of the file.");
    chunks.push({ type, data: bytes.subarray(start, end) });
    pos = end + 4;
    if (type === "IEND") break;
  }
  return chunks;
}

/** Identify animated images by their container bytes; returns null for static or unknown files. */
export function detectAnimationKind(input: Uint8Array | ArrayBuffer): AnimationKind | null {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length >= 6) {
    const sig = ascii(bytes, 0, 6);
    if (sig === "GIF87a" || sig === "GIF89a") return "gif";
  }
  if (isPng(bytes)) {
    try {
      const chunks = readPngChunks(bytes);
      const hasActl = chunks.some((chunk) => chunk.type === "acTL");
      const hasFctl = chunks.some((chunk) => chunk.type === "fcTL");
      return hasActl && hasFctl ? "apng" : null;
    } catch {
      return null;
    }
  }
  if (isRiffWebp(bytes)) {
    try {
      const chunks = readRiffChunks(bytes);
      return chunks.some((chunk) => chunk.type === "ANMF") ? "webp" : null;
    } catch {
      return null;
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* GIF                                                                 */
/* ------------------------------------------------------------------ */

function decodeGifFrames(bytes: Uint8Array): DecodedAnimation {
  const gif = decodeGif(bytes);
  const frames: AnimationFrame[] = gif.frames.map((frame) => ({
    delayMs: frame.delayMs,
    rgba: frame.rgba,
    x: 0,
    y: 0,
    width: gif.width,
    height: gif.height,
    blend: "source",
    dispose: "none",
  }));
  return { kind: "gif", width: gif.width, height: gif.height, loopCount: gif.loopCount, frames };
}

/* ------------------------------------------------------------------ */
/* APNG                                                                */
/* ------------------------------------------------------------------ */

interface ApngControl {
  sequence: number;
  width: number;
  height: number;
  x: number;
  y: number;
  delayMs: number;
  dispose: "none" | "background" | "previous";
  blend: "source" | "over";
}

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/** Undo PNG scanline filters for an 8-bit non-interlaced image. */
function unfilterPng(raw: Uint8Array, width: number, height: number, channels: number): Uint8Array {
  const stride = width * channels;
  const out = new Uint8Array(stride * height);
  let pos = 0;
  for (let y = 0; y < height; y += 1) {
    if (pos >= raw.length) throw new Error("An APNG frame has less pixel data than its size expects.");
    const filter = raw[pos]!;
    pos += 1;
    const rowStart = y * stride;
    const prevStart = rowStart - stride;
    for (let x = 0; x < stride; x += 1) {
      const value = raw[pos + x] ?? 0;
      const left = x >= channels ? out[rowStart + x - channels]! : 0;
      const up = y > 0 ? out[prevStart + x]! : 0;
      const upLeft = y > 0 && x >= channels ? out[prevStart + x - channels]! : 0;
      let decoded = value;
      if (filter === 1) decoded = value + left;
      else if (filter === 2) decoded = value + up;
      else if (filter === 3) decoded = value + ((left + up) >> 1);
      else if (filter === 4) decoded = value + paeth(left, up, upLeft);
      else if (filter !== 0) throw new Error("An APNG frame uses an unknown scanline filter.");
      out[rowStart + x] = decoded & 0xff;
    }
    pos += stride;
  }
  return out;
}

function rawToRgba(
  pixels: Uint8Array,
  width: number,
  height: number,
  colorType: number,
  palette: Uint8Array | null,
  transparency: Uint8Array | null,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    const target = index * 4;
    if (colorType === 6) {
      out[target] = pixels[index * 4]!;
      out[target + 1] = pixels[index * 4 + 1]!;
      out[target + 2] = pixels[index * 4 + 2]!;
      out[target + 3] = pixels[index * 4 + 3]!;
    } else if (colorType === 2) {
      out[target] = pixels[index * 3]!;
      out[target + 1] = pixels[index * 3 + 1]!;
      out[target + 2] = pixels[index * 3 + 2]!;
      out[target + 3] = 255;
    } else if (colorType === 4) {
      const gray = pixels[index * 2]!;
      out[target] = gray;
      out[target + 1] = gray;
      out[target + 2] = gray;
      out[target + 3] = pixels[index * 2 + 1]!;
    } else if (colorType === 0) {
      const gray = pixels[index]!;
      out[target] = gray;
      out[target + 1] = gray;
      out[target + 2] = gray;
      out[target + 3] = 255;
    } else {
      const palIndex = pixels[index]!;
      if (palette) {
        out[target] = palette[palIndex * 3] ?? 0;
        out[target + 1] = palette[palIndex * 3 + 1] ?? 0;
        out[target + 2] = palette[palIndex * 3 + 2] ?? 0;
      }
      out[target + 3] = transparency && palIndex < transparency.length ? transparency[palIndex]! : 255;
    }
  }
  return out;
}

/** Blend one decoded APNG frame region onto the full RGBA canvas. */
function compositeRegion(
  canvas: Uint8ClampedArray,
  canvasWidth: number,
  canvasHeight: number,
  source: Uint8ClampedArray,
  control: ApngControl,
): void {
  for (let fy = 0; fy < control.height; fy += 1) {
    const cy = control.y + fy;
    if (cy < 0 || cy >= canvasHeight) continue;
    for (let fx = 0; fx < control.width; fx += 1) {
      const cx = control.x + fx;
      if (cx < 0 || cx >= canvasWidth) continue;
      const src = (fy * control.width + fx) * 4;
      const dst = (cy * canvasWidth + cx) * 4;
      const sa = source[src + 3]! / 255;
      if (control.blend === "source" || sa >= 1) {
        canvas[dst] = source[src]!;
        canvas[dst + 1] = source[src + 1]!;
        canvas[dst + 2] = source[src + 2]!;
        canvas[dst + 3] = source[src + 3]!;
        continue;
      }
      if (sa <= 0) continue;
      const da = canvas[dst + 3]! / 255;
      const outA = sa + da * (1 - sa);
      if (outA <= 0) {
        canvas[dst] = 0;
        canvas[dst + 1] = 0;
        canvas[dst + 2] = 0;
        canvas[dst + 3] = 0;
        continue;
      }
      canvas[dst] = Math.round((source[src]! * sa + canvas[dst]! * da * (1 - sa)) / outA);
      canvas[dst + 1] = Math.round((source[src + 1]! * sa + canvas[dst + 1]! * da * (1 - sa)) / outA);
      canvas[dst + 2] = Math.round((source[src + 2]! * sa + canvas[dst + 2]! * da * (1 - sa)) / outA);
      canvas[dst + 3] = Math.round(outA * 255);
    }
  }
}

function disposeRegion(canvas: Uint8ClampedArray, canvasWidth: number, canvasHeight: number, control: ApngControl): void {
  for (let fy = 0; fy < control.height; fy += 1) {
    const cy = control.y + fy;
    if (cy < 0 || cy >= canvasHeight) continue;
    for (let fx = 0; fx < control.width; fx += 1) {
      const cx = control.x + fx;
      if (cx < 0 || cx >= canvasWidth) continue;
      const dst = (cy * canvasWidth + cx) * 4;
      canvas[dst] = 0;
      canvas[dst + 1] = 0;
      canvas[dst + 2] = 0;
      canvas[dst + 3] = 0;
    }
  }
}

/**
 * Decode an APNG into composited full-canvas RGBA frames.
 * Supports 8-bit, non-interlaced PNGs with colour types 0, 2, 3, 4 and 6.
 */
export function decodeApng(input: Uint8Array | ArrayBuffer): DecodedAnimation {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const chunks = readPngChunks(bytes);
  const ihdr = chunks.find((chunk) => chunk.type === "IHDR");
  if (!ihdr || ihdr.data.length < 13) throw new Error("This PNG is missing its header.");
  const width = readU32(ihdr.data, 0);
  const height = readU32(ihdr.data, 4);
  const bitDepth = ihdr.data[8]!;
  const colorType = ihdr.data[9]!;
  const compression = ihdr.data[10]!;
  const filterMethod = ihdr.data[11]!;
  const interlace = ihdr.data[12]!;
  if (width < 1 || height < 1) throw new Error("This PNG has no canvas size.");
  if (compression !== 0 || filterMethod !== 0) throw new Error("This PNG uses an unsupported compression or filter method.");
  if (interlace !== 0) throw new Error("Interlaced APNG files aren't supported here — re-save the file without interlacing.");
  if (bitDepth !== 8) throw new Error(`${bitDepth}-bit APNG files aren't supported here — re-save it as 8-bit RGBA.`);
  const channels = CHANNELS[colorType];
  if (!channels) throw new Error("This APNG uses an unsupported colour type.");

  const paletteChunk = chunks.find((chunk) => chunk.type === "PLTE");
  const trnsChunk = chunks.find((chunk) => chunk.type === "tRNS");
  const palette = colorType === 3 ? paletteChunk?.data ?? null : null;
  const transparency = colorType === 3 ? trnsChunk?.data ?? null : null;
  if (colorType === 3 && !palette) throw new Error("This palette PNG is missing its colour table.");

  const actl = chunks.find((chunk) => chunk.type === "acTL");
  if (!actl || actl.data.length < 8) throw new Error("This PNG isn't animated — it has no acTL chunk.");
  const declaredFrames = readU32(actl.data, 0);
  const loopCount = readU32(actl.data, 4);

  // Determine whether the default image belongs to the animation: an fcTL must
  // appear before the first IDAT.
  const idatParts: Uint8Array[] = [];
  let firstFctlIndex = -1;
  let firstIdatIndex = -1;
  for (let index = 0; index < chunks.length; index += 1) {
    const chunk = chunks[index]!;
    if (chunk.type === "IDAT") {
      idatParts.push(chunk.data);
      if (firstIdatIndex < 0) firstIdatIndex = index;
    } else if (chunk.type === "fcTL" && firstFctlIndex < 0) {
      firstFctlIndex = index;
    }
  }
  const defaultIsFrame = firstFctlIndex >= 0 && firstIdatIndex >= 0 && firstFctlIndex < firstIdatIndex;

  // Group the default frame (if any) with the fcTL+fdAT frames after IDAT.
  interface RawFrame {
    control: ApngControl;
    parts: Uint8Array[];
  }
  const framesData: RawFrame[] = [];
  if (defaultIsFrame) {
    framesData.push({ control: parseFctl(chunks[firstFctlIndex]!.data, width, height), parts: idatParts });
  }
  const fctlAfter = chunks
    .map((chunk, index) => ({ chunk, index }))
    .filter((entry) => entry.chunk.type === "fcTL" && firstIdatIndex >= 0 && entry.index > firstIdatIndex);
  for (const entry of fctlAfter) {
    const control = parseFctl(entry.chunk.data, width, height);
    const parts: Uint8Array[] = [];
    for (let index = entry.index + 1; index < chunks.length; index += 1) {
      const next = chunks[index]!;
      if (next.type === "fcTL" || next.type === "IEND") break;
      if (next.type === "fdAT") {
        if (next.data.length < 4) throw new Error("An APNG frame data chunk is too short.");
        parts.push(next.data.subarray(4));
      }
    }
    framesData.push({ control, parts });
  }
  if (framesData.length === 0) throw new Error("This APNG has no animation frames.");
  if (declaredFrames > 0 && framesData.length > declaredFrames) framesData.length = declaredFrames;

  const canvas = new Uint8ClampedArray(width * height * 4);
  const frames: AnimationFrame[] = [];
  for (const frame of framesData) {
    if (frame.parts.length === 0) throw new Error("An APNG frame is missing its image data.");
    const compressed = concatParts(frame.parts);
    let inflated: Uint8Array;
    try {
      inflated = unzlibSync(compressed);
    } catch (caught) {
      throw new Error("An APNG frame's compressed data is damaged.", { cause: caught });
    }
    const raw = unfilterPng(inflated, frame.control.width, frame.control.height, channels);
    const rgba = rawToRgba(raw, frame.control.width, frame.control.height, colorType, palette, transparency);

    let backup: Uint8ClampedArray | null = null;
    if (frame.control.dispose === "previous") backup = canvas.slice();
    compositeRegion(canvas, width, height, rgba, frame.control);
    frames.push({
      delayMs: frame.control.delayMs,
      rgba: canvas.slice(),
      x: frame.control.x,
      y: frame.control.y,
      width: frame.control.width,
      height: frame.control.height,
      blend: frame.control.blend,
      dispose: frame.control.dispose,
    });
    if (frame.control.dispose === "background") disposeRegion(canvas, width, height, frame.control);
    else if (frame.control.dispose === "previous" && backup) canvas.set(backup);
  }

  return { kind: "apng", width, height, loopCount, frames };
}

function parseFctl(data: Uint8Array, canvasWidth: number, canvasHeight: number): ApngControl {
  if (data.length < 26) throw new Error("An APNG frame control chunk is too short.");
  const disposeCode = data[24]!;
  const blendCode = data[25]!;
  const delayNum = readU16(data, 20);
  const delayDen = readU16(data, 22);
  const control: ApngControl = {
    sequence: readU32(data, 0),
    width: readU32(data, 4),
    height: readU32(data, 8),
    x: readU32(data, 12),
    y: readU32(data, 16),
    delayMs: Math.round((delayNum / (delayDen === 0 ? 100 : delayDen)) * 1000),
    dispose: disposeCode === 1 ? "background" : disposeCode === 2 ? "previous" : "none",
    blend: blendCode === 1 ? "over" : "source",
  };
  if (control.width < 1 || control.height < 1) throw new Error("An APNG frame has an empty size.");
  if (control.x + control.width > canvasWidth || control.y + control.height > canvasHeight) {
    throw new Error("An APNG frame sits outside the image canvas.");
  }
  return control;
}

function concatParts(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Animated WebP (container parsing + frame repackaging)               */
/* ------------------------------------------------------------------ */

export interface RiffChunk {
  type: string;
  data: Uint8Array;
}

export function readRiffChunks(bytes: Uint8Array): RiffChunk[] {
  if (!isRiffWebp(bytes)) throw new Error("This file isn't a WebP.");
  const chunks: RiffChunk[] = [];
  let pos = 12;
  while (pos + 8 <= bytes.length) {
    const type = ascii(bytes, pos, 4);
    const size = (bytes[pos + 4] ?? 0) | ((bytes[pos + 5] ?? 0) << 8) | ((bytes[pos + 6] ?? 0) << 16) | ((bytes[pos + 7] ?? 0) << 24);
    const start = pos + 8;
    const end = start + size;
    if (size < 0 || end > bytes.length) throw new Error("This WebP is truncated — a chunk runs past the end of the file.");
    chunks.push({ type, data: bytes.subarray(start, end) });
    pos = end + (size & 1);
  }
  return chunks;
}

function riffChunk(type: string, data: Uint8Array): Uint8Array {
  const padded = data.length + (data.length & 1);
  const out = new Uint8Array(8 + padded);
  for (let index = 0; index < 4; index += 1) out[index] = type.charCodeAt(index);
  const size = data.length;
  out[4] = size & 0xff;
  out[5] = (size >> 8) & 0xff;
  out[6] = (size >> 16) & 0xff;
  out[7] = (size >> 24) & 0xff;
  out.set(data, 8);
  return out;
}

function wrapRiffWebp(body: Uint8Array[]): Uint8Array {
  let bodyLength = 0;
  for (const part of body) bodyLength += part.length;
  const out = new Uint8Array(12 + bodyLength);
  out.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  const riffSize = 4 + bodyLength;
  out[4] = riffSize & 0xff;
  out[5] = (riffSize >> 8) & 0xff;
  out[6] = (riffSize >> 16) & 0xff;
  out[7] = (riffSize >> 24) & 0xff;
  out.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  let offset = 12;
  for (const part of body) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Repackage one ANMF payload (ALPH/VP8/VP8L sub-chunks) as a standalone WebP image. */
function buildFrameWebp(payload: Uint8Array, width: number, height: number): { bytes: Uint8Array; error?: string } {
  const sub: RiffChunk[] = [];
  let pos = 16;
  while (pos + 8 <= payload.length) {
    const type = ascii(payload, pos, 4);
    const size = (payload[pos + 4] ?? 0) | ((payload[pos + 5] ?? 0) << 8) | ((payload[pos + 6] ?? 0) << 16) | ((payload[pos + 7] ?? 0) << 24);
    const start = pos + 8;
    const end = start + size;
    if (end > payload.length) break;
    sub.push({ type, data: payload.subarray(start, end) });
    pos = end + (size & 1);
  }
  const image = sub.find((chunk) => chunk.type === "VP8 " || chunk.type === "VP8L");
  if (!image) return { bytes: new Uint8Array(0), error: "This animated WebP frame has no VP8 or VP8L image bitstream." };
  const alpha = sub.find((chunk) => chunk.type === "ALPH");
  const body: Uint8Array[] = [];
  if (alpha && image.type === "VP8 ") {
    const vp8x = new Uint8Array(10);
    vp8x[0] = 0x10; // alpha flag
    const w = width - 1;
    const h = height - 1;
    vp8x[4] = w & 0xff;
    vp8x[5] = (w >> 8) & 0xff;
    vp8x[6] = (w >> 16) & 0xff;
    vp8x[7] = h & 0xff;
    vp8x[8] = (h >> 8) & 0xff;
    vp8x[9] = (h >> 16) & 0xff;
    body.push(riffChunk("VP8X", vp8x));
    body.push(riffChunk("ALPH", alpha.data));
  }
  body.push(riffChunk(image.type, image.data));
  return { bytes: wrapRiffWebp(body) };
}

/**
 * Parse an animated WebP into frames. Each frame carries a standalone WebP
 * blob that the browser can decode with createImageBitmap or an <img>.
 */
export function decodeWebpAnimation(input: Uint8Array | ArrayBuffer): DecodedAnimation {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const chunks = readRiffChunks(bytes);
  const vp8x = chunks.find((chunk) => chunk.type === "VP8X");
  const anim = chunks.find((chunk) => chunk.type === "ANIM");
  const anmf = chunks.filter((chunk) => chunk.type === "ANMF");
  if (!vp8x || !anim || anmf.length === 0) throw new Error("This WebP isn't animated — it has no ANIM/ANMF frames.");
  if (vp8x.data.length < 10) throw new Error("This WebP's extended header is too short.");
  const width = 1 + readU24LE(vp8x.data, 4);
  const height = 1 + readU24LE(vp8x.data, 7);
  const loopCount = anim.data.length >= 6 ? readU16LE(anim.data, 4) : null;
  const frames: AnimationFrame[] = [];
  for (const chunk of anmf) {
    const payload = chunk.data;
    if (payload.length < 16) throw new Error("An animated WebP frame header is too short.");
    const x = readU24LE(payload, 0) * 2;
    const y = readU24LE(payload, 3) * 2;
    const frameWidth = readU24LE(payload, 6) + 1;
    const frameHeight = readU24LE(payload, 9) + 1;
    const duration = readU24LE(payload, 12);
    const flags = payload[15]!;
    if (x + frameWidth > width || y + frameHeight > height) throw new Error("An animated WebP frame sits outside the image canvas.");
    const built = buildFrameWebp(payload, frameWidth, frameHeight);
    if (built.error) throw new Error(built.error);
    frames.push({
      delayMs: duration,
      rgba: null,
      webp: built.bytes,
      x,
      y,
      width: frameWidth,
      height: frameHeight,
      dispose: flags & 0x01 ? "background" : "none",
      blend: flags & 0x02 ? "source" : "over",
    });
  }
  return { kind: "webp", width, height, loopCount, frames };
}

/**
 * Decode any supported animated file into frames. GIF and APNG are composited
 * to RGBA here; WebP frames stay as standalone WebP blobs for the browser to
 * decode while compositing.
 */
export function decodeAnimation(input: Uint8Array | ArrayBuffer): DecodedAnimation {
  const kind = detectAnimationKind(input);
  if (kind === "gif") return decodeGifFrames(input instanceof Uint8Array ? input : new Uint8Array(input));
  if (kind === "apng") return decodeApng(input);
  if (kind === "webp") return decodeWebpAnimation(input);
  throw new Error("This file isn't an animated GIF, WebP or APNG. Drop an animated image to extract its frames.");
}
