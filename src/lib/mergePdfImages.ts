/**
 * Merge PDFs and images into one document: PDFs are copied losslessly page by
 * page; images become one new page each (A4/Letter/fit with a margin), placed
 * at the chosen position — before the PDF pages (cover), after them
 * (appendix) or interleaved as a specific page range. Pure pdf-lib logic with
 * an injected image-to-PDF builder so the ordering and geometry can be
 * unit-tested without a browser.
 */

import { PDFDocument } from "pdf-lib";
import { loadPdfDocument, savePdfDocument } from "./pdf";

export type ImagePlacement = "after" | "before" | "after-page";

export interface MergeOptions {
  /** Where the images go relative to the PDF pages. */
  placement: ImagePlacement;
  /** For placement "after-page": 1-based PDF page number the images follow. */
  afterPage?: number;
}

/**
 * Work out the page-source order for the merged document.
 * - "after": PDFs first (in order), then images.
 * - "before": images first, then PDFs.
 * - "after-page": PDFs, with the whole image batch inserted after the given
 *   1-based page of the first PDF (clamped to its page count); the remaining
 *   pages of the first PDF follow, then any further PDFs.
 */
export function mergeSegments(pdfPageCounts: number[], imageCount: number, options: MergeOptions): Array<{ kind: "pdf"; index: number; pages?: number[] } | { kind: "image"; index: number }> {
  const segments: Array<{ kind: "pdf"; index: number; pages?: number[] } | { kind: "image"; index: number }> = [];
  const images = (): Array<{ kind: "image"; index: number }> => Array.from({ length: imageCount }, (_, index) => ({ kind: "image" as const, index }));
  if (options.placement === "before") return [...images(), ...pdfPageCounts.map((_, index) => ({ kind: "pdf" as const, index }))];
  if (options.placement === "after") return [...pdfPageCounts.map((_, index) => ({ kind: "pdf" as const, index })), ...images()];
  if (pdfPageCounts.length === 0 || imageCount === 0) {
    return [...pdfPageCounts.map((_, index) => ({ kind: "pdf" as const, index })), ...images()];
  }
  const firstCount = Math.max(1, pdfPageCounts[0] ?? 1);
  const after = clampAfterPage(options.afterPage ?? firstCount, firstCount);
  const head = Array.from({ length: after }, (_, index) => index);
  const tail = Array.from({ length: firstCount - after }, (_, index) => after + index);
  segments.push({ kind: "pdf", index: 0, pages: head });
  segments.push(...images());
  if (tail.length > 0) segments.push({ kind: "pdf", index: 0, pages: tail });
  for (let index = 1; index < pdfPageCounts.length; index += 1) segments.push({ kind: "pdf", index });
  return segments;
}

export interface MergePdfImagesInput {
  pdfs: Uint8Array[];
  /** Image page builders: each returns a single-page (or multi-page) PDF containing exactly the image pages. */
  imagePdfs: Uint8Array[];
  options: MergeOptions;
}

export interface MergePdfImagesResult {
  bytes: Uint8Array;
  pdfPages: number;
  imagePages: number;
  totalPages: number;
  /** Order of page sources, e.g. ["pdf", "image", "image", "pdf"]. */
  order: string[];
  error: string | null;
}

/** Merge PDFs and pre-built image-page PDFs in the planned order (lossless page copies). */
export async function mergePdfsAndImages(input: MergePdfImagesInput): Promise<MergePdfImagesResult> {
  const { pdfs, imagePdfs, options } = input;
  if (pdfs.length === 0 && imagePdfs.length === 0) throw new Error("Add at least one PDF or image to merge.");
  const loaded: PDFDocument[] = [];
  for (const bytes of pdfs) loaded.push(await loadPdfDocument(bytes));
  const pdfPageCounts = loaded.map((doc) => doc.getPageCount());
  // Each image builder may yield one or more pages; count them for planning.
  const imagePageCounts: number[] = [];
  for (const bytes of imagePdfs) {
    const doc = await loadPdfDocument(bytes);
    imagePageCounts.push(doc.getPageCount());
  }
  // Re-express images as a flat list of image pages across the builder PDFs.
  const flatImagePageCount = imagePageCounts.reduce((total, count) => total + count, 0);
  const segments = mergeSegments(pdfPageCounts, flatImagePageCount, options);
  const output = await PDFDocument.create();
  const order: string[] = [];
  let imageCursor = 0;
  for (const segment of segments) {
    if (segment.kind === "pdf") {
      const source = loaded[segment.index]!;
      const indices = segment.pages ?? source.getPageIndices();
      const copied = await output.copyPages(source, indices);
      for (const page of copied) {
        output.addPage(page);
        order.push("pdf");
      }
    } else {
      // Find which image PDF holds this flat page and copy the matching page.
      let remaining = imageCursor;
      let sourceIndex = 0;
      while (sourceIndex < imagePdfs.length && remaining >= imagePageCounts[sourceIndex]!) {
        remaining -= imagePageCounts[sourceIndex]!;
        sourceIndex += 1;
      }
      const source = await loadPdfDocument(imagePdfs[sourceIndex]!);
      const copied = await output.copyPages(source, [remaining]);
      for (const page of copied) {
        output.addPage(page);
        order.push("image");
      }
      imageCursor += 1;
    }
  }
  const bytes = await savePdfDocument(output);
  const totalPages = output.getPageCount();
  return {
    bytes,
    pdfPages: pdfPageCounts.reduce((total, count) => total + count, 0),
    imagePages: flatImagePageCount,
    totalPages,
    order,
    error: null,
  };
}

/** Describe a merge order in plain words for the result panel. */
export function describeMergeOrder(result: Pick<MergePdfImagesResult, "pdfPages" | "imagePages" | "totalPages" | "order">): string {
  const runs: string[] = [];
  for (const kind of result.order) {
    const last = runs[runs.length - 1];
    if (last && last.startsWith(kind)) {
      const [name, count] = last.split("×");
      runs[runs.length - 1] = `${name}×${Number(count) + 1}`;
    } else {
      runs.push(`${kind}×1`);
    }
  }
  const label = (run: string) => {
    const [name, count] = run.split("×");
    return `${count} ${name === "pdf" ? "PDF" : "image"} ${count === "1" ? "page" : "pages"}`;
  };
  return `${result.totalPages} ${result.totalPages === 1 ? "page" : "pages"} total: ${runs.map(label).join(", then ")}.`;
}

/** Clamp a 1-based "after page" input to a sensible range for the first PDF. */
export function clampAfterPage(value: number, firstPdfPageCount: number): number {
  const max = Math.max(1, Math.floor(firstPdfPageCount));
  if (!Number.isFinite(value)) return max;
  return Math.max(1, Math.min(max, Math.round(value)));
}

/** Total pages the merged document will have. */
export function mergedPageTotal(pdfPageCounts: number[], imageCount: number): number {
  return pdfPageCounts.reduce((total, count) => total + count, 0) + imageCount;
}
