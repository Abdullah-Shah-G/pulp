/**
 * Placement and sizing maths for the local image watermark tool. Pure geometry:
 * corner/centre anchors, tiled grids and font sizes relative to image width.
 */

export type WatermarkPosition =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right"
  | "center"
  | "tile";

export type WatermarkSize = "small" | "medium" | "large";

export const WATERMARK_POSITIONS: Array<{ id: WatermarkPosition; label: string }> = [
  { id: "top-left", label: "Top left" },
  { id: "top-right", label: "Top right" },
  { id: "bottom-left", label: "Bottom left" },
  { id: "bottom-right", label: "Bottom right" },
  { id: "center", label: "Centre" },
  { id: "tile", label: "Tiled across" },
];

export const WATERMARK_SIZE_PERCENT: Record<WatermarkSize, number> = {
  small: 0.04,
  medium: 0.06,
  large: 0.09,
};

export const WATERMARK_SIZES: Array<{ id: WatermarkSize; label: string }> = [
  { id: "small", label: "Small" },
  { id: "medium", label: "Medium" },
  { id: "large", label: "Large" },
];

export const MAX_WATERMARK_TEXT = 80;

export interface WatermarkPlacement {
  /** Centre point where this copy of the watermark is drawn. */
  x: number;
  y: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Font size in pixels for an image width; never below 10 px or above 400 px. */
export function watermarkFontPx(canvasWidth: number, size: WatermarkSize): number {
  if (!(canvasWidth > 0)) throw new Error("Image width must be positive.");
  return clamp(Math.round(canvasWidth * WATERMARK_SIZE_PERCENT[size]), 10, 400);
}

/** Stroke/shadow offsets scale with the font so small and large images look alike. */
export function watermarkStrokePx(fontPx: number): number {
  return Math.max(1, Math.round(fontPx * 0.03));
}

/**
 * Where to draw the watermark. `markWidth`/`markHeight` are the unrotated text
 * box (padding included), `margin` is the distance from the image edge to the
 * box. Corner and centre placements clamp inside the canvas when the text is
 * wider than the image; tiling covers the canvas with a staggered pattern.
 */
export function watermarkPlacements(
  canvasWidth: number,
  canvasHeight: number,
  markWidth: number,
  markHeight: number,
  position: WatermarkPosition,
  margin: number,
): WatermarkPlacement[] {
  if (!(canvasWidth > 0) || !(canvasHeight > 0)) throw new Error("Image size must be positive.");
  if (!(markWidth > 0) || !(markHeight > 0)) throw new Error("Watermark text has no size.");
  const halfW = markWidth / 2;
  const halfH = markHeight / 2;
  const m = Math.max(0, margin);

  if (position === "tile") {
    // Minimum steps scale with the canvas width so a small preview keeps the
    // same tile rhythm as the full-resolution export.
    const stepX = Math.max(markWidth * 2.1, canvasWidth * 0.09);
    const stepY = Math.max(markHeight * 3.4, canvasWidth * 0.1);
    const columns = Math.ceil(canvasWidth / stepX) + 2;
    const rows = Math.ceil(canvasHeight / stepY) + 2;
    const placements: WatermarkPlacement[] = [];
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        placements.push({
          x: (column - 0.5) * stepX + (row % 2 === 0 ? 0 : stepX / 2),
          y: (row - 0.5) * stepY,
        });
      }
    }
    return placements;
  }

  // When the mark is wider than the canvas, centre it instead of pushing it off one edge.
  const minX = Math.min(halfW, canvasWidth / 2);
  const maxX = Math.max(canvasWidth - halfW, canvasWidth / 2);
  const minY = Math.min(halfH, canvasHeight / 2);
  const maxY = Math.max(canvasHeight - halfH, canvasHeight / 2);

  let x = canvasWidth / 2;
  let y = canvasHeight / 2;
  if (position === "top-left" || position === "bottom-left") x = m + halfW;
  if (position === "top-right" || position === "bottom-right") x = canvasWidth - m - halfW;
  if (position === "top-left" || position === "top-right") y = m + halfH;
  if (position === "bottom-left" || position === "bottom-right") y = canvasHeight - m - halfH;

  return [{ x: clamp(x, minX, maxX), y: clamp(y, minY, maxY) }];
}
