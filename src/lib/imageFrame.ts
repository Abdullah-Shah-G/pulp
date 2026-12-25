/**
 * Pure geometry and colour helpers for the image framing / circle-crop batch:
 * circle / rounded-square / squircle mask paths, framing canvas sizes, border
 * layout and colour parsing. No DOM APIs so every function is unit-tested.
 */

export type FrameShape = "rect" | "rounded" | "circle" | "squircle";
export type FrameFit = "cover" | "contain";
export type FrameBackground = "transparent" | "white" | "black" | "custom";

export interface FrameOptions {
  /** Output size in pixels (square when `aspect` is "square"). */
  size: number;
  shape: FrameShape;
  /** Corner radius for the rounded-square shape, in pixels (clamped to size/2). */
  radius: number;
  /** Fit mode for non-square sources. */
  fit: FrameFit;
  /** Border width in pixels (0 = none). */
  borderWidth: number;
  /** Border colour as #rrggbb. */
  borderColor: string;
  /** Padding between the image and the border, in pixels. */
  padding: number;
  /** Background behind the image (visible through transparent PNGs and rounded corners). */
  background: FrameBackground;
  backgroundCustom: string;
  /** Drop shadow strength 0..100 (drawn behind the mask). */
  shadow: number;
}

export const DEFAULT_FRAME_OPTIONS: FrameOptions = {
  size: 512,
  shape: "circle",
  radius: 64,
  fit: "cover",
  borderWidth: 0,
  borderColor: "#ff5a36",
  padding: 0,
  background: "transparent",
  backgroundCustom: "#f4f1e6",
  shadow: 0,
};

export const FRAME_SIZE_PRESETS = [64, 128, 256, 512, 1024, 2048] as const;

/** Clamp a number to [min, max]; NaN falls back to min. */
export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

/** Final canvas size for the framed image. */
export function frameCanvasSize(options: Pick<FrameOptions, "size">): number {
  return Math.round(clampNumber(options.size, 16, 4096));
}

/** Resolve the background fill colour, or null for transparent. */
export function resolveBackground(options: Pick<FrameOptions, "background" | "backgroundCustom">): string | null {
  if (options.background === "transparent") return null;
  if (options.background === "white") return "#ffffff";
  if (options.background === "black") return "#000000";
  return normaliseHex(options.backgroundCustom) ?? "#f4f1e6";
}

/** Validate and normalise `#rgb` / `#rrggbb` to lowercase `#rrggbb`; null when invalid. */
export function normaliseHex(value: string): string | null {
  const trimmed = value.trim().toLowerCase();
  const short = /^#([0-9a-f]{3})$/.exec(trimmed);
  if (short) return `#${short[1]!.split("").map((c) => c + c).join("")}`;
  const long = /^#([0-9a-f]{6})$/.exec(trimmed);
  return long ? `#${long[1]}` : null;
}

/** Hex to RGB (0..255); black on invalid input. */
export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const normalised = normaliseHex(hex) ?? "#000000";
  return {
    r: parseInt(normalised.slice(1, 3), 16),
    g: parseInt(normalised.slice(3, 5), 16),
    b: parseInt(normalised.slice(5, 7), 16),
  };
}

/** Relative luminance (sRGB, 0..1) — used to pick readable label text. */
export function luminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** Largest square (in source pixels) that fits the cover-fit crop of an image to a square. */
export function coverSquare(size: number): number {
  return Math.max(1, Math.round(clampNumber(size, 16, 4096)));
}

export interface DrawGeometry {
  /** Side of the square output canvas. */
  canvas: number;
  /** Side of the image square (the canvas minus border and padding on both sides). */
  inner: number;
  /** Top-left of the image square inside the canvas. */
  offset: number;
  /** Border thickness in pixels. */
  border: number;
  /** Padding between image and border in pixels. */
  padding: number;
}

/**
 * Work out the pixel geometry for the framed square. Border and padding sit
 * outside the image: inner = canvas − 2 × (border + padding), never below 8 px.
 */
export function frameGeometry(options: Pick<FrameOptions, "size" | "borderWidth" | "padding">): DrawGeometry {
  const canvas = frameCanvasSize(options);
  const border = Math.round(clampNumber(options.borderWidth, 0, 400));
  const padding = Math.round(clampNumber(options.padding, 0, 400));
  const inner = Math.max(8, canvas - 2 * (border + padding));
  const offset = Math.round((canvas - inner) / 2);
  return { canvas, inner, offset, border, padding };
}

/** Circle path inside a `size × size` box at (x, y). */
export function circlePath(context: Pick<CanvasRenderingContext2D, "arc" | "beginPath">, x: number, y: number, size: number): void {
  const radius = size / 2;
  context.beginPath();
  context.arc(x + radius, y + radius, Math.max(0, radius), 0, Math.PI * 2);
}

