import { PDFDocument, degrees } from "pdf-lib";
import {
  STANDARD_FONTS,
  drawVisualText,
  hexToRgb,
  loadPdfDocument,
  normaliseRotation,
  sanitizeForStandardFont,
  savePdfDocument,
  visualPage,
  type PdfFontKey,
} from "./pdf";

export interface MergeOutcome {
  bytes: Uint8Array;
  pageCount: number;
}

/** Join PDFs in the given order, keeping each file's pages (and rotation) intact. */
export async function mergePdfs(inputs: Uint8Array[]): Promise<MergeOutcome> {
  if (inputs.length === 0) throw new Error("Add at least one PDF to merge.");
  const output = await PDFDocument.create();
  let pageCount = 0;
  for (const [index, bytes] of inputs.entries()) {
    let source: PDFDocument;
    try {
      source = await loadPdfDocument(bytes);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Couldn't read this PDF.";
      throw new Error(`File ${index + 1}: ${reason}`, { cause: error });
    }
    const pages = await output.copyPages(source, source.getPageIndices());
    for (const page of pages) output.addPage(page);
    pageCount += pages.length;
  }
  if (pageCount === 0) throw new Error("Those PDFs don't contain any pages.");
  return { bytes: await savePdfDocument(output), pageCount };
}

/** Build a new PDF from the given 1-based source pages, in the order listed. */
export async function extractPages(bytes: Uint8Array, pages: number[]): Promise<Uint8Array> {
  if (pages.length === 0) throw new Error("Select at least one page to extract.");
  const source = await loadPdfDocument(bytes);
  const output = await PDFDocument.create();
  const copied = await output.copyPages(
    source,
    pages.map((page) => page - 1),
  );
  for (const page of copied) output.addPage(page);
  return savePdfDocument(output);
}

/** Split one PDF into one output PDF per group of 1-based page numbers. */
export async function splitPdf(bytes: Uint8Array, groups: number[][]): Promise<Uint8Array[]> {
  if (groups.length === 0) throw new Error("Add at least one page range to split by.");
  const source = await loadPdfDocument(bytes);
  const outputs: Uint8Array[] = [];
  for (const group of groups) {
    if (group.length === 0) throw new Error("Every range must select at least one page.");
    const part = await PDFDocument.create();
    const copied = await part.copyPages(
      source,
      group.map((page) => page - 1),
    );
    for (const page of copied) part.addPage(page);
    outputs.push(await savePdfDocument(part));
  }
  return outputs;
}

export interface PagePlanEntry {
  /** Zero-based index of the source page. */
  index: number;
  /** Clockwise quarter-turns to add on top of the page's existing rotation. */
  turn: number;
}

/** Reorder, rotate and/or drop pages by copying them according to `plan`. */
export async function applyPagePlan(bytes: Uint8Array, plan: PagePlanEntry[]): Promise<Uint8Array> {
  if (plan.length === 0) throw new Error("Keep at least one page in the document.");
  const source = await loadPdfDocument(bytes);
  const output = await PDFDocument.create();
  const copied = await output.copyPages(
    source,
    plan.map((entry) => entry.index),
  );
  copied.forEach((page, position) => {
    const entry = plan[position]!;
    const base = normaliseRotation(page.getRotation().angle);
    const next = normaliseRotation(base + entry.turn * 90);
    page.setRotation(degrees(next));
    output.addPage(page);
  });
  return savePdfDocument(output);
}

export interface WatermarkOptions {
  text: string;
  font: PdfFontKey;
  fontSize: number;
  /** Counter-clockwise angle in degrees (-90..90). */
  angle: number;
  opacity: number;
  /** 6-digit hex colour, e.g. "#ff5a36". */
  color: string;
  layout: "single" | "tiled";
  /** 1-based page numbers to stamp. */
  pages: number[];
}

export interface WatermarkOutcome {
  bytes: Uint8Array;
  pages: number;
  dropped: string;
}

