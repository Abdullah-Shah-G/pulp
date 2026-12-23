import { encodeToTarget, type Encoder } from "./compress";
import { decodeImage } from "./decode";
import { fitDimensions } from "./fit";
import { outputMimeFor } from "./naming";
import type { CompressSettings } from "./types";

export interface PressedImage {
  blob: Blob;
  mime: string;
  size: number;
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
  /** Lossy quality that produced the result, or 1 for lossless output. */
  quality: number;
  /** False when target mode could not reach the requested size. */
  withinTarget: boolean;
  attempts: number;
}

const MIME_LABELS: Record<string, string> = {
  "image/jpeg": "JPEG",
  "image/png": "PNG",
  "image/webp": "WebP",
};

type Surface = OffscreenCanvas | HTMLCanvasElement;
type SurfaceContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function createSurface(width: number, height: number): Surface {
  if (typeof OffscreenCanvas !== "undefined") {
    return new OffscreenCanvas(width, height);
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function context2d(surface: Surface): SurfaceContext {
  const context = surface.getContext("2d") as SurfaceContext | null;
  if (!context) throw new Error("The browser did not provide a 2D canvas context.");
  return context;
}

function surfaceToBlob(surface: Surface, mime: string, quality: number): Promise<Blob> {
  if ("convertToBlob" in surface) {
    return surface.convertToBlob({ type: mime, quality });
  }
  return new Promise((resolve, reject) => {
    surface.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("The browser could not encode this image."));
      },
      mime,
      quality,
    );
  });
}

/**
 * Draw a decoded image onto a fresh surface of the requested size. When the
 * image is being shrunk by more than 2x, halve it in steps first so the final
 * draw stays smooth instead of aliased. JPEG output is painted over white
 * because JPEG has no alpha channel.
 */
function paintSurface(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  width: number,
  height: number,
  matte: string | null,
): Surface {
  let currentSource: CanvasImageSource = source;
  let currentWidth = sourceWidth;
  let currentHeight = sourceHeight;

  while (currentWidth > width * 2 && currentHeight > height * 2) {
    const nextWidth = Math.max(width, Math.round(currentWidth / 2));
    const nextHeight = Math.max(height, Math.round(currentHeight / 2));
    const step = createSurface(nextWidth, nextHeight);
    const stepContext = context2d(step);
    stepContext.imageSmoothingEnabled = true;
    stepContext.imageSmoothingQuality = "high";
    stepContext.drawImage(currentSource, 0, 0, currentWidth, currentHeight, 0, 0, nextWidth, nextHeight);
    currentSource = step;
    currentWidth = nextWidth;
    currentHeight = nextHeight;
  }

  const surface = createSurface(width, height);
  const context = context2d(surface);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  if (matte) {
    context.fillStyle = matte;
    context.fillRect(0, 0, width, height);
  }
  context.drawImage(currentSource, 0, 0, currentWidth, currentHeight, 0, 0, width, height);
  return surface;
}

function outputLabel(mime: string): string {
  return MIME_LABELS[mime] ?? mime;
}

function assertEncodedType(blob: Blob, wantedMime: string): void {
  if (blob.type && blob.type !== wantedMime) {
    throw new Error(
      `This browser can't encode ${outputLabel(wantedMime)}. Pick JPEG or PNG instead.`,
    );
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const error = new Error("Aborted");
  error.name = "AbortError";
  throw error;
}

/**
 * Decode one image and re-encode it with the given settings. Runs entirely in
 * the browser; nothing is uploaded. The caller owns the returned Blob. Pass an
 * AbortSignal to stop between encode attempts (for example when leaving a tool).
 */
export async function compressImage(
  input: Blob,
  settings: CompressSettings,
  signal?: AbortSignal,
): Promise<PressedImage> {
  if (!input.type.startsWith("image/")) {
    throw new Error("This file is not an image.");
  }
  throwIfAborted(signal);

  const decoded = await decodeImage(input);
  try {
    throwIfAborted(signal);
    if (decoded.width <= 0 || decoded.height <= 0) {
      throw new Error("The image has no readable pixels.");
    }

    const wantedMime = outputMimeFor(input.type, settings.format);
    const lossless = wantedMime === "image/png";
    const matte = wantedMime === "image/jpeg" ? "#ffffff" : null;
    const target = fitDimensions(decoded.width, decoded.height, settings.maxEdge);

    const surfaces = new Map<string, Surface>();
    const encoder: Encoder<Blob> = async (width, height, quality) => {
      throwIfAborted(signal);
      const key = `${width}x${height}`;
      let surface = surfaces.get(key);
      if (!surface) {
        surface = paintSurface(decoded.source, decoded.width, decoded.height, width, height, matte);
        surfaces.set(key, surface);
      }
      const blob = await surfaceToBlob(surface, wantedMime, quality);
      throwIfAborted(signal);
      return { blob, size: blob.size };
    };

    let blob: Blob;
    let width: number;
    let height: number;
    let quality: number;
    let withinTarget: boolean;
    let attempts: number;

    if (settings.mode === "target") {
      const outcome = await encodeToTarget<Blob>({
        width: target.width,
        height: target.height,
        targetBytes: settings.targetKb * 1024,
        encoder,
        lossless,
      });
      blob = outcome.blob;
      width = outcome.width;
      height = outcome.height;
      quality = outcome.quality;
      withinTarget = outcome.withinTarget;
      attempts = outcome.attempts;
    } else {
      quality = lossless ? 1 : settings.quality;
      const candidate = await encoder(target.width, target.height, quality);
      blob = candidate.blob;
      width = target.width;
      height = target.height;
      withinTarget = true;
      attempts = 1;
    }

    assertEncodedType(blob, wantedMime);

    return {
      blob,
      mime: blob.type || wantedMime,
      size: blob.size,
      width,
      height,
      sourceWidth: decoded.width,
      sourceHeight: decoded.height,
      quality,
      withinTarget,
      attempts,
    };
  } finally {
    decoded.release();
  }
}