/** Rounded-rectangle outline with straight edges and quadratic corners; radius clamps to half the size. */
function appendRoundedRect(context: Pick<CanvasRenderingContext2D, "moveTo" | "lineTo" | "quadraticCurveTo" | "closePath">, x: number, y: number, size: number, radius: number): void {
  const r = clampNumber(radius, 0, size / 2);
  context.moveTo(x + r, y);
  context.lineTo(x + size - r, y);
  context.quadraticCurveTo(x + size, y, x + size, y + r);
  context.lineTo(x + size, y + size - r);
  context.quadraticCurveTo(x + size, y + size, x + size - r, y + size);
  context.lineTo(x + r, y + size);
  context.quadraticCurveTo(x, y + size, x, y + size - r);
  context.lineTo(x, y + r);
  context.quadraticCurveTo(x, y, x + r, y);
  context.closePath();
}

/** Rounded-rectangle path; radius clamps to half the size. */
export function roundedRectPath(context: Pick<CanvasRenderingContext2D, "moveTo" | "lineTo" | "quadraticCurveTo" | "closePath" | "beginPath">, x: number, y: number, size: number, radius: number): void {
  context.beginPath();
  appendRoundedRect(context, x, y, size, radius);
}

/**
 * Squircle path — a superellipse (|x|^4 + |y|^4 = 1) sampled as a polygon.
 * The exponent 4 is the classic "squircle" look (smoother than a rounded
 * square but not a circle). Points are returned clockwise from the top.
 */
export function squirclePolygon(x: number, y: number, size: number, steps = 96): Array<{ x: number; y: number }> {
  const count = Math.max(16, Math.round(steps));
  const half = size / 2;
  const centerX = x + half;
  const centerY = y + half;
  const points: Array<{ x: number; y: number }> = [];
  for (let index = 0; index < count; index += 1) {
    const theta = (index / count) * Math.PI * 2;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const px = Math.sign(cos) * Math.pow(Math.abs(cos), 0.5) * half;
    const py = Math.sign(sin) * Math.pow(Math.abs(sin), 0.5) * half;
    points.push({ x: centerX + px, y: centerY + py });
  }
  return points;
}

/** Add the chosen shape to the current path (no beginPath — lets callers build rings). */
function appendShape(context: CanvasRenderingContext2D, shape: FrameShape, x: number, y: number, size: number, radius: number): void {
  if (shape === "circle") {
    const r = size / 2;
    context.moveTo(x + size, y + r);
    context.arc(x + r, y + r, Math.max(0, r), 0, Math.PI * 2);
  } else if (shape === "rounded") {
    appendRoundedRect(context, x, y, size, radius);
  } else if (shape === "squircle") {
    const points = squirclePolygon(x, y, size);
    points.forEach((point, index) => {
      if (index === 0) context.moveTo(point.x, point.y);
      else context.lineTo(point.x, point.y);
    });
    context.closePath();
  } else {
    context.rect(x, y, size, size);
  }
}

/** Begin a new path tracing the chosen shape for clipping or filling. */
export function traceShape(context: CanvasRenderingContext2D, shape: FrameShape, x: number, y: number, size: number, radius: number): void {
  context.beginPath();
  appendShape(context, shape, x, y, size, radius);
  context.closePath();
}

/**
 * Begin a path for the ring between the outer shape and the same shape inset
 * by `thickness`. Fill it with the "evenodd" rule. `radius` is scaled down for
 * the inner shape so rounded corners keep an even thickness.
 */
export function traceRing(context: CanvasRenderingContext2D, shape: FrameShape, size: number, thickness: number, radius: number): void {
  const t = clampNumber(thickness, 0, size / 2);
  const innerSize = Math.max(0, size - 2 * t);
  const innerRadius = Math.max(0, radius - t);
  context.beginPath();
  appendShape(context, shape, 0, 0, size, radius);
  if (innerSize > 0) appendShape(context, shape, t, t, innerSize, innerRadius);
  context.closePath();
}

/**
 * Border thickness available for the ring around the image: the ring lies
 * between `border` (outer edge) and `border + padding` (inner edge).
 * Returns 0 when the chosen ring would be hidden behind the image.
 */
export function ringThickness(geometry: DrawGeometry): number {
  return geometry.border;
}

/** Output filename for a framed image, e.g. `photo-circle-512.png`. */
export function framedName(stem: string, options: Pick<FrameOptions, "shape" | "size">, extension: string): string {
  return `${stem}-${options.shape}-${frameCanvasSize(options)}.${extension}`;
}
