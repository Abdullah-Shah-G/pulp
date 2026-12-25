/**
 * Pure pixel maths for the Image studio batch: grayscale presets and the
 * signature/photo clean-up helpers (white-balance background removal and
 * bounding-box trimming) that run on RGBA data from a 2D canvas. No DOM APIs
 * so every function is unit-tested in Node.
 */

export type GrayPreset = "grayscale" | "sepia" | "invert" | "threshold" | "cool" | "warm";

export interface GraySettings {
  preset: GrayPreset;
  /** 0..100 — darker/lighter brightness offset (threshold preset uses this as the cut-off too). */
  brightness: number;
  /** -100..100 contrast around mid-grey. */
  contrast: number;
  /** For threshold: pixels below this luma (0..255) become black, above become white. */
  threshold: number;
  /** 0..100 — adds a soft vignette toward the edges. */
  vignette: number;
}

export const DEFAULT_GRAY_SETTINGS: GraySettings = {
  preset: "grayscale",
  brightness: 0,
  contrast: 0,
  threshold: 128,
  vignette: 0,
};

/** Rec. 709 luma from 8-bit RGB. */
export function luma(red: number, green: number, blue: number): number {
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function clampByte(value: number): number {
  return value < 0 ? 0 : value > 255 ? 255 : Math.round(value);
}

/**
 * Apply a grayscale-family preset to RGBA pixels in place.
 * `edgeFactor` lets the caller pass a per-pixel vignette multiplier (0 at the
 * centre .. 1 at the corners); the plain overload derives it from x/y.
 */
export function applyGray(data: Uint8ClampedArray, width: number, height: number, settings: GraySettings): void {
  if (data.length === 0 || width <= 0 || height <= 0) return;
  const brightness = settings.brightness * 2.55;
  const contrastValue = settings.contrast * 2.55;
  const contrastFactor = (259 * (contrastValue + 255)) / (255 * (259 - contrastValue));
  const vignette = Math.max(0, Math.min(100, settings.vignette)) / 100;
  const cx = (width - 1) / 2;
  const cy = (height - 1) / 2;
  const maxDistance = Math.sqrt(cx * cx + cy * cy) || 1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      let red = data[index]!;
      let green = data[index + 1]!;
      let blue = data[index + 2]!;
      const pixelLuma = luma(red, green, blue);
      switch (settings.preset) {
        case "grayscale":
          red = pixelLuma;
          green = pixelLuma;
          blue = pixelLuma;
          break;
        case "sepia": {
          red = pixelLuma * 1.07 + 24;
          green = pixelLuma * 0.94 + 8;
          blue = pixelLuma * 0.74;
          break;
        }
        case "invert":
          red = 255 - red;
          green = 255 - green;
          blue = 255 - blue;
          break;
        case "threshold": {
          const value = pixelLuma >= settings.threshold ? 255 : 0;
          red = value;
          green = value;
          blue = value;
          break;
        }
        case "cool":
          red = pixelLuma * 0.92;
          green = pixelLuma * 0.98 + 4;
          blue = pixelLuma * 1.1 + 10;
          break;
        case "warm":
          red = pixelLuma * 1.1 + 10;
          green = pixelLuma * 0.98 + 4;
          blue = pixelLuma * 0.86;
          break;
      }
      if (settings.preset !== "threshold") {
        red = contrastFactor * (red + brightness - 128) + 128;
        green = contrastFactor * (green + brightness - 128) + 128;
        blue = contrastFactor * (blue + brightness - 128) + 128;
      }
      if (vignette > 0) {
        const dx = x - cx;
        const dy = y - cy;
        const distance = Math.sqrt(dx * dx + dy * dy) / maxDistance;
        const shade = 1 - vignette * Math.pow(Math.max(0, distance - 0.35) / 0.65, 1.6);
        red *= shade;
        green *= shade;
        blue *= shade;
      }
      data[index] = clampByte(red);
      data[index + 1] = clampByte(green);
      data[index + 2] = clampByte(blue);
    }
  }
}

/** Bounding box (inclusive) of pixels whose alpha is above `alphaThreshold`; null when the image is empty. */
export function opaqueBounds(data: Uint8ClampedArray, width: number, height: number, alphaThreshold = 8): { left: number; top: number; right: number; bottom: number } | null {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3]! > alphaThreshold) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  return right < 0 ? null : { left, top, right, bottom };
}

/**
 * Turn near-white / low-saturation background pixels transparent (for
 * signature scans) or flatten them to white. Returns the count of pixels
 * changed. `tolerance` is 0..100: how far from white a pixel may be and still
 * count as background.
 */
export function cleanBackground(data: Uint8ClampedArray, options: { tolerance: number; mode: "transparent" | "white" }): number {
  const tolerance = Math.max(0, Math.min(100, options.tolerance)) * 1.2;
  let changed = 0;
  for (let index = 0; index < data.length; index += 4) {
    const red = data[index]!;
    const green = data[index + 1]!;
    const blue = data[index + 2]!;
    const alpha = data[index + 3]!;
    if (alpha === 0) continue;
    const whiteness = Math.min(red, green, blue);
    const chroma = Math.max(red, green, blue) - whiteness;
    if (whiteness >= 255 - tolerance && chroma <= tolerance * 0.6) {
      if (options.mode === "transparent") {
        data[index + 3] = 0;
      } else {
        data[index] = 255;
        data[index + 1] = 255;
        data[index + 2] = 255;
      }
      changed += 1;
    }
  }
  return changed;
}

/** Crop helper for unit tests: returns a new RGBA buffer of the requested rect. */
export function cropPixels(data: Uint8ClampedArray, width: number, height: number, rect: { x: number; y: number; width: number; height: number }): Uint8ClampedArray {
  const w = Math.max(1, Math.min(width - Math.max(0, rect.x), rect.width));
  const h = Math.max(1, Math.min(height - Math.max(0, rect.y), rect.height));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    const sourceStart = ((rect.y + y) * width + Math.max(0, rect.x)) * 4;
    out.set(data.subarray(sourceStart, sourceStart + w * 4), y * w * 4);
  }
  return out;
}
