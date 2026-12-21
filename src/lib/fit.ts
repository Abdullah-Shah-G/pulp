export interface Dimensions {
  width: number;
  height: number;
}

/**
 * Scale a width/height pair so the longest edge is at most `maxEdge`.
 * Never upscales; returns whole pixels with a floor of 1.
 */
export function fitDimensions(width: number, height: number, maxEdge: number | null): Dimensions {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new RangeError("Image dimensions must be positive numbers.");
  }
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (maxEdge === null || !Number.isFinite(maxEdge) || maxEdge <= 0 || Math.max(w, h) <= maxEdge) {
    return { width: w, height: h };
  }
  const scale = maxEdge / Math.max(w, h);
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}
