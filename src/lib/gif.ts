/**
 * Self-contained GIF89a encoder + decoder. No dependency, no WASM — just the
 * LZW bits and a global 256-colour median-cut palette for encoding, and a
 * compositing reader used for round-trip tests and frame extraction.
 */

export interface GifEncodeFrame {
  width: number;
  height: number;
  /** RGBA pixel data, length at least width * height * 4. */
  data: Uint8ClampedArray | Uint8Array;
}

export interface GifEncodeOptions {
  /** Frame delay in milliseconds (clamped to GIF's 10 ms centiseconds). */
  delayMs?: number;
  /** Include the NETSCAPE2.0 looping extension with loop count 0 (forever). */
  loopForever?: boolean;
  /** RGB matte used to flatten transparent pixels. Defaults to white. */
  backgroundColor?: [number, number, number];
  /** Palette size, clamped to 2..256. Defaults to 256. */
  maxColors?: number;
}

export interface DecodedGifFrame {
  left: number;
  top: number;
  width: number;
  height: number;
  delayMs: number;
  disposal: number;
  /** Full composited canvas for this frame, logical screen size, RGBA. */
  rgba: Uint8ClampedArray;
}

export interface DecodedGif {
  width: number;
  height: number;
  /** 0 means loop forever; null when no NETSCAPE2.0 loop block was present. */
  loopCount: number | null;
  frames: DecodedGifFrame[];
}

function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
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

function u16(value: number): [number, number] {
  return [value & 0xff, (value >> 8) & 0xff];
}

/* ------------------------------------------------------------------ */
/* Palette quantisation (5-bit RGB histogram + weighted median cut).   */
/* ------------------------------------------------------------------ */

interface WeightedColor {
  r: number;
  g: number;
  b: number;
  count: number;
}

interface ColorBox {
  entries: WeightedColor[];
  minR: number;
  maxR: number;
  minG: number;
  maxG: number;
  minB: number;
  maxB: number;
  count: number;
}

function makeBox(entries: WeightedColor[]): ColorBox {
  let minR = 255;
  let maxR = 0;
  let minG = 255;
  let maxG = 0;
  let minB = 255;
  let maxB = 0;
  let count = 0;
  for (const entry of entries) {
    if (entry.r < minR) minR = entry.r;
    if (entry.r > maxR) maxR = entry.r;
    if (entry.g < minG) minG = entry.g;
    if (entry.g > maxG) maxG = entry.g;
    if (entry.b < minB) minB = entry.b;
    if (entry.b > maxB) maxB = entry.b;
    count += entry.count;
  }
  return { entries, minR, maxR, minG, maxG, minB, maxB, count };
}

function widestAxis(box: ColorBox): "r" | "g" | "b" {
  const ranges: Array<["r" | "g" | "b", number]> = [
    ["r", box.maxR - box.minR],
    ["g", box.maxG - box.minG],
    ["b", box.maxB - box.minB],
  ];
  ranges.sort((a, b) => b[1] - a[1]);
  return ranges[0]![0];
}

