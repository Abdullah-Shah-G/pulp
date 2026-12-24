import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { RunCancelledError, type ToolRun } from "./toolRuntime";

// The worker ships with All For One Tool as a same-origin asset (and is cached by the
// service worker after the first PDF render), so no CDN is involved.
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export type { PDFDocumentProxy, PDFPageProxy };

/** Friendly message for errors thrown while opening a PDF with pdf.js. */
export function pdfJsErrorMessage(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  const raw = error instanceof Error ? error.message : String(error ?? "");
  if (name === "PasswordException" || /password/i.test(raw)) {
    return "This PDF is password-protected. Remove the password first, then try again.";
  }
  if (name === "InvalidPDFException" || /invalid pdf|no pdf header/i.test(raw)) {
    return "That file doesn't look like a valid PDF — it may be damaged or not a PDF at all.";
  }
  if (/out of memory|allocation/i.test(raw)) {
    return "This PDF is too large for the browser's memory. Try a smaller file or fewer pages.";
  }
  return raw.trim().length > 0 ? `Couldn't read this PDF: ${raw}` : "Couldn't read this PDF.";
}

/**
 * Close a pdf.js document and its worker. Safe to call when the worker has
 * already been destroyed (for example by cancellation cleanup).
 */
export async function closePdfDocument(doc: PDFDocumentProxy | null | undefined): Promise<void> {
  if (!doc) return;
  try {
    await doc.loadingTask.destroy();
  } catch {
    // The worker may already be gone; nothing useful to do here.
  }
}

/**
 * Open a PDF for rendering or text extraction. The bytes are copied because
 * pdf.js transfers ownership of the buffer to its worker. Pass the active run
 * so cancelling it destroys the loading task (and any in-flight page work).
 */
export async function openPdfDocument(bytes: Uint8Array, run?: ToolRun): Promise<PDFDocumentProxy> {
  if (bytes.length === 0) throw new Error("That file is empty.");
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    verbosity: 0,
  });
  if (run) {
    if (run.cancelled) {
      void task.destroy().catch(() => {});
      throw new RunCancelledError();
    }
    run.onCancel(() => {
      void task.destroy().catch(() => {});
    });
  }
  try {
    const doc = await task.promise;
    if (run?.cancelled) {
      await closePdfDocument(doc);
      throw new RunCancelledError();
    }
    return doc;
  } catch (error) {
    if (error instanceof RunCancelledError) throw error;
    if (run?.cancelled) throw new RunCancelledError();
    throw new Error(pdfJsErrorMessage(error), { cause: error });
  }
}

export interface RenderOptions {
  /** 1 = 72 DPI (page points). 2 = 144 DPI, and so on. */
  scale: number;
  background?: string;
  /** Refuse to allocate a canvas bigger than this many pixels. */
  maxPixels?: number;
}

/**
 * Render one page onto a fresh canvas at the given scale. When a run is
 * passed, cancelling it cancels the pdf.js render task immediately.
 */
export async function renderPageToCanvas(
  page: PDFPageProxy,
  { scale, background = "#ffffff", maxPixels = 60_000_000 }: RenderOptions,
  run?: ToolRun,
): Promise<HTMLCanvasElement> {
  const viewport = page.getViewport({ scale });
  const width = Math.max(1, Math.floor(viewport.width));
  const height = Math.max(1, Math.floor(viewport.height));
  if (width * height > maxPixels) {
    throw new Error(
      `This page would need a ${width} × ${height} px canvas, which is too large for the browser. Lower the resolution first.`,
    );
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser did not provide a 2D canvas context.");
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  const task = page.render({ canvas, viewport, background });
  let unregister: (() => void) | undefined;
  if (run) {
    if (run.cancelled) {
      try {
        task.cancel();
      } catch {
        // The render may not have started yet.
      }
      throw new RunCancelledError();
    }
    unregister = run.onCancel(() => {
      try {
        task.cancel();
      } catch {
        // Already settled; nothing left to cancel.
      }
    });
  }
  try {
    await task.promise;
    if (run?.cancelled) throw new RunCancelledError();
    return canvas;
  } catch (error) {
    if (error instanceof RunCancelledError) throw error;
    if (run?.cancelled) throw new RunCancelledError();
    throw error;
  } finally {
    unregister?.();
  }
}
