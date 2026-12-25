/**
 * Pure planning and pixel maths for the image upscaler: target dimensions,
 * multi-step scale schedules and an unsharp-mask sharpen pass. No DOM APIs so
 * every function is unit-tested in Node.
 */

export type UpscaleMethod = "smooth" | "nearest" | "sharp";

export interface UpscalePlan {
  /** Target dimensions after clamping by `maxPixels`. */
  width: number;
  height: number;
  /** Effective scale actually applied (<= the requested one). */
  scale: number;
  /** Requested scale. */
  requestedScale: number;
  /** True when `maxPixels` forced a smaller scale than requested. */
  clamped: boolean;
  /** Largest scale that fits inside `maxPixels` for this source size. */
  maxScale: number;
}

export const MAX_UPSCALED_PIXELS = 40_000_000;

/** Work out the target size for an upscale, capping the total output pixels. */
export function planUpscale(width: number, height: number, requestedScale: number, maxPixels = MAX_UPSCALED_PIXELS): UpscalePlan {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const sourcePixels = w * h;
  const cap = Math.max(sourcePixels, Math.floor(maxPixels));
  const maxScale = Math.sqrt(cap / sourcePixels);
  const wanted = Math.max(1, Math.min(8, Number.isFinite(requestedScale) ? requestedScale : 1));
  const scale = Math.min(wanted, maxScale);
  const targetWidth = Math.max(1, Math.round(w * scale));
  const targetHeight = Math.max(1, Math.round(h * scale));
  // Guard against rounding pushing the pixels just past the cap.
  let finalScale = scale;
  let finalW = targetWidth;
  let finalH = targetHeight;
  while (finalW * finalH > cap && finalScale > 1) {
    finalScale -= 0.01;
    finalW = Math.max(1, Math.round(w * finalScale));
    finalH = Math.max(1, Math.round(h * finalScale));
  }
  return {
    width: finalW,
    height: finalH,
    scale: finalScale,
    requestedScale: wanted,
    clamped: finalScale < wanted - 1e-9,
    maxScale: Math.max(1, Math.min(8, maxScale)),
  };
}

/**
 * Cumulative intermediate scales for a smooth bicubic upscale. Canvas bicubic
 * interpolation gets soft past about 2×, so larger factors are applied in
 * steps of at most 2× (4× → 2×, 4×; 3× → 1.5×, 3×; 1.5× → 1.5×).
 */
export function smoothSteps(scale: number): number[] {
  if (!(scale > 1)) return [1];
  const steps: number[] = [];
  let current = 1;
  while (current * 2 < scale - 1e-9) {
    current *= 2;
    steps.push(current);
  }
  steps.push(scale);
  return steps;
}

/** Nearest-neighbour resample (keeps hard pixel edges for pixel art). */
export function nearestResize(data: Uint8ClampedArray, width: number, height: number, targetWidth: number, targetHeight: number): Uint8ClampedArray {
  const w = Math.max(1, Math.round(targetWidth));
  const h = Math.max(1, Math.round(targetHeight));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    const sy = Math.min(height - 1, Math.floor(((y + 0.5) * height) / h));
    for (let x = 0; x < w; x += 1) {
      const sx = Math.min(width - 1, Math.floor(((x + 0.5) * width) / w));
      const source = (sy * width + sx) * 4;
      const target = (y * w + x) * 4;
      out[target] = data[source]!;
      out[target + 1] = data[source + 1]!;
      out[target + 2] = data[source + 2]!;
      out[target + 3] = data[source + 3]!;
    }
  }
  return out;
}

/** 3×3 separable box blur into a new RGBA buffer (alpha copied from the source). */
function blur(data: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data.length);
  const at = (x: number, y: number) => (Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))) * 4;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const index = at(x + dx, y + dy);
          const weight = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
          r += data[index]! * weight;
          g += data[index + 1]! * weight;
          b += data[index + 2]! * weight;
        }
      }
      const target = (y * width + x) * 4;
      out[target] = Math.round(r / 16);
      out[target + 1] = Math.round(g / 16);
      out[target + 2] = Math.round(b / 16);
      out[target + 3] = data[target + 3]!;
    }
  }
  return out;
}

/**
 * Unsharp mask: out = original + amount × (original − blur). `amount` is a
 * percentage (0..200); 100 adds the full difference. Applied in place.
 */
export function unsharpMask(data: Uint8ClampedArray, width: number, height: number, amount: number): void {
  const strength = Math.max(0, Math.min(200, amount)) / 100;
  if (strength === 0 || width < 3 || height < 3) return;
  const blurred = blur(data, width, height);
  for (let index = 0; index < data.length; index += 4) {
    for (let channel = 0; channel < 3; channel += 1) {
      const original = data[index + channel]!;
      const diff = original - blurred[index + channel]!;
      const value = original + strength * diff;
      data[index + channel] = value < 0 ? 0 : value > 255 ? 255 : Math.round(value);
    }
  }
}

/** Output file name for an upscaled image, e.g. `photo-2x.png`. */
export function upscaleName(stem: string, scale: number, extension: string): string {
  const label = Number.isInteger(scale) ? `${scale}` : scale.toFixed(2).replace(/\.?0+$/, "");
  return `${stem}-${label}x.${extension}`;
}