function buildGlobalPalette(frames: GifEncodeFrame[], background: [number, number, number], maxColors: number): number[] {
  const width = frames[0]!.width;
  const height = frames[0]!.height;
  const pixelCount = width * height;
  const perFrame = Math.max(1000, Math.floor(120_000 / frames.length));
  const stride = Math.max(1, Math.ceil(pixelCount / perFrame));
  const histogram = new Map<number, number>();
  for (const frame of frames) {
    for (let index = 0; index < pixelCount; index += stride) {
      const offset = index * 4;
      const alpha = (frame.data[offset + 3] ?? 255) / 255;
      const r = Math.round((frame.data[offset] ?? 0) * alpha + background[0] * (1 - alpha));
      const g = Math.round((frame.data[offset + 1] ?? 0) * alpha + background[1] * (1 - alpha));
      const b = Math.round((frame.data[offset + 2] ?? 0) * alpha + background[2] * (1 - alpha));
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      histogram.set(key, (histogram.get(key) ?? 0) + 1);
    }
  }
  const entries: WeightedColor[] = [...histogram.entries()].map(([key, count]) => ({
    r: ((key >> 10) & 31) * 8 + 4,
    g: ((key >> 5) & 31) * 8 + 4,
    b: (key & 31) * 8 + 4,
    count,
  }));
  if (entries.length === 0) return [0x808080];
  let boxes: ColorBox[] = [makeBox(entries)];
  while (boxes.length < maxColors) {
    let bestIndex = -1;
    let bestScore = 0;
    for (let index = 0; index < boxes.length; index += 1) {
      const box = boxes[index]!;
      if (box.entries.length < 2) continue;
      const axis = widestAxis(box);
      const range = axis === "r" ? box.maxR - box.minR : axis === "g" ? box.maxG - box.minG : box.maxB - box.minB;
      const score = range * box.count;
      if (range > 0 && score > bestScore) {
        bestScore = score;
        bestIndex = index;
      }
    }
    if (bestIndex < 0) break;
    const box = boxes[bestIndex]!;
    const axis = widestAxis(box);
    const sorted = [...box.entries].sort((a, b) => a[axis] - b[axis]);
    let running = 0;
    let splitAt = 1;
    for (let index = 0; index < sorted.length - 1; index += 1) {
      running += sorted[index]!.count;
      splitAt = index + 1;
      if (running >= box.count / 2) break;
    }
    const left = sorted.slice(0, splitAt);
    const right = sorted.slice(splitAt);
    if (left.length === 0 || right.length === 0) break;
    boxes = [...boxes.slice(0, bestIndex), makeBox(left), makeBox(right), ...boxes.slice(bestIndex + 1)];
  }
  return boxes.map((box) => {
    let r = 0;
    let g = 0;
    let b = 0;
    for (const entry of box.entries) {
      r += entry.r * entry.count;
      g += entry.g * entry.count;
      b += entry.b * entry.count;
    }
    return (
      (Math.round(r / box.count) << 16) |
      (Math.round(g / box.count) << 8) |
      Math.round(b / box.count)
    );
  });
}

/* ------------------------------------------------------------------ */
/* LZW encoder (GIF flavour: LSB-first, clear + end-of-information).   */
/* ------------------------------------------------------------------ */

class BitWriter {
  private bytes: number[] = [];
  private current = 0;
  private bitCount = 0;

  write(code: number, size: number): void {
    this.current |= code << this.bitCount;
    this.bitCount += size;
    while (this.bitCount >= 8) {
      this.bytes.push(this.current & 0xff);
      this.current >>= 8;
      this.bitCount -= 8;
    }
  }

  finish(): Uint8Array {
    if (this.bitCount > 0) this.bytes.push(this.current & 0xff);
    return Uint8Array.from(this.bytes);
  }
}

function lzwEncode(indices: Uint8Array, minCodeSize: number): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  const writer = new BitWriter();
  let codeSize = minCodeSize + 1;
  let nextCode = endCode + 1;
  let dictionary = new Map<number, number>();
  writer.write(clearCode, codeSize);
  if (indices.length === 0) {
    writer.write(endCode, codeSize);
    return writer.finish();
  }
  let prefix = indices[0]!;
  for (let index = 1; index < indices.length; index += 1) {
    const suffix = indices[index]!;
    const key = (prefix << 8) | suffix;
    const existing = dictionary.get(key);
    if (existing !== undefined) {
      prefix = existing;
      continue;
    }
    writer.write(prefix, codeSize);
    if (nextCode < 4096) {
      dictionary.set(key, nextCode);
      nextCode += 1;
      // The decoder is one dictionary entry behind the encoder, so the new
      // bit width starts one emitted code later than the encoder's own table
      // filling up (nextCode === 2^codeSize + 1).
      if (nextCode === (1 << codeSize) + 1 && codeSize < 12) codeSize += 1;
    } else {
      writer.write(clearCode, codeSize);
      dictionary = new Map<number, number>();
      codeSize = minCodeSize + 1;
      nextCode = endCode + 1;
    }
    prefix = suffix;
  }
  writer.write(prefix, codeSize);
  // The decoder adds the final dictionary entry after reading that last code,
  // so its code width may grow by one step just before the end marker.
  if (nextCode === 1 << codeSize && codeSize < 12) codeSize += 1;
  writer.write(endCode, codeSize);
  return writer.finish();
}

function packSubBlocks(data: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  for (let offset = 0; offset < data.length; offset += 255) {
    const chunk = data.subarray(offset, Math.min(data.length, offset + 255));
    const block = new Uint8Array(1 + chunk.length);
    block[0] = chunk.length;
    block.set(chunk, 1);
    parts.push(block);
  }
  parts.push(new Uint8Array([0]));
  return concatBytes(parts);
}

/**
 * Encode RGBA frames into an animated GIF89a with a shared 256-colour palette.
 * Frames must all be the same size; transparent pixels are flattened onto
 * `backgroundColor` (GIF has no alpha blending).
 */
