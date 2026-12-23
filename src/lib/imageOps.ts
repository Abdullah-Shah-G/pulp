export type ExportMime = "image/jpeg" | "image/png" | "image/webp";
export type Rotation = 0 | 90 | 180 | 270;

export interface ExportFormat {
  mime: ExportMime;
  label: string;
  extension: string;
  /** PNG ignores the quality slider. */
  lossless: boolean;
}

export const EXPORT_FORMATS: ExportFormat[] = [
  { mime: "image/jpeg", label: "JPEG", extension: "jpg", lossless: false },
  { mime: "image/png", label: "PNG", extension: "png", lossless: true },
  { mime: "image/webp", label: "WebP", extension: "webp", lossless: false },
];

export function exportFormat(mime: ExportMime): ExportFormat {
  return EXPORT_FORMATS.find((format) => format.mime === mime) as ExportFormat;
}

export const ACCEPT_IMAGE_FILES = "image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif,image/svg+xml";

export function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function getContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser did not provide a 2D canvas context.");
  return context;
}

/** Width/height after a 90° rotation swaps them. */
export function orientedSize(width: number, height: number, rotation: Rotation): { width: number; height: number } {
  return rotation === 90 || rotation === 270 ? { width: height, height: width } : { width, height };
}

/**
 * Draw `source` upright with rotation (clockwise degrees) and mirror flips
 * applied to the final image, scaled into a `targetWidth × targetHeight` canvas.
 */
export function drawOriented(
  source: CanvasImageSource,
  rotation: Rotation,
  flipH: boolean,
  flipV: boolean,
  targetWidth: number,
  targetHeight: number,
): HTMLCanvasElement {
  const canvas = createCanvas(targetWidth, targetHeight);
  const context = getContext(canvas);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.translate(canvas.width / 2, canvas.height / 2);
  context.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  context.rotate((rotation * Math.PI) / 180);
  const drawWidth = rotation === 90 || rotation === 270 ? targetHeight : targetWidth;
  const drawHeight = rotation === 90 || rotation === 270 ? targetWidth : targetHeight;
  context.drawImage(source, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
  return canvas;
}

export interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Copy a normalized crop rectangle out of an oriented canvas, optionally over a matte colour. */
export function cropCanvas(
  oriented: HTMLCanvasElement,
  rect: NormalizedRect,
  matte?: string | null,
): HTMLCanvasElement {
  const width = oriented.width;
  const height = oriented.height;
  const sx = clamp(Math.round(rect.x * width), 0, Math.max(0, width - 1));
  const sy = clamp(Math.round(rect.y * height), 0, Math.max(0, height - 1));
  const sw = clamp(Math.round(rect.w * width), 1, width - sx);
  const sh = clamp(Math.round(rect.h * height), 1, height - sy);
  const output = createCanvas(sw, sh);
  const context = getContext(output);
  if (matte) {
    context.fillStyle = matte;
    context.fillRect(0, 0, sw, sh);
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(oriented, sx, sy, sw, sh, 0, 0, sw, sh);
  return output;
}

/** Fit a rectangle of the given pixel aspect ratio inside the image, centred. */
export function fitAspectRect(aspect: number | null, imageWidth: number, imageHeight: number): NormalizedRect {
  if (aspect === null) return { x: 0, y: 0, w: 1, h: 1 };
  const imageAspect = imageWidth / imageHeight;
  if (imageAspect > aspect) {
    // Image is wider than the crop: full height, narrower width.
    const w = aspect / imageAspect;
    return { x: (1 - w) / 2, y: 0, w, h: 1 };
  }
  const h = imageAspect / aspect;
  return { x: 0, y: (1 - h) / 2, w: 1, h };
}

/** Encode a canvas, failing loudly when the browser silently picks another format. */
export async function encodeCanvas(
  canvas: HTMLCanvasElement,
  mime: ExportMime,
  quality: number,
): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, mime, quality);
  });
  if (!blob) throw new Error("The browser could not encode this image.");
  if (blob.type && blob.type !== mime) {
    const label = exportFormat(mime).label;
    throw new Error(`This browser can't encode ${label}. Pick JPEG or PNG instead.`);
  }
  return blob;
}

/** Scale a canvas down to a preview that fits inside maxWidth × maxHeight. */
export function previewCanvas(source: HTMLCanvasElement, maxWidth: number, maxHeight: number): HTMLCanvasElement {
  const scale = Math.min(1, maxWidth / source.width, maxHeight / source.height);
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  const canvas = createCanvas(width, height);
  const context = getContext(canvas);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, width, height);
  return canvas;
}
