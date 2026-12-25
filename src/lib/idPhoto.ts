/**
 * Passport / ID photo sizes, print-sheet layout and focal-crop maths.
 * Pure functions with no browser APIs so they can be unit tested offline.
 * Print sheet pixels are calculated at 300 dpi.
 */

export interface IdPhotoPreset {
  id: string;
  label: string;
  detail: string;
  widthMm: number;
  heightMm: number;
}

/** Common 2026 photo sizes. Always tell people to check their authority's current rules. */
export const ID_PHOTO_PRESETS: IdPhotoPreset[] = [
  { id: "eu-uk", label: "EU / UK / Schengen", detail: "35 × 45 mm", widthMm: 35, heightMm: 45 },
  { id: "us-2x2", label: "US passport & visa · India", detail: "2 × 2 in · 51 × 51 mm", widthMm: 51, heightMm: 51 },
  { id: "china-visa", label: "China visa", detail: "33 × 48 mm", widthMm: 33, heightMm: 48 },
  { id: "canada", label: "Canada passport · Brazil", detail: "50 × 70 mm", widthMm: 50, heightMm: 70 },
];

export const ID_PHOTO_DPI = 300;

export type SheetId = "4x6" | "a4";

export interface SheetSize {
  id: SheetId;
  label: string;
  detail: string;
  widthMm: number;
  heightMm: number;
  widthPx: number;
  heightPx: number;
}

export const ID_SHEETS: SheetSize[] = [
  {
    id: "4x6",
    label: "4 × 6 in photo print",
    detail: "4 × 6 in · 1200 × 1800 px at 300 dpi",
    widthMm: 101.6,
    heightMm: 152.4,
    widthPx: 1200,
    heightPx: 1800,
  },
  {
    id: "a4",
    label: "A4 paper",
    detail: "210 × 297 mm · 2480 × 3508 px at 300 dpi",
    widthMm: 210,
    heightMm: 297,
    widthPx: 2480,
    heightPx: 3508,
  },
];

export function getSheet(id: SheetId): SheetSize {
  return ID_SHEETS.find((sheet) => sheet.id === id) ?? ID_SHEETS[0]!;
}

export function getPreset(id: string): IdPhotoPreset {
  return ID_PHOTO_PRESETS.find((preset) => preset.id === id) ?? ID_PHOTO_PRESETS[0]!;
}

/** Clamp custom millimetre sizes to something sensible for a printed ID photo. */
export function customPreset(widthMm: number, heightMm: number): IdPhotoPreset {
  const clamp = (value: number, min: number, max: number, fallback: number) =>
    Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
  const width = clamp(widthMm, 20, 120, 35);
  const height = clamp(heightMm, 20, 160, 45);
  const label = (Number.isInteger(width) ? String(width) : width.toFixed(1)) + " × " + (Number.isInteger(height) ? String(height) : height.toFixed(1));
  return { id: "custom", label: "Custom size", detail: `${label} mm`, widthMm: width, heightMm: height };
}

/** Pixel dimensions of one printed photo at the given dpi. */
export function photoPixelSize(preset: Pick<IdPhotoPreset, "widthMm" | "heightMm">, dpi = ID_PHOTO_DPI): { width: number; height: number } {
  return {
    width: Math.max(1, Math.round((preset.widthMm / 25.4) * dpi)),
    height: Math.max(1, Math.round((preset.heightMm / 25.4) * dpi)),
  };
}

export interface Placement {
  x: number;
  y: number;
  w: number;
  h: number;
  row: number;
  column: number;
}

export interface SheetLayout {
  columns: number;
  rows: number;
  count: number;
  placements: Placement[];
  marginPx: number;
  gapPx: number;
  totalWidth: number;
  totalHeight: number;
  fits: boolean;
}

export interface SheetLayoutOptions {
  marginMm?: number;
  gapMm?: number;
  dpi?: number;
}

/**
 * Fit as many copies of a photo as possible on a sheet, centred as a block,
 * with a white margin and a small gap between photos (where the cut guides go).
 */
export function layoutSheet(
  sheet: Pick<SheetSize, "widthPx" | "heightPx">,
  photoWidthPx: number,
  photoHeightPx: number,
  options: SheetLayoutOptions = {},
): SheetLayout {
  const dpi = options.dpi ?? ID_PHOTO_DPI;
  const marginPx = Math.round(((options.marginMm ?? 4) / 25.4) * dpi);
  const gapPx = Math.round(((options.gapMm ?? 2) / 25.4) * dpi);
  const w = Math.max(1, Math.round(photoWidthPx));
  const h = Math.max(1, Math.round(photoHeightPx));
  const usableWidth = sheet.widthPx - marginPx * 2;
  const usableHeight = sheet.heightPx - marginPx * 2;
  if (usableWidth < w || usableHeight < h) {
    return {
      columns: 0,
      rows: 0,
      count: 0,
      placements: [],
      marginPx,
      gapPx,
      totalWidth: 0,
      totalHeight: 0,
      fits: false,
    };
  }
  const columns = Math.max(1, Math.floor((usableWidth + gapPx) / (w + gapPx)));
  const rows = Math.max(1, Math.floor((usableHeight + gapPx) / (h + gapPx)));
  const totalWidth = columns * w + (columns - 1) * gapPx;
  const totalHeight = rows * h + (rows - 1) * gapPx;
  const startX = Math.round((sheet.widthPx - totalWidth) / 2);
  const startY = Math.round((sheet.heightPx - totalHeight) / 2);
  const placements: Placement[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      placements.push({
        x: startX + column * (w + gapPx),
        y: startY + row * (h + gapPx),
        w,
        h,
        row,
        column,
      });
    }
  }
  return {
    columns,
    rows,
    count: placements.length,
    placements,
    marginPx,
    gapPx,
    totalWidth,
    totalHeight,
    fits: true,
  };
}

export interface CropSource {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Work out which part of the source image fills a target aspect ratio at a
 * given zoom (1–4) and focal point (0..1 on each axis). The crop is always
 * clamped inside the image bounds so no blank edges are ever drawn.
 */
export function computeCropSource(
  imageWidth: number,
  imageHeight: number,
  targetAspect: number,
  zoom = 1,
  focalX = 0.5,
  focalY = 0.5,
): CropSource {
  const safeWidth = Math.max(1, imageWidth);
  const safeHeight = Math.max(1, imageHeight);
  const aspect = Number.isFinite(targetAspect) && targetAspect > 0 ? targetAspect : 1;
  const safeZoom = clamp(Number.isFinite(zoom) ? zoom : 1, 1, 4);
  const fx = clamp(Number.isFinite(focalX) ? focalX : 0.5, 0, 1);
  const fy = clamp(Number.isFinite(focalY) ? focalY : 0.5, 0, 1);

  const imageAspect = safeWidth / safeHeight;
  let baseWidth: number;
  let baseHeight: number;
  if (imageAspect > aspect) {
    baseHeight = safeHeight;
    baseWidth = safeHeight * aspect;
  } else {
    baseWidth = safeWidth;
    baseHeight = safeWidth / aspect;
  }
  const sw = baseWidth / safeZoom;
  const sh = baseHeight / safeZoom;
  const sx = clamp(fx * safeWidth - sw / 2, 0, Math.max(0, safeWidth - sw));
  const sy = clamp(fy * safeHeight - sh / 2, 0, Math.max(0, safeHeight - sh));
  return { sx, sy, sw, sh };
}
