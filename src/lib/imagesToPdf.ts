import { PDFDocument, type PDFImage } from "pdf-lib";
import { decodeImage } from "./decode";
import { jpegExifOrientation } from "./exif";
import { createCanvas } from "./imageOps";
import { savePdfDocument } from "./pdf";

const PAGE_SIZES = {
  a4: { width: 595.28, height: 841.89 },
  letter: { width: 612, height: 792 },
} as const;

export type ImagePdfPageSize = "fit" | "a4" | "letter";
export type ImagePdfOrientation = "auto" | "portrait" | "landscape";

export interface ImageToPdfOptions {
  pageSize: ImagePdfPageSize;
  orientation: ImagePdfOrientation;
  /** White border in points (1 pt = 1/72 inch). */
  margin: number;
  /** JPEG quality (0.5–1) for images that have to be re-encoded (WebP, EXIF-rotated JPEG…). */
  quality: number;
}

export interface ImageInput {
  name: string;
  blob: Blob;
}

export interface ImageToPdfOutcome {
  bytes: Uint8Array;
  pageCount: number;
  /** How many images were re-encoded through the canvas rather than embedded as-is. */
  reencoded: number;
}

function bytesToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("The browser could not encode this image."));
      },
      mime,
      quality,
    );
  });
}

/** Stop between images when the tool run has been cancelled (leaving the tool). */
function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const error = new Error("Aborted");
  error.name = "AbortError";
  throw error;
}

/** Decode any browser-supported image, flatten it onto white and encode it as JPEG. */
async function rasteriseToJpeg(blob: Blob, quality: number): Promise<Uint8Array> {
  const decoded = await decodeImage(blob);
  try {
    const canvas = createCanvas(decoded.width, decoded.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The browser did not provide a 2D canvas context.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, decoded.width, decoded.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(decoded.source, 0, 0, decoded.width, decoded.height);
    const jpeg = await bytesToBlob(canvas, "image/jpeg", quality);
    return new Uint8Array(await jpeg.arrayBuffer());
  } finally {
    decoded.release();
  }
}

/**
 * Lay out images as pages of a new PDF. Files are processed one at a time so a
 * batch of large photos doesn't need all their pixels in memory at once.
 */
export async function imagesToPdf(
  inputs: ImageInput[],
  options: ImageToPdfOptions,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<ImageToPdfOutcome> {
  if (inputs.length === 0) throw new Error("Add at least one image.");
  const doc = await PDFDocument.create();
  const margin = Math.max(0, Math.min(200, options.margin));
  const quality = Math.min(1, Math.max(0.4, options.quality));
  let reencoded = 0;

  for (const [index, input] of inputs.entries()) {
    throwIfAborted(signal);
    const blob = input.blob;
    const type = (blob.type || "").toLowerCase();
    const raw = new Uint8Array(await blob.arrayBuffer());
    throwIfAborted(signal);

    // Work out what we can embed: JPEG and PNG go in untouched when possible.
    let embedded: PDFImage | null = null;
    let needsReencode = false;

    if (type === "image/jpeg" || type === "image/jpg" || /\.jpe?g$/i.test(input.name)) {
      const exifRotation = jpegExifOrientation(raw);
      if (exifRotation === 1) {
        try {
          embedded = await doc.embedJpg(raw);
        } catch {
          needsReencode = true;
        }
      } else {
        needsReencode = true;
      }
    } else if (type === "image/png" || /\.png$/i.test(input.name)) {
      try {
        embedded = await doc.embedPng(raw);
      } catch {
        needsReencode = true;
      }
    } else {
      needsReencode = true;
    }

    if (needsReencode) {
      try {
        const jpegBytes = await rasteriseToJpeg(blob, quality);
        embedded = await doc.embedJpg(jpegBytes);
      } catch {
        throw new Error(`“${input.name}” couldn't be decoded. It may be damaged or in a format this browser can't read.`);
      }
      reencoded += 1;
    }
    if (!embedded) throw new Error(`“${input.name}” couldn't be added to the PDF.`);
    throwIfAborted(signal);

    const imageWidth = embedded.width;
    const imageHeight = embedded.height;
    const aspect = imageWidth / imageHeight;

    // ---- Page geometry ------------------------------------------------
    let pageWidth: number;
    let pageHeight: number;
    if (options.pageSize === "fit") {
      // 96 CSS pixels per inch → 0.75 pt per pixel, with no extra margin.
      pageWidth = imageWidth * 0.75 + margin * 2;
      pageHeight = imageHeight * 0.75 + margin * 2;
    } else {
      const preset = PAGE_SIZES[options.pageSize];
      let landscape: boolean;
      if (options.orientation === "landscape") landscape = true;
      else if (options.orientation === "portrait") landscape = false;
      else landscape = aspect > 1;
      pageWidth = landscape ? Math.max(preset.width, preset.height) : Math.min(preset.width, preset.height);
      pageHeight = landscape ? Math.min(preset.width, preset.height) : Math.max(preset.width, preset.height);
      if (pageWidth - margin * 2 < 12 || pageHeight - margin * 2 < 12) {
        throw new Error("That margin is too large for the page — reduce it and try again.");
      }
    }

    const boxWidth = Math.max(1, pageWidth - margin * 2);
    const boxHeight = Math.max(1, pageHeight - margin * 2);
    const scale = Math.min(boxWidth / imageWidth, boxHeight / imageHeight);
    const drawWidth = imageWidth * scale;
    const drawHeight = imageHeight * scale;

    const page = doc.addPage([pageWidth, pageHeight]);
    page.drawImage(embedded, {
      x: (pageWidth - drawWidth) / 2,
      y: (pageHeight - drawHeight) / 2,
      width: drawWidth,
      height: drawHeight,
    });

    onProgress?.(index + 1, inputs.length);
    // Let the browser breathe between large images so the page stays responsive.
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    throwIfAborted(signal);
  }

  return { bytes: await savePdfDocument(doc), pageCount: inputs.length, reencoded };
}
