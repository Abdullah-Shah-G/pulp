/**
 * High-level PDF → Office/text converters that combine the pdf.js text
 * pipeline with the document builders in `pdfConvert.ts`. Kept dependency-
 * injected (a `loadPages` function returns positioned items per page) so the
 * page-range / ordering / option logic can be unit-tested in Node without a
 * browser worker.
 */

import { itemsToBlocks, itemsToLines, itemsToTable, pdfTextToMarkdown, type OutlineBlock, type PositionedText } from "./pdfText";
import { buildDocxFromBlocks, buildPptxFromImages, buildRasterPdfFromJpegs, buildTextPdf, type DocxResult, type PptxResult, type SlideImage, type TextPdfOptions, type TextPdfResult } from "./pdfConvert";
import { parseDelimited, type Delimiter } from "./sheets";

export type PageTextLoader = (pageNumber: number) => Promise<PositionedText[]>;

export interface ConvertedTextPage {
  page: number;
  items: PositionedText[];
}

export interface ConversionSummary {
  pages: number;
  characters: number;
  emptyPages: number[];
}

function summarise(pages: ConvertedTextPage[]): ConversionSummary {
  const emptyPages = pages.filter((page) => page.items.length === 0).map((page) => page.page);
  const characters = pages.reduce((total, page) => total + itemsToLines(page.items).join("\n").length, 0);
  return { pages: pages.length, characters, emptyPages };
}

/** Read the selected pages (1-based, in the given order) through the loader. */
export async function loadSelectedPages(pages: number[], loadPage: PageTextLoader): Promise<ConvertedTextPage[]> {
  const out: ConvertedTextPage[] = [];
  for (const page of pages) {
    out.push({ page, items: await loadPage(page) });
  }
  return out;
}

/** Build a DOCX from selected PDF pages: headings by glyph size, paragraphs, list items. */
export async function pdfToDocx(pages: number[], loadPage: PageTextLoader, title = "Converted document"): Promise<{ result: DocxResult; summary: ConversionSummary }> {
  const loaded = await loadSelectedPages(pages, loadPage);
  const blocks: OutlineBlock[] = [];
  loaded.forEach((page, index) => {
    blocks.push(...itemsToBlocks(page.items));
    if (index < loaded.length - 1 && page.items.length > 0) blocks.push({ kind: "paragraph", text: "" });
  });
  const result = buildDocxFromBlocks(blocks.filter((block, index, all) => !(block.kind === "paragraph" && block.text === "" && (index === 0 || all[index - 1]?.text === "" || index === all.length - 1))), title);
  return { result, summary: summarise(loaded) };
}

/** Build a Markdown document from selected PDF pages (heading levels, lists, tables, page breaks). */
export function pdfToMarkdownText(pages: ConvertedTextPage[], options: { pageBreaks?: boolean } = {}): string {
  return pdfTextToMarkdown(pages.map((page) => page.items), { pageBreaks: options.pageBreaks ?? true });
}

/** Build HTML from selected PDF pages: headings, paragraphs and lists with escaped text. */
export function pdfToHtmlText(pages: ConvertedTextPage[], title = "Converted document"): string {
  const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const body: string[] = [];
  pages.forEach((page, pageIndex) => {
    const blocks = itemsToBlocks(page.items);
    body.push(`<section class="pdf-page" data-page="${page.page}">`);
    for (const block of blocks) {
      const text = escape(block.text);
      if (block.kind === "heading") {
        const level = Math.min(4, Math.max(1, block.level ?? 1));
        body.push(`  <h${level}>${text}</h${level}>`);
      } else if (block.kind === "listItem") {
        body.push(`  <p class="list-item">${block.ordered ? "1." : "•"} ${text}</p>`);
      } else {
        body.push(`  <p>${text}</p>`);
      }
    }
    if (blocks.length === 0) body.push("  <p><em>No selectable text on this page.</em></p>");
    body.push("</section>");
    if (pageIndex < pages.length - 1) body.push("<hr />");
  });
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escape(title)}</title>
<style>
body { font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Arial, sans-serif; max-width: 46rem; margin: 2rem auto; padding: 0 1.25rem; line-height: 1.6; color: #101413; background: #fdfcf8; }
h1, h2, h3, h4 { line-height: 1.25; margin: 1.4rem 0 0.6rem; }
.pdf-page { margin-bottom: 1rem; }
.list-item { margin-left: 1rem; }
hr { border: 0; border-top: 1px solid #c9cdc7; margin: 2rem 0; }
@media print { body { margin: 0; max-width: none; } hr { break-after: page; border: 0; } }
</style>
</head>
<body>
${body.join("\n")}
</body>
</html>
`;
}

/** Build CSV text from PDF table heuristics; returns the CSV and whether any table-like data was found. */
export function pdfToCsvText(pages: ConvertedTextPage[], delimiter: Delimiter = ","): { csv: string; tables: number; rows: number; error: string | null } {
  const quote = (value: string): string => (/["\n\r]/.test(value) || value.includes(delimiter) ? `"${value.replace(/"/g, '""')}"` : value);
  const blocks: string[] = [];
  let tables = 0;
  let rows = 0;
  for (const page of pages) {
    const grid = tableRowsFromItems(page.items);
    if (grid.length < 2) continue;
    tables += 1;
    rows += grid.length - 1;
    if (blocks.length > 0) blocks.push("");
    blocks.push(grid.map((row) => row.map(quote).join(delimiter)).join("\r\n"));
  }
  if (blocks.length === 0) return { csv: "", tables: 0, rows: 0, error: "No table-like rows were found in the selected pages. PDF → CSV looks for lines with two or more columns." };
  return { csv: `${blocks.join("\r\n")}\r\n`, tables, rows, error: null };
}

/** Parse a CSV/TSV text into positioned items per page so it can reuse the PDF outline path. */
export function csvTextToPages(text: string): ConvertedTextPage[] {
  const rows = parseDelimited(text);
  return [{ page: 1, items: rows.flatMap((row, rowIndex) => row.map((cell, column) => ({ text: cell, x: 40 + column * 140, y: 800 - rowIndex * 18, width: Math.max(20, cell.length * 6), height: 10 }))) }];
}

/** Build a text / Markdown PDF through the shared builder. */
export async function textToPdf(source: string, options: TextPdfOptions): Promise<TextPdfResult> {
  return buildTextPdf(source, options);
}

/** Build a PPTX from rendered page images. */
export function imagesToPptx(images: SlideImage[], title = "Converted presentation"): PptxResult {
  return buildPptxFromImages(images, { title });
}

/** Build a PDF from rendered page JPEGs. */
export async function jpegsToPdf(pages: Array<{ jpeg: Uint8Array; widthPt: number; heightPt: number }>): Promise<Uint8Array> {
  return buildRasterPdfFromJpegs(pages);
}

/* ------------------------------------------------------------------ */
/* Table rows from positioned text (reuses the same column heuristics) */
/* ------------------------------------------------------------------ */

/**
 * Reconstruct a table grid (rows of strings) from a page's positioned text.
 * Single-cell rows (page titles, headings, closing prose notes) are dropped
 * when a multi-column table is present, so the CSV starts at the header row.
 */
export function tableRowsFromItems(items: PositionedText[]): string[][] {
  const table = itemsToTable(items);
  if (table.columnCount < 2) return [];
  const rows = table.rows.filter((row) => row.some((cell) => cell.trim().length > 0));
  const multiCell = rows.filter((row) => row.filter((cell) => cell.trim().length > 0).length >= 2);
  return multiCell.length >= 2 ? multiCell : [];
}