export function encodeGif(frames: GifEncodeFrame[], options: GifEncodeOptions = {}): Uint8Array {
  if (frames.length === 0) throw new Error("Add at least one frame to make a GIF.");
  const width = Math.round(frames[0]!.width);
  const height = Math.round(frames[0]!.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    throw new Error("GIF frames need a positive width and height.");
  }
  if (width > 65535 || height > 65535) throw new Error("GIF frames can't be larger than 65535 px.");
  for (const frame of frames) {
    if (Math.round(frame.width) !== width || Math.round(frame.height) !== height) {
      throw new Error("Every GIF frame must be the same size.");
    }
    if (frame.data.length < width * height * 4) throw new Error("A GIF frame has fewer pixels than its size expects.");
  }
  if (frames.length > 65535) throw new Error("A GIF can't hold more than 65535 frames.");

  const background: [number, number, number] = options.backgroundColor ?? [255, 255, 255];
  const maxColors = clampInt(options.maxColors ?? 256, 2, 256, 256);
  const delay = clampInt(Math.round((options.delayMs ?? 400) / 10), 1, 65535, 40);
  const palette = buildGlobalPalette(frames, background, maxColors);
  const loopForever = options.loopForever ?? true;

  const parts: Uint8Array[] = [];
  parts.push(new TextEncoder().encode("GIF89a"));

  // Logical screen descriptor: global colour table, 256 entries, 8-bit colour.
  const lsd = new Uint8Array(7);
  lsd.set(u16(width), 0);
  lsd.set(u16(height), 2);
  lsd[4] = 0xf7;
  lsd[5] = 0;
  lsd[6] = 0;
  parts.push(lsd);

  // Global colour table, always padded to 256 entries (768 bytes).
  const gct = new Uint8Array(768);
  palette.forEach((rgb, index) => {
    gct[index * 3] = (rgb >> 16) & 0xff;
    gct[index * 3 + 1] = (rgb >> 8) & 0xff;
    gct[index * 3 + 2] = rgb & 0xff;
  });
  parts.push(gct);

  if (loopForever) {
    const netscape = new Uint8Array(19);
    netscape[0] = 0x21;
    netscape[1] = 0xff;
    netscape[2] = 0x0b;
    const label = new TextEncoder().encode("NETSCAPE2.0");
    netscape.set(label, 3);
    netscape[14] = 0x03;
    netscape[15] = 0x01;
    netscape[16] = 0;
    netscape[17] = 0;
    netscape[18] = 0;
    parts.push(netscape);
  }

  const cache = new Map<number, number>();
  for (const frame of frames) {
    const indices = new Uint8Array(width * height);
    for (let index = 0; index < width * height; index += 1) {
      const offset = index * 4;
      const alpha = (frame.data[offset + 3] ?? 255) / 255;
      const r = Math.round((frame.data[offset] ?? 0) * alpha + background[0] * (1 - alpha));
      const g = Math.round((frame.data[offset + 1] ?? 0) * alpha + background[1] * (1 - alpha));
      const b = Math.round((frame.data[offset + 2] ?? 0) * alpha + background[2] * (1 - alpha));
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      let mapped = cache.get(key);
      if (mapped === undefined) {
        let best = 0;
        let bestDistance = Infinity;
        for (let pal = 0; pal < palette.length; pal += 1) {
          const candidate = palette[pal]!;
          const dr = r - ((candidate >> 16) & 0xff);
          const dg = g - ((candidate >> 8) & 0xff);
          const db = b - (candidate & 0xff);
          const distance = dr * dr * 3 + dg * dg * 4 + db * db * 2;
          if (distance < bestDistance) {
            bestDistance = distance;
            best = pal;
          }
        }
        mapped = best;
        cache.set(key, mapped);
      }
      indices[index] = mapped;
    }

    // Graphic control extension: disposal 1 (leave in place), delay, no transparency.
    const gce = new Uint8Array([0x21, 0xf9, 0x04, 0x04, delay & 0xff, (delay >> 8) & 0xff, 0x00, 0x00]);
    parts.push(gce);

    // Image descriptor: full-frame, no local colour table, not interlaced.
    const descriptor = new Uint8Array(10);
    descriptor[0] = 0x2c;
    descriptor.set(u16(0), 1);
    descriptor.set(u16(0), 3);
    descriptor.set(u16(width), 5);
    descriptor.set(u16(height), 7);
    descriptor[9] = 0;
    parts.push(descriptor);

    parts.push(new Uint8Array([8]));
    parts.push(packSubBlocks(lzwEncode(indices, 8)));
  }
  parts.push(new Uint8Array([0x3b]));
  return concatBytes(parts);
}

