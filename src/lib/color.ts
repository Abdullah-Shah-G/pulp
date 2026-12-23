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
