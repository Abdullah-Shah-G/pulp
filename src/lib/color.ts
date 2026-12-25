/** Colour conversion and WCAG contrast helpers. Pure maths, no DOM. */

export interface Rgb {
  /** 0–255 */
  r: number;
  /** 0–255 */
  g: number;
  /** 0–255 */
  b: number;
}

export interface Hsl {
  /** 0–360 degrees */
  h: number;
  /** 0–100 percent */
  s: number;
  /** 0–100 percent */
  l: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** "#ff5a36" (or "ff5a36") → { r: 255, g: 90, b: 54 }, or null when invalid. */
export function hexToRgb(input: string): Rgb | null {
  const match = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(input.trim());
  if (!match) return null;
  const digits = match[1]!;
  const full = digits.length === 3 ? digits.split("").map((char) => char + char).join("") : digits;
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}

export function rgbToHex(rgb: Rgb): string {
  const part = (value: number) => clamp(Math.round(value), 0, 255).toString(16).padStart(2, "0");
  return `#${part(rgb.r)}${part(rgb.g)}${part(rgb.b)}`;
}

/** Normalise a hex colour to lower-case "#rrggbb"; null when invalid. */
export function normaliseHex(input: string): string | null {
  const rgb = hexToRgb(input);
  return rgb ? rgbToHex(rgb) : null;
}

export function rgbToHsl(rgb: Rgb): Hsl {
  const r = clamp(rgb.r, 0, 255) / 255;
  const g = clamp(rgb.g, 0, 255) / 255;
  const b = clamp(rgb.b, 0, 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const delta = max - min;
  let h = 0;
  let s = 0;
  if (delta !== 0) {
    s = delta / (1 - Math.abs(2 * l - 1));
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: s * 100, l: l * 100 };
}

export function hslToRgb(hsl: Hsl): Rgb {
  const hue = ((hsl.h % 360) + 360) % 360;
  const s = clamp(hsl.s, 0, 100) / 100;
  const l = clamp(hsl.l, 0, 100) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let rp = 0;
  let gp = 0;
  let bp = 0;
  if (hue < 60) {
    rp = c;
    gp = x;
  } else if (hue < 120) {
    rp = x;
    gp = c;
  } else if (hue < 180) {
    gp = c;
    bp = x;
  } else if (hue < 240) {
    gp = x;
    bp = c;
  } else if (hue < 300) {
    rp = x;
    bp = c;
  } else {
    rp = c;
    bp = x;
  }
  return {
    r: clamp(Math.round((rp + m) * 255), 0, 255),
    g: clamp(Math.round((gp + m) * 255), 0, 255),
    b: clamp(Math.round((bp + m) * 255), 0, 255),
  };
}

/**
 * Parse a CSS-style colour: #rgb, #rrggbb, rgb(r g b), rgb(r, g, b) with
 * optional percentages, or hsl(h s% l%). Alpha is ignored. Returns null when
 * the text isn't a colour we recognise.
 */
export function parseColor(input: string): Rgb | null {
  const text = input.trim();
  if (text.length === 0) return null;

  const hex = hexToRgb(text);
  if (hex) return hex;

  const rgbMatch = /^rgba?\((.*)\)$/i.exec(text);
  if (rgbMatch) {
    const parts = rgbMatch[1]!.split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const channels: number[] = [];
    for (const part of parts.slice(0, 3)) {
      if (part.endsWith("%")) {
        const value = Number(part.slice(0, -1));
        if (!Number.isFinite(value)) return null;
        channels.push(Math.round(clamp(value, 0, 100) * 2.55));
      } else {
        const value = Number(part);
        if (!Number.isFinite(value)) return null;
        channels.push(Math.round(clamp(value, 0, 255)));
      }
    }
    return { r: channels[0]!, g: channels[1]!, b: channels[2]! };
  }

  const hslMatch = /^hsla?\((.*)\)$/i.exec(text);
  if (hslMatch) {
    const parts = hslMatch[1]!.split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const hueText = parts[0]!.replace(/deg$/i, "");
    const hue = Number(hueText);
    const satText = parts[1]!;
    const lightText = parts[2]!;
    if (!Number.isFinite(hue) || !satText.endsWith("%") || !lightText.endsWith("%")) return null;
    const saturation = Number(satText.slice(0, -1));
    const lightness = Number(lightText.slice(0, -1));
    if (!Number.isFinite(saturation) || !Number.isFinite(lightness)) return null;
    return hslToRgb({ h: hue, s: saturation, l: lightness });
  }

  return null;
}

export function formatRgb(rgb: Rgb): string {
  return `rgb(${Math.round(rgb.r)}, ${Math.round(rgb.g)}, ${Math.round(rgb.b)})`;
}

export function formatHsl(hsl: Hsl): string {
  // Round first, then wrap: a hue of 359.6° should read as 0°, not 360°.
  const h = Math.round(((hsl.h % 360) + 360) % 360) % 360;
  return `hsl(${h}, ${Math.round(hsl.s)}%, ${Math.round(hsl.l)}%)`;
}

export function relativeLuminance(rgb: Rgb): number {
  const channel = (value: number) => {
    const c = clamp(value, 0, 255) / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

/** WCAG contrast ratio between two opaque colours, from 1 to 21. */
export function contrastRatio(foreground: Rgb, background: Rgb): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

export interface ContrastReport {
  ratio: number;
  normalAA: boolean;
  normalAAA: boolean;
  largeAA: boolean;
  largeAAA: boolean;
}

export function contrastReport(foreground: Rgb, background: Rgb): ContrastReport {
  const ratio = contrastRatio(foreground, background);
  return {
    ratio,
    normalAA: ratio >= 4.5,
    normalAAA: ratio >= 7,
    largeAA: ratio >= 3,
    largeAAA: ratio >= 4.5,
  };
}

/** Pick black or white text for a background, whichever has more contrast. */
export function readableTextColor(background: Rgb): "#000000" | "#ffffff" {
  const black = { r: 0, g: 0, b: 0 };
  const white = { r: 255, g: 255, b: 255 };
  return contrastRatio(black, background) >= contrastRatio(white, background) ? "#000000" : "#ffffff";
}

/* ------------------------------------------------------------------ */
/* OKLCH (perceptual, D65 white) — CSS Color 4 reference matrices.     */
/* ------------------------------------------------------------------ */

export interface Oklch {
  /** Perceptual lightness, 0..1. */
  l: number;
  /** Chroma, 0..~0.4. */
  c: number;
  /** Hue in degrees, 0..360. */
  h: number;
}

function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}

function linearToSrgb(value: number): number {
  const clamped = Math.min(1, Math.max(0, value));
  return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
}

export function rgbToOklch(rgb: Rgb): Oklch {
  const r = srgbToLinear(clamp(rgb.r, 0, 255) / 255);
  const g = srgbToLinear(clamp(rgb.g, 0, 255) / 255);
  const b = srgbToLinear(clamp(rgb.b, 0, 255) / 255);
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const bb = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  const c = Math.sqrt(a * a + bb * bb);
  let h = (Math.atan2(bb, a) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { l: L, c, h: c < 1e-6 ? 0 : h };
}

export function oklchToRgb(oklch: Oklch): Rgb {
  const hue = (oklch.h * Math.PI) / 180;
  const a = oklch.c * Math.cos(hue);
  const bb = oklch.c * Math.sin(hue);
  const l_ = oklch.l + 0.3963377774 * a + 0.2158037573 * bb;
  const m_ = oklch.l - 0.1055613458 * a - 0.0638541728 * bb;
  const s_ = oklch.l - 0.0894841775 * a - 1.291485548 * bb;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const linearR = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const linearG = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const linearB = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  return {
    r: Math.round(linearToSrgb(linearR) * 255),
    g: Math.round(linearToSrgb(linearG) * 255),
    b: Math.round(linearToSrgb(linearB) * 255),
  };
}

export function formatOklch(rgb: Rgb): string {
  const value = rgbToOklch(rgb);
  const lightness = (value.l * 100).toFixed(1);
  const chroma = value.c.toFixed(3);
  const hue = value.c < 0.0005 ? 0 : value.h;
  return `oklch(${lightness}% ${chroma} ${hue.toFixed(1)})`;
}

/* ------------------------------------------------------------------ */
/* Dominant palette extraction (median cut over the opaque pixels).    */
/* ------------------------------------------------------------------ */

export interface PaletteColor {
  hex: string;
  r: number;
  g: number;
  b: number;
  /** Portion of opaque pixels assigned to this palette entry, 0..1. */
  share: number;
  count: number;
}

interface ColorCount {
  rgb: number;
  count: number;
}

interface ColorBox {
  entries: ColorCount[];
  minR: number;
  maxR: number;
  minG: number;
  maxG: number;
  minB: number;
  maxB: number;
  count: number;
}

function colorBox(entries: ColorCount[]): ColorBox {
  let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0, count = 0;
  for (const entry of entries) {
    const r = (entry.rgb >> 16) & 255;
    const g = (entry.rgb >> 8) & 255;
    const b = entry.rgb & 255;
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
    if (g < minG) minG = g;
    if (g > maxG) maxG = g;
    if (b < minB) minB = b;
    if (b > maxB) maxB = b;
    count += entry.count;
  }
  return { entries, minR, maxR, minG, maxG, minB, maxB, count };
}

/**
 * Extract up to `maxColors` dominant colours from RGBA pixel data using median
 * cut, then assign every opaque pixel to its nearest palette colour to report
 * each colour's share of the image. Transparent pixels are skipped.
 */
export function extractPalette(
  pixels: Uint8ClampedArray | Uint8Array | number[],
  maxColors = 6,
  alphaThreshold = 128,
): PaletteColor[] {
  const limit = Math.min(16, Math.max(2, Math.round(Number.isFinite(maxColors) ? maxColors : 6)));
  const threshold = Math.min(255, Math.max(0, Math.round(alphaThreshold)));
  const pixelCount = Math.floor(pixels.length / 4);
  const histogram = new Map<number, number>();
  let total = 0;
  for (let index = 0; index < pixelCount; index += 1) {
    const offset = index * 4;
    if ((pixels[offset + 3] ?? 0) < threshold) continue;
    const rgb = ((pixels[offset] ?? 0) << 16) | ((pixels[offset + 1] ?? 0) << 8) | (pixels[offset + 2] ?? 0);
    histogram.set(rgb, (histogram.get(rgb) ?? 0) + 1);
    total += 1;
  }
  if (total === 0) return [];

  let boxes: ColorBox[] = [colorBox([...histogram.entries()].map(([rgb, count]) => ({ rgb, count })))];
  while (boxes.length < limit) {
    let bestIndex = -1;
    let bestScore = 0;
    let bestShift = 16;
    for (let index = 0; index < boxes.length; index += 1) {
      const box = boxes[index]!;
      if (box.entries.length < 2) continue;
      const ranges: Array<[number, number]> = [
        [16, box.maxR - box.minR],
        [8, box.maxG - box.minG],
        [0, box.maxB - box.minB],
      ];
      ranges.sort((a, b) => b[1] - a[1]);
      const range = ranges[0]![1];
      const score = range * box.count;
      if (range > 0 && score > bestScore) {
        bestScore = score;
        bestIndex = index;
        bestShift = ranges[0]![0];
      }
    }
    if (bestIndex < 0) break;
    const box = boxes[bestIndex]!;
    const sorted = [...box.entries].sort((a, b) => ((a.rgb >> bestShift) & 255) - ((b.rgb >> bestShift) & 255));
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
    boxes = [...boxes.slice(0, bestIndex), colorBox(left), colorBox(right), ...boxes.slice(bestIndex + 1)];
  }

  const representatives = boxes.map((box) => {
    let r = 0, g = 0, b = 0;
    for (const entry of box.entries) {
      r += ((entry.rgb >> 16) & 255) * entry.count;
      g += ((entry.rgb >> 8) & 255) * entry.count;
      b += (entry.rgb & 255) * entry.count;
    }
    return {
      r: Math.round(r / box.count),
      g: Math.round(g / box.count),
      b: Math.round(b / box.count),
    };
  });

  const counts = new Array<number>(representatives.length).fill(0);
  for (const [rgb, count] of histogram) {
    const r = (rgb >> 16) & 255;
    const g = (rgb >> 8) & 255;
    const b = rgb & 255;
    let best = 0;
    let bestDistance = Infinity;
    for (let index = 0; index < representatives.length; index += 1) {
      const candidate = representatives[index]!;
      const dr = r - candidate.r;
      const dg = g - candidate.g;
      const db = b - candidate.b;
      const distance = dr * dr * 3 + dg * dg * 4 + db * db * 2;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }
    counts[best]! += count;
  }

  return representatives
    .map((rep, index) => {
      const count = counts[index] ?? 0;
      return {
        hex: rgbToHex(rep),
        r: rep.r,
        g: rep.g,
        b: rep.b,
        share: total > 0 ? count / total : 0,
        count,
      };
    })
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count);
}

/* ------------------------------------------------------------------ */
/* CSS gradient builder.                                               */
/* ------------------------------------------------------------------ */

export interface GradientOptions {
  from: string;
  to: string;
  /** Optional middle stop, or null/undefined for a two-stop gradient. */
  via?: string | null;
  /** Linear gradient angle in degrees; any number is normalised to 0..360. */
  angle?: number;
  type?: "linear" | "radial";
}

export function normaliseAngle(angle: number): number {
  if (!Number.isFinite(angle)) return 0;
  return ((angle % 360) + 360) % 360;
}

/** Build a CSS linear-gradient() or radial-gradient() string from two or three stops. */
export function buildGradient(options: GradientOptions): string {
  const from = options.from.trim() || "#000000";
  const to = options.to.trim() || "#000000";
  const via = options.via?.trim() || "";
  const stops = [`${from} 0%`, ...(via ? [`${via} 50%`] : []), `${to} 100%`].join(", ");
  if (options.type === "radial") return `radial-gradient(circle at 50% 50%, ${stops})`;
  const angle = normaliseAngle(options.angle ?? 180);
  return `linear-gradient(${Number.isInteger(angle) ? angle : angle.toFixed(1)}deg, ${stops})`;
}
