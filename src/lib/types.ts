export type OutputFormat = "keep" | "jpeg" | "webp" | "png";
export type SizeMode = "quality" | "target";

export interface CompressSettings {
  format: OutputFormat;
  /** Longest side in pixels, or null to keep original dimensions. */
  maxEdge: number | null;
  mode: SizeMode;
  /** Quality for the "quality" mode, 0..1. Ignored by PNG. */
  quality: number;
  /** Target for the "target" mode, in kilobytes (1024 bytes). */
  targetKb: number;
}

export const DEFAULT_SETTINGS: CompressSettings = {
  format: "keep",
  maxEdge: 1920,
  mode: "quality",
  quality: 0.8,
  targetKb: 300,
};

export const MAX_EDGE_OPTIONS = [null, 2560, 1920, 1280, 800] as const;
export const MAX_FILE_BYTES = 60 * 1024 * 1024;
export const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const ACCEPT_ATTRIBUTE = "image/jpeg,image/png,image/webp";

export function settingsEqual(a: CompressSettings, b: CompressSettings): boolean {
  return (
    a.format === b.format &&
    a.maxEdge === b.maxEdge &&
    a.mode === b.mode &&
    Math.abs(a.quality - b.quality) < 1e-6 &&
    Math.abs(a.targetKb - b.targetKb) < 1e-6
  );
}

export function sanitizeSettings(input: CompressSettings): CompressSettings {
  const quality = Number.isFinite(input.quality) ? Math.min(1, Math.max(0.1, input.quality)) : 0.8;
  const targetKb = Number.isFinite(input.targetKb) ? Math.min(10_000, Math.max(10, input.targetKb)) : 300;
  const maxEdge =
    input.maxEdge === null || (Number.isFinite(input.maxEdge) && input.maxEdge >= 64)
      ? input.maxEdge === null
        ? null
        : Math.round(input.maxEdge)
      : 1920;
  return { ...input, quality, targetKb, maxEdge };
}