/** Stamp text onto the chosen pages, centred in display orientation. */
export async function watermarkPdf(bytes: Uint8Array, options: WatermarkOptions): Promise<WatermarkOutcome> {
  const doc = await loadPdfDocument(bytes);
  const font = await doc.embedFont(STANDARD_FONTS[options.font]);
  const clean = sanitizeForStandardFont(font, options.text);
  if (clean.text.length === 0) {
    throw new Error(
      clean.dropped.length > 0
        ? "The standard PDF fonts can only draw Latin letters, digits and punctuation — try different text."
        : "Enter the watermark text first.",
    );
  }
  const size = Math.max(4, options.fontSize);
  const color = hexToRgb(options.color);
  const opacity = Math.min(1, Math.max(0.02, options.opacity));
  const angle = options.angle;
  const textWidth = font.widthOfTextAtSize(clean.text, size);

  for (const pageNumber of options.pages) {
    const page = doc.getPage(pageNumber - 1);
    const view = visualPage(page);
    if (options.layout === "single") {
      drawVisualText(page, font, clean.text, {
        anchor: "center",
        u: view.width / 2,
        v: view.height / 2,
        angle,
        size,
        color,
        opacity,
      });
      continue;
    }

    // Tiled: cover the page with a grid of copies, allowing a little bleed so
    // edge tiles still reach the corners once rotated.
    const stepX = Math.max(textWidth * 1.45, size * 2.2);
    const stepY = Math.max(size * 5, 24);
    const marginX = textWidth + stepX;
    const marginY = size * 2 + stepY;
    for (let v = -marginY; v <= view.height + marginY; v += stepY) {
      for (let u = -marginX; u <= view.width + marginX; u += stepX) {
        drawVisualText(page, font, clean.text, {
          anchor: "center",
          u,
          v,
          angle,
          size,
          color,
          opacity,
        });
      }
    }
  }

  return { bytes: await savePdfDocument(doc), pages: options.pages.length, dropped: clean.dropped };
}

export type PageNumberPosition =
  | "top-left"
  | "top-center"
  | "top-right"
  | "bottom-left"
  | "bottom-center"
  | "bottom-right";

export interface PageNumberOptions {
  /** Template with "{n}" (current number) and "{total}" (pages in the file). */
  template: string;
  position: PageNumberPosition;
  /** Distance from the page edge, in points (1 pt = 1/72 inch). */
  margin: number;
  fontSize: number;
  font: PdfFontKey;
  color: string;
  /** Number printed on the first numbered page. */
  startAt: number;
  skipFirst: boolean;
}

export interface PageNumberOutcome {
  bytes: Uint8Array;
  count: number;
  dropped: string;
}

/** Insert "{n} / {total}"-style page numbers into the margin of every page. */
export async function addPageNumbers(bytes: Uint8Array, options: PageNumberOptions): Promise<PageNumberOutcome> {
  const doc = await loadPdfDocument(bytes);
  const total = doc.getPageCount();
  const font = await doc.embedFont(STANDARD_FONTS[options.font]);
  const size = Math.max(4, Math.min(96, options.fontSize));
  const margin = Math.max(0, Math.min(200, options.margin));
  const color = hexToRgb(options.color);
  const template = options.template.trim() || "{n}";
  if (!/\{n\}/.test(template)) {
    throw new Error("The format needs {n} somewhere — for example “Page {n} of {total}”.");
  }

  const [vertical, horizontal] = options.position.split("-") as ["top" | "bottom", "left" | "center" | "right"];
  const anchor = horizontal === "center" ? "center" : horizontal;
  const firstNumbered = options.skipFirst ? 1 : 0;
  let count = 0;
  let dropped = "";

  for (let pageIndex = firstNumbered; pageIndex < total; pageIndex += 1) {
    const page = doc.getPage(pageIndex);
    const view = visualPage(page);
    const label = template
      .replaceAll("{n}", String(options.startAt + pageIndex - firstNumbered))
      .replaceAll("{total}", String(total));
    const clean = sanitizeForStandardFont(font, label);
    if (dropped.length === 0) dropped = clean.dropped;
    if (clean.text.length === 0) continue;

    const u = horizontal === "left" ? margin : horizontal === "right" ? view.width - margin : view.width / 2;
    // Baselines sit roughly 80% of the font size above the bottom of the glyphs.
    const v = vertical === "top" ? view.height - margin - size * 0.8 : margin + size * 0.2;

    drawVisualText(page, font, clean.text, { anchor, u, v, size, color });
    count += 1;
  }

  return { bytes: await savePdfDocument(doc), count, dropped };
}
