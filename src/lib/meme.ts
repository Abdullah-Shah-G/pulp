/**
 * Helpers for the Meme maker: built-in procedural templates (no stock photos),
 * text layout and anchor maths. Pure and unit-tested; drawing uses a canvas.
 */

export interface MemeTemplate {
  id: string;
  label: string;
  /** Background gradient stops (top to bottom). */
  colors: [string, string];
  /** Accent pattern colour drawn over the gradient. */
  accent: string;
  pattern: "none" | "rays" | "grid" | "dots" | "stripes";
}

export const MEME_TEMPLATES: MemeTemplate[] = [
  { id: "charcoal", label: "Charcoal", colors: ["#0c100f", "#1b2622"], accent: "#26332e", pattern: "grid" },
  { id: "press", label: "Press orange", colors: ["#ffb454", "#ff5a36"], accent: "#ffd2a6", pattern: "rays" },
  { id: "mint", label: "Mint signal", colors: ["#0c100f", "#124c40"], accent: "#6ee7c8", pattern: "dots" },
  { id: "paper", label: "Paper", colors: ["#f4f1e6", "#d8d2be"], accent: "#bab39c", pattern: "stripes" },
  { id: "dusk", label: "Dusk", colors: ["#2b1d45", "#ff5a36"], accent: "#ffb454", pattern: "rays" },
  { id: "split", label: "Studio split", colors: ["#6ee7c8", "#ff5a36"], accent: "#0c100f", pattern: "stripes" },
];

export function getMemeTemplate(id: string): MemeTemplate {
  return MEME_TEMPLATES.find((template) => template.id === id) ?? MEME_TEMPLATES[0]!;
}

export const TEMPLATE_SIZE = 1080;
export const MAX_IMPACT_TEXT = 120;
export const MAX_EXPORT_SIDE = 4096;

export interface MemeAnchor {
  /** Fractions of the card width/height (0..1) where the text block is anchored. */
  x: number;
  y: number;
}

export const DEFAULT_TOP_ANCHOR: MemeAnchor = { x: 0.5, y: 0.17 };
export const DEFAULT_BOTTOM_ANCHOR: MemeAnchor = { x: 0.5, y: 0.83 };

export function clampAnchor(anchor: MemeAnchor): MemeAnchor {
  const clamp = (value: number, min: number, max: number) =>
    Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : 0.5;
  return { x: clamp(anchor.x, 0.08, 0.92), y: clamp(anchor.y, 0.06, 0.94) };
}

export interface MemeTypeLayout {
  fontSize: number;
  lineHeight: number;
  outlineWidth: number;
  maxWidth: number;
}

export function memeTypeLayout(width: number, height: number, scale = 1, outline = 8): MemeTypeLayout {
  const shorter = Math.max(1, Math.min(width, height));
  const safeScale = Number.isFinite(scale) ? Math.min(1.8, Math.max(0.4, scale)) : 1;
  const fontSize = Math.max(16, Math.round(Math.min(shorter * 0.115, 240) * safeScale));
  const safeOutline = Number.isFinite(outline) ? Math.min(40, Math.max(0, outline)) : 8;
  const outlineWidth = Math.max(0, Math.round((safeOutline / 1080) * shorter * 2.2));
  return {
    fontSize,
    lineHeight: Math.round(fontSize * 1.04),
    outlineWidth,
    maxWidth: Math.round(width * 0.9),
  };
}

/** Export size: original dimensions capped so the longest side stays at most 4096 px. */
export function memeExportSize(width: number, height: number): { width: number; height: number } {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const longest = Math.max(w, h);
  if (longest <= MAX_EXPORT_SIDE) return { width: w, height: h };
  const ratio = MAX_EXPORT_SIDE / longest;
  return { width: Math.max(1, Math.round(w * ratio)), height: Math.max(1, Math.round(h * ratio)) };
}

/** Apply the uppercase option and trim line breaks; returns the display text. */
export function displayMemeText(text: string, uppercase: boolean): string {
  const clean = text.replace(/\r\n/g, "\n").trim();
  return uppercase ? clean.toUpperCase() : clean;
}

export type MemeTextBox = "top" | "bottom";

export interface MemeHitBox {
  box: MemeTextBox;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Find which text block (if any) contains a point in canvas pixel coordinates. */
export function hitTestTextBox(boxes: MemeHitBox[], x: number, y: number): MemeTextBox | null {
  for (let index = boxes.length - 1; index >= 0; index -= 1) {
    const box = boxes[index]!;
    if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) return box.box;
  }
  return null;
}
