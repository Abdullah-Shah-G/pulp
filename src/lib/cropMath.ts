import type { NormalizedRect } from "./imageOps";

export type CropHandle = "nw" | "ne" | "sw" | "se";

const MIN_SIZE = 0.04;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Move a crop rectangle without letting it leave the image. */
export function moveCrop(rect: NormalizedRect, dx: number, dy: number): NormalizedRect {
  return {
    ...rect,
    x: clamp(rect.x + dx, 0, 1 - rect.w),
    y: clamp(rect.y + dy, 0, 1 - rect.h),
  };
}

/**
 * Resize a crop rectangle by dragging one corner. Coordinates are normalized
 * (0..1); `cropAspect` is the wanted pixel width/height ratio (or null for a
 * free crop) and `imageAspect` is the oriented image's pixel width/height.
 */
export function resizeCrop(
  rect: NormalizedRect,
  handle: CropHandle,
  dx: number,
  dy: number,
  cropAspect: number | null,
  imageAspect: number,
): NormalizedRect {
  const right = rect.x + rect.w;
  const bottom = rect.y + rect.h;

  if (cropAspect === null) {
    if (handle === "se") {
      return {
        ...rect,
        w: clamp(rect.w + dx, MIN_SIZE, 1 - rect.x),
        h: clamp(rect.h + dy, MIN_SIZE, 1 - rect.y),
      };
    }
    if (handle === "sw") {
      const x = clamp(rect.x + dx, 0, right - MIN_SIZE);
      return {
        x,
        y: rect.y,
        w: right - x,
        h: clamp(rect.h + dy, MIN_SIZE, 1 - rect.y),
      };
    }
    if (handle === "ne") {
      const y = clamp(rect.y + dy, 0, bottom - MIN_SIZE);
      return {
        x: rect.x,
        y,
        w: clamp(rect.w + dx, MIN_SIZE, 1 - rect.x),
        h: bottom - y,
      };
    }
    const x = clamp(rect.x + dx, 0, right - MIN_SIZE);
    const y = clamp(rect.y + dy, 0, bottom - MIN_SIZE);
    return { x, y, w: right - x, h: bottom - y };
  }

  // Locked ratio: height in normalized units = width * k.
  const k = imageAspect / cropAspect;
  const minWidth = Math.min(Math.max(MIN_SIZE, MIN_SIZE / k), 1);
  const minHeight = minWidth * k;

  if (handle === "se") {
    const maxWidth = Math.max(minWidth, Math.min(1 - rect.x, (1 - rect.y) / k));
    const w = clamp(rect.w + dx, minWidth, maxWidth);
    return { x: rect.x, y: rect.y, w, h: w * k };
  }
  if (handle === "sw") {
    const maxWidth = Math.max(minWidth, Math.min(right, (1 - rect.y) / k));
    const w = clamp(rect.w - dx, minWidth, maxWidth);
    return { x: right - w, y: rect.y, w, h: w * k };
  }
  if (handle === "ne") {
    const maxWidth = Math.max(minWidth, Math.min(1 - rect.x, bottom / k));
    const w = clamp(rect.w + dx, minWidth, maxWidth);
    const h = Math.max(minHeight, w * k);
    return { x: rect.x, y: bottom - h, w, h };
  }
  const maxWidth = Math.max(minWidth, Math.min(right, bottom / k));
  const w = clamp(rect.w - dx, minWidth, maxWidth);
  const h = Math.max(minHeight, w * k);
  return { x: right - w, y: bottom - h, w, h };
}

/** Pixel dimensions a normalized crop rect covers on an oriented image. */
export function cropPixels(
  rect: NormalizedRect,
  imageWidth: number,
  imageHeight: number,
): { width: number; height: number } {
  return {
    width: Math.max(1, Math.round(rect.w * imageWidth)),
    height: Math.max(1, Math.round(rect.h * imageHeight)),
  };
}