/* ------------------------------------------------------------------ */
/* GIF decoder (handles global/local palettes, transparency, disposal, */
/* interlacing and the NETSCAPE2.0 loop block).                        */
/* ------------------------------------------------------------------ */

function lzwDecode(data: Uint8Array, minCodeSize: number, pixelCount: number): Uint8Array {
  if (minCodeSize < 2 || minCodeSize > 11) throw new Error("This GIF has an invalid LZW code size.");
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = endCode + 1;
  let dictionary: Array<number[] | undefined> = [];
  const reset = () => {
    dictionary = [];
    for (let code = 0; code < clearCode; code += 1) dictionary[code] = [code];
    codeSize = minCodeSize + 1;
    nextCode = endCode + 1;
  };
  reset();

  const out = new Uint8Array(pixelCount);
  let outPos = 0;
  let bitPos = 0;
  const readCode = (): number => {
    let code = 0;
    for (let bit = 0; bit < codeSize; bit += 1) {
      const byteIndex = Math.floor(bitPos / 8);
      if (byteIndex >= data.length) return -1;
      code |= ((data[byteIndex]! >> (bitPos % 8)) & 1) << bit;
      bitPos += 1;
    }
    return code;
  };

  let previous: number[] | null = null;
  while (outPos < pixelCount) {
    const code = readCode();
    if (code < 0 || code === endCode) break;
    if (code === clearCode) {
      reset();
      previous = null;
      continue;
    }
    let entry: number[] | undefined;
    if (code < nextCode) entry = dictionary[code];
    else if (code === nextCode && previous) entry = [...previous, previous[0]!];
    if (!entry) throw new Error("This GIF contains damaged LZW image data.");
    for (const value of entry) {
      if (outPos < pixelCount) out[outPos] = value;
      outPos += 1;
    }
    if (previous) {
      if (nextCode < 4096) {
        dictionary[nextCode] = [...previous, entry[0]!];
        nextCode += 1;
        if (nextCode === 1 << codeSize && codeSize < 12) codeSize += 1;
      }
    }
    previous = entry;
  }
  return out;
}

function interlaceOrder(height: number): number[] {
  const rows: number[] = [];
  for (const [start, step] of [
    [0, 8],
    [4, 8],
    [2, 4],
    [1, 2],
  ] as const) {
    for (let row = start; row < height; row += step) rows.push(row);
  }
  return rows;
}

function readU16(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}

