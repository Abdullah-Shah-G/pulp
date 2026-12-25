/**
 * Layout maths and text helpers for the Social card maker. Pure functions only
 * so they can be unit-tested in Node; drawing happens on a local canvas.
 */

export interface SocialPreset {
  id: string;
  label: string;
  width: number;
  height: number;
  note: string;
}

export const SOCIAL_PRESETS: SocialPreset[] = [
  { id: "og", label: "Link preview / OG", width: 1200, height: 630, note: "Open Graph, Facebook, LinkedIn feeds" },
  { id: "instagram-post", label: "Instagram post", width: 1080, height: 1080, note: "Square feed post" },
  { id: "instagram-story", label: "Instagram story", width: 1080, height: 1920, note: "Vertical story / Reel cover" },
  { id: "x-post", label: "X post", width: 1600, height: 900, note: "16:9 timeline image" },
  { id: "youtube-thumb", label: "YouTube thumbnail", width: 1280, height: 720, note: "16:9 thumbnail" },
  { id: "linkedin-post", label: "LinkedIn post", width: 1200, height: 627, note: "1.91:1 link image" },
];

export function getPreset(id: string): SocialPreset {
  return SOCIAL_PRESETS.find((preset) => preset.id === id) ?? SOCIAL_PRESETS[0]!;
}

export type FitMode = "cover" | "contain";

export interface PlacementInput {
  presetWidth: number;
  presetHeight: number;
  imageWidth: number;
  imageHeight: number;
  fit: FitMode;
  /** Focal point 0..1 where 0 is left/top and 1 is right/bottom (used by cover). */
  focusX?: number;
  focusY?: number;
}

export interface Placement {
  x: number;
  y: number;
  width: number;
  height: number;
}

function clamp01(value: number | undefined, fallback = 0.5): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value as number));
}

/** Fit an image inside the preset: cover fills and crops around the focal point; contain letterboxes. */
export function computePlacement(input: PlacementInput): Placement {
  const presetWidth = Math.max(1, input.presetWidth);
  const presetHeight = Math.max(1, input.presetHeight);
  const imageWidth = Math.max(1, input.imageWidth);
  const imageHeight = Math.max(1, input.imageHeight);
  const scale =
    input.fit === "cover"
      ? Math.max(presetWidth / imageWidth, presetHeight / imageHeight)
      : Math.min(presetWidth / imageWidth, presetHeight / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  const focusX = clamp01(input.focusX);
  const focusY = clamp01(input.focusY);
  return {
    x: (presetWidth - width) * focusX,
    y: (presetHeight - height) * focusY,
    width,
    height,
  };
}

export type TextPosition = "bottom-left" | "bottom-center" | "top-left" | "center";

export interface TextBlockInput {
  presetWidth: number;
  presetHeight: number;
  position: TextPosition;
  /** Scale multiplier for the base title size (0.5..1.6). */
  scale?: number;
  padding?: number;
}

export interface TextBlockLayout {
  x: number;
  align: "left" | "center";
  titleSize: number;
  subtitleSize: number;
  maxWidth: number;
  /** Top of the text block when the title is a single line; drawing measures actual lines. */
  anchor: "top" | "bottom" | "middle";
}

/** Base title size is ~7.5% of the shorter side, clamped to a readable range. */
export function layoutTextBlock(input: TextBlockInput): TextBlockLayout {
  const shorter = Math.min(input.presetWidth, input.presetHeight);
  const scale = Number.isFinite(input.scale) ? Math.min(1.6, Math.max(0.5, input.scale as number)) : 1;
  const padding = Math.round(input.padding ?? Math.round(shorter * 0.06));
  const titleSize = Math.max(14, Math.round(Math.min(Math.max(shorter * 0.075, 28), 132) * scale));
  const subtitleSize = Math.max(14, Math.round(titleSize * 0.42));
  const maxWidth = Math.max(80, input.presetWidth - padding * 2);
  const center = input.position === "bottom-center" || input.position === "center";
  return {
    x: center ? Math.round(input.presetWidth / 2) : padding,
    align: center ? "center" : "left",
    titleSize,
    subtitleSize,
    maxWidth,
    anchor: input.position === "bottom-left" || input.position === "bottom-center" ? "bottom" : "top",
  };
}

/**
 * Break text into lines no wider than maxWidth using the supplied measure
 * function. Explicit newlines are kept; long words are split as a last resort.
 */
export function wrapText(text: string, maxWidth: number, measure: (value: string) => number): string[] {
  const lines: string[] = [];
  const paragraphs = text.replace(/\r\n/g, "\n").split("\n");
  for (const paragraph of paragraphs) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      if (measure(word) <= maxWidth) {
        line = word;
        continue;
      }
      // Split an over-long word character by character.
      let chunk = "";
      for (const char of word) {
        const next = chunk + char;
        if (chunk && measure(next) > maxWidth) {
          lines.push(chunk);
          chunk = char;
        } else {
          chunk = next;
        }
      }
      line = chunk;
    }
    if (line) lines.push(line);
  }
  return lines;
}

export interface ExportCheck {
  ok: boolean;
  /** Human note when the dimensions are unusual for the chosen preset. */
  note: string;
}

/** Sanity-check a preset: dimensions must be positive and even (video encoders prefer even sizes). */
export function checkPreset(preset: SocialPreset): ExportCheck {
  if (!Number.isInteger(preset.width) || !Number.isInteger(preset.height) || preset.width <= 0 || preset.height <= 0) {
    return { ok: false, note: "Preset dimensions must be positive whole numbers." };
  }
  const even = preset.width % 2 === 0 && preset.height % 2 === 0;
  return {
    ok: even,
    note: even ? `${preset.width} × ${preset.height} px` : "Dimensions are odd — video platforms may re-encode them.",
  };
}

export function outputName(stem: string, presetId: string, extension: string): string {
  const cleanStem = stem.trim().replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "social-card";
  const cleanExt = extension.replace(/^\./, "").toLowerCase() || "png";
  return `${cleanStem}-${presetId}.${cleanExt}`;
}
