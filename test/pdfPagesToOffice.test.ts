import { describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import {
  csvTextToPages,
  imagesToPptx,
  jpegsToPdf,
  pdfToCsvText,
  pdfToDocx,
  pdfToHtmlText,
  pdfToMarkdownText,
  tableRowsFromItems,
  textToPdf,
  type ConvertedTextPage,
} from "../src/lib/pdfPagesToOffice";
import type { PositionedText } from "../src/lib/pdfText";

function item(text: string, x: number, y: number, width: number, height = 10): PositionedText {
  return { text, x, y, width, height };
}

const pageOneItems: PositionedText[] = [
  item("Quarterly report", 48, 760, 150, 26),
  item("Sales grew in the north.", 48, 720, 140, 10),
  item("- Camera stock", 48, 700, 80, 10),
  item("- Tripod stock", 48, 684, 80, 10),
  item("Item", 48, 640, 25, 10), item("Region", 200, 640, 40, 10), item("Units", 360, 640, 30, 10),
  item("Trail camera", 48, 622, 70, 10), item("North", 200, 622, 30, 10), item("120", 365, 622, 18, 10),
  item("Tripod", 48, 604, 35, 10), item("South", 200, 604, 32, 10), item("95", 368, 604, 14, 10),
];

const pageTwoItems: PositionedText[] = [item("Second page <notes> & more.", 48, 760, 160, 10)];

const loader = async (page: number): Promise<PositionedText[]> => {
  if (page === 1) return pageOneItems;
  if (page === 2) return pageTwoItems;
  return [];
};

describe("pdfToDocx", () => {
  it("builds a DOCX from selected pages with headings, lists and paragraphs", async () => {
    const { result, summary } = await pdfToDocx([1, 2], loader, "Quarterly report");
    expect(summary.pages).toBe(2);
    expect(summary.emptyPages).toEqual([]);
    expect(summary.characters).toBeGreaterThan(80);
    expect(result.headings).toBe(1);
    expect(result.listItems).toBe(2);
    expect(result.paragraphs).toBeGreaterThanOrEqual(3);
    const entries = unzipSync(result.bytes);
    const xml = new TextDecoder().decode(entries["word/document.xml"]!);
    expect(xml).toContain("Quarterly report");
    expect(xml).toContain("Sales grew in the north.");
    expect(xml).toContain("• Camera stock");
    expect(xml).toContain("Second page &lt;notes&gt; &amp; more.");
  });

  it("reports blank pages and respects page selection and order", async () => {
    const { summary, result } = await pdfToDocx([2, 3], loader, "Partial");
    expect(summary.pages).toBe(2);
    expect(summary.emptyPages).toEqual([3]);
    // Page 2 has one paragraph line; page 3 is blank and contributes nothing.
    expect(result.blocks).toBe(1);
    expect(result.paragraphs).toBe(1);
  });
});

describe("pdfToMarkdownText and pdfToHtmlText", () => {
  it("renders Markdown with headings, lists, tables and a page break", () => {
    const pages: ConvertedTextPage[] = [{ page: 1, items: pageOneItems }, { page: 2, items: pageTwoItems }];
    const markdown = pdfToMarkdownText(pages);
    expect(markdown).toContain("# Quarterly report");
    expect(markdown).toContain("- Camera stock");
    expect(markdown).toContain("| Item | Region | Units |");
    expect(markdown).toContain("| Trail camera | North | 120 |");
    expect(markdown).toContain("\n---\n");
    expect(markdown).toContain("Second page <notes> & more.");
    expect(pdfToMarkdownText(pages, { pageBreaks: false })).not.toContain("\n---\n");
  });

  it("renders a standalone escaped HTML document with print page breaks", () => {
    const html = pdfToHtmlText([{ page: 1, items: pageOneItems }, { page: 2, items: pageTwoItems }, { page: 3, items: [] }], "Report <1>");
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(html).toContain("<title>Report &lt;1&gt;</title>");
    expect(html).toContain("<h1>Quarterly report</h1>");
    expect(html).toContain("Second page &lt;notes&gt; &amp; more.");
    expect(html).toContain('<p class="list-item">• Camera stock</p>');
    expect(html).toContain("<hr />");
    expect(html).toContain("No selectable text on this page.");
    expect(html).toContain('data-page="3"');
    expect(html).not.toContain("http://");
    expect(html).not.toContain("<script");
  });
});

describe("pdfToCsvText and csv pages", () => {
  it("extracts table rows from a page into CSV with the requested delimiter", () => {
    const out = pdfToCsvText([{ page: 1, items: pageOneItems }]);
    expect(out.error).toBeNull();
    expect(out.tables).toBe(1);
    expect(out.rows).toBeGreaterThanOrEqual(2);
    const lines = out.csv.trim().split(/\r?\n/);
    expect(lines[0]).toContain("Item,Region,Units");
    expect(out.csv).toContain("Trail camera,North,120");
    const semi = pdfToCsvText([{ page: 1, items: pageOneItems }], ";");
    expect(semi.csv).toContain("Item;Region;Units");
    // Quote values containing the delimiter.
    const quoted = pdfToCsvText([{ page: 1, items: [item("Name", 48, 700, 30), item("Note", 200, 700, 30), item("Ada", 48, 682, 20), item("hello, world", 200, 682, 70)] }]);
    expect(quoted.csv).toContain('Ada,"hello, world"');
  });

  it("reports honestly when a page has no table-like rows", () => {
    const out = pdfToCsvText([{ page: 2, items: pageTwoItems }]);
    expect(out.csv).toBe("");
    expect(out.tables).toBe(0);
    expect(out.error).toMatch(/No table-like rows/i);
  });

  it("turns CSV text into positioned pages that convert to Markdown tables", () => {
    const pages = csvTextToPages("Name,Score\nAda,10\nGrace,20\n");
    expect(pages).toHaveLength(1);
    expect(pages[0]!.items.length).toBe(6);
    expect(tableRowsFromItems(pages[0]!.items).length).toBeGreaterThanOrEqual(2);
  });
});

describe("pass-through builders", () => {
  it("builds a text PDF and a PPTX from the shared wrappers", async () => {
    const pdf = await textToPdf("# Title\n\nSome body text.", { markdown: true });
    expect(pdf.lines).toBeGreaterThanOrEqual(2);
    const jpeg = Uint8Array.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
      0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x64, 0x00, 0x64, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9,
    ]);
    const pptx = imagesToPptx([{ jpeg, widthPx: 100, heightPx: 100 }], "Deck");
    expect(pptx.slides).toBe(1);
    expect(Object.keys(unzipSync(pptx.bytes))).toContain("ppt/presentation.xml");
    const raster = await jpegsToPdf([{ jpeg, widthPt: 300, heightPt: 300 }]);
    expect(new TextDecoder("latin1").decode(raster.subarray(0, 4))).toBe("%PDF");
  });
});