/** Parse and composite an animated GIF into full RGBA frames. */
export function decodeGif(input: Uint8Array | ArrayBuffer): DecodedGif {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 13) throw new Error("This file is too short to be a GIF.");
  const signature = String.fromCharCode(...bytes.subarray(0, 6));
  if (signature !== "GIF87a" && signature !== "GIF89a") throw new Error("This file isn't a GIF.");
  const width = readU16(bytes, 6);
  const height = readU16(bytes, 8);
  if (width < 1 || height < 1) throw new Error("This GIF has no canvas size.");
  const packed = bytes[10]!;
  let pos = 13;
  let globalPalette: Uint8Array | null = null;
  if (packed & 0x80) {
    const size = 3 * (1 << ((packed & 0x07) + 1));
    if (pos + size > bytes.length) throw new Error("This GIF's colour table is cut off.");
    globalPalette = bytes.subarray(pos, pos + size);
    pos += size;
  }

  const canvas = new Uint8Array(width * height * 4);
  const frames: DecodedGifFrame[] = [];
  let loopCount: number | null = null;
  let gce = { disposal: 0, delayMs: 0, transparentIndex: -1 };

  const readSubBlocks = (): Uint8Array => {
    const chunks: Uint8Array[] = [];
    while (true) {
      if (pos >= bytes.length) throw new Error("This GIF ends in the middle of a data block.");
      const size = bytes[pos]!;
      pos += 1;
      if (size === 0) break;
      if (pos + size > bytes.length) throw new Error("This GIF ends in the middle of a data block.");
      chunks.push(bytes.subarray(pos, pos + size));
      pos += size;
    }
    return concatBytes(chunks);
  };

  while (pos < bytes.length) {
    const introducer = bytes[pos]!;
    pos += 1;
    if (introducer === 0x3b) break;
    if (introducer === 0x21) {
      if (pos >= bytes.length) throw new Error("This GIF ends in the middle of an extension.");
      const label = bytes[pos]!;
      pos += 1;
      if (label === 0xf9) {
        if (pos >= bytes.length) throw new Error("This GIF ends in the middle of a control block.");
        const size = bytes[pos]!;
        pos += 1;
        if (size >= 4) {
          if (pos + size > bytes.length) throw new Error("This GIF ends in the middle of a control block.");
          const control = bytes[pos]!;
          gce = {
            disposal: (control >> 2) & 0x07,
            delayMs: readU16(bytes, pos + 1) * 10,
            transparentIndex: control & 0x01 ? bytes[pos + 3]! : -1,
          };
        }
        pos += size;
        // Skip any remaining sub-blocks, including the zero terminator.
        while (true) {
          if (pos >= bytes.length) break;
          const terminator = bytes[pos]!;
          pos += 1;
          if (terminator === 0) break;
          pos += terminator;
        }
      } else if (label === 0xff) {
        let sawNetscape = false;
        while (true) {
          if (pos >= bytes.length) throw new Error("This GIF ends in the middle of an application block.");
          const size = bytes[pos]!;
          pos += 1;
          if (size === 0) break;
          if (pos + size > bytes.length) throw new Error("This GIF ends in the middle of an application block.");
          const data = bytes.subarray(pos, pos + size);
          if (!sawNetscape) {
            if (size === 11 && String.fromCharCode(...data) === "NETSCAPE2.0") sawNetscape = true;
          } else if (size === 3 && data[0] === 1) {
            loopCount = data[1]! | (data[2]! << 8);
          }
          pos += size;
        }
      } else {
        readSubBlocks();
      }
      continue;
    }
    if (introducer !== 0x2c) throw new Error("This GIF contains an unexpected block.");
    if (pos + 9 > bytes.length) throw new Error("This GIF ends in the middle of an image header.");
    const left = readU16(bytes, pos);
    const top = readU16(bytes, pos + 2);
    const frameWidth = readU16(bytes, pos + 4);
    const frameHeight = readU16(bytes, pos + 6);
    const imagePacked = bytes[pos + 8]!;
    pos += 9;
    let palette = globalPalette;
    if (imagePacked & 0x80) {
      const size = 3 * (1 << ((imagePacked & 0x07) + 1));
      if (pos + size > bytes.length) throw new Error("This GIF's local colour table is cut off.");
      palette = bytes.subarray(pos, pos + size);
      pos += size;
    }
    if (pos >= bytes.length) throw new Error("This GIF ends before its image data.");
    const minCodeSize = bytes[pos]!;
    pos += 1;
    const compressed = readSubBlocks();
    if (frameWidth < 1 || frameHeight < 1) throw new Error("This GIF has an empty image frame.");
    if (!palette) throw new Error("This GIF is missing its colour table.");
    const indices = lzwDecode(compressed, minCodeSize, frameWidth * frameHeight);
    const interlaced = (imagePacked & 0x40) !== 0;
    const rows = interlaced ? interlaceOrder(frameHeight) : null;
    const backup = gce.disposal === 3 ? canvas.slice() : null;

    for (let pixel = 0; pixel < frameWidth * frameHeight; pixel += 1) {
      const paletteIndex = indices[pixel]!;
      if (paletteIndex === gce.transparentIndex) continue;
      if (paletteIndex * 3 + 2 >= palette.length) continue;
      const rowInPass = Math.floor(pixel / frameWidth);
      const y = top + (rows ? rows[rowInPass]! : rowInPass);
      const x = left + (pixel % frameWidth);
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const target = (y * width + x) * 4;
      canvas[target] = palette[paletteIndex * 3]!;
      canvas[target + 1] = palette[paletteIndex * 3 + 1]!;
      canvas[target + 2] = palette[paletteIndex * 3 + 2]!;
      canvas[target + 3] = 255;
    }

    frames.push({
      left,
      top,
      width: frameWidth,
      height: frameHeight,
      delayMs: gce.delayMs,
      disposal: gce.disposal,
      rgba: new Uint8ClampedArray(canvas),
    });

    if (gce.disposal === 2) {
      for (let y = top; y < Math.min(height, top + frameHeight); y += 1) {
        for (let x = left; x < Math.min(width, left + frameWidth); x += 1) {
          const target = (y * width + x) * 4;
          canvas[target] = 0;
          canvas[target + 1] = 0;
          canvas[target + 2] = 0;
          canvas[target + 3] = 0;
        }
      }
    } else if (gce.disposal === 3 && backup) {
      canvas.set(backup);
    }
    gce = { disposal: 0, delayMs: 0, transparentIndex: -1 };
  }
  if (frames.length === 0) throw new Error("This GIF has no image frames.");
  return { width, height, loopCount, frames };
}
