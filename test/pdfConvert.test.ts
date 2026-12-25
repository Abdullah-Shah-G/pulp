import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { unzipSync } from "fflate";
import { buildDocxFromBlocks, buildPptxFromImages, buildRasterPdfFromJpegs, buildTextPdf, countPdfPages } from "../src/lib/pdfConvert";
import { itemsToBlocks, itemsToLines, pdfTextToMarkdown, pageToMarkdown, type PositionedText } from "../src/lib/pdfText";

function item(text: string, x: number, y: number, width: number, height = 10): PositionedText {
  return { text, x, y, width, height };
}

const decode = (bytes: Uint8Array) => new TextDecoder("utf-8").decode(bytes);

describe("Markdown from positioned PDF text", () => {
  it("turns large lines into headings, bullets into lists and wraps body lines into paragraphs", () => {
    const items: PositionedText[] = [
      item("Quarterly Field Report", 48, 760, 240, 26),
      item("Highlights", 48, 700, 70, 15),
      item("Trail camera sales rose in the north.", 48, 670, 190, 10),
      item("The south region was flat year on year.", 48, 654, 200, 10),
      item("- Stock checked on Monday", 48, 630, 160, 10),
      item("- Orders shipped Tuesday", 48, 614, 150, 10),
      item("1. Confirm figures", 48, 590, 110, 10),
      item("Next steps", 48, 560, 70, 20),
      item("Prepare the spring budget.", 48, 530, 150, 10),
    ];
    const markdown = pageToMarkdown(items);
    expect(markdown).toContain("# Quarterly Field Report");
    expect(markdown).toContain("## Highlights");
    expect(markdown).toContain("Trail camera sales rose in the north. The south region was flat year on year.");
    expect(markdown).toContain("- Stock checked on Monday");
    expect(markdown).toContain("1. Confirm figures");
    expect(markdown).toContain("## Next steps");
  });

  it("reconstructs markdown tables from lines with wide column gaps", () => {
    const items: PositionedText[] = [
      item("Regional sales", 48, 760, 120, 20),
      item("Item", 48, 720, 30, 10), item("Region", 200, 720, 40, 10), item("Units", 360, 720, 30, 10), item("Revenue", 450, 720, 45, 10),
      item("Trail camera", 48, 702, 70, 10), item("North", 200, 702, 30, 10), item("120", 365, 702, 18, 10), item("4800", 455, 702, 25, 10),
      item("Tripod", 48, 684, 35, 10), item("South", 200, 684, 32, 10), item("95", 368, 684, 14, 10), item("3800", 455, 684, 25, 10),
      item("Closing note.", 48, 640, 75, 10),
    ];
    const markdown = pageToMarkdown(items);
    expect(markdown).toContain("| Item | Region | Units | Revenue |");
    expect(markdown).toContain("| --- | --- | --- | --- |");
    expect(markdown).toContain("| Trail camera | North | 120 | 4800 |");
    expect(markdown).toContain("Closing note.");
  });

  it("joins pages with horizontal rules and handles empty pages", () => {
    // A body-sized line on page 1 anchors the median height at 10; the 26-pt title is then a level-1 heading.
    const page1 = [item("Title", 48, 760, 120, 26), item("Body one.", 48, 720, 60, 10), item("Body two.", 48, 704, 60, 10)];
    const page2 = [item("Second page text.", 48, 760, 100, 10)];
    const doc = pdfTextToMarkdown([page1, [], page2], { pageBreaks: true });
    expect(doc).toContain("# Title");
    expect(doc).toContain("\n---\n");
    expect(doc).toContain("Second page text.");
    expect(pdfTextToMarkdown([[]])).toBe("\n");
    const noBreaks = pdfTextToMarkdown([page1, page2], { pageBreaks: false });
    expect(noBreaks).not.toContain("---");
  });

  it("extracts outline blocks for DOCX with heading levels, list markers and merged paragraphs", () => {
    const items: PositionedText[] = [
      item("Annual report", 48, 760, 150, 24),
      item("First paragraph line ends with", 48, 720, 200, 10),
      item("a wrapped continuation.", 48, 704, 150, 10),
      item("- Bullet one", 48, 680, 80, 10),
      item("2. Numbered item", 48, 662, 90, 10),
    ];
    const blocks = itemsToBlocks(items);
    expect(blocks[0]).toEqual({ kind: "heading", text: "Annual report", level: 1 });
    expect(blocks[1]).toEqual({ kind: "paragraph", text: "First paragraph line ends with a wrapped continuation." });
    expect(blocks[2]).toEqual({ kind: "listItem", text: "Bullet one", ordered: false });
    expect(blocks[3]).toEqual({ kind: "listItem", text: "Numbered item", ordered: true });
    expect(itemsToBlocks([])).toEqual([]);
  });
});

describe("buildDocxFromBlocks", () => {
  const blocks = [
    { kind: "heading" as const, text: "Quarterly report", level: 1 },
    { kind: "heading" as const, text: "Highlights", level: 2 },
    { kind: "paragraph" as const, text: "Sales grew & margins held." },
    { kind: "paragraph" as const, text: 'Quoted "text" <tag>' },
    { kind: "listItem" as const, text: "First bullet", ordered: false },
    { kind: "listItem" as const, text: "Second item", ordered: true },
  ];

  it("writes a valid OOXML zip with every required part", () => {
    const result = buildDocxFromBlocks(blocks, "Quarterly report");
    expect(result.blocks).toBe(6);
    expect(result.headings).toBe(2);
    expect(result.paragraphs).toBe(2);
    expect(result.listItems).toBe(2);
    const entries = unzipSync(result.bytes);
    const names = Object.keys(entries).sort();
    expect(names).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "docProps/app.xml",
      "docProps/core.xml",
      "word/_rels/document.xml.rels",
      "word/document.xml",
      "word/styles.xml",
    ]);
    const documentXml = decode(entries["word/document.xml"]!);
    expect(documentXml).toContain('<w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t xml:space="preserve">Quarterly report</w:t>');
    expect(documentXml).toContain('<w:pStyle w:val="Heading2"/></w:pPr>');
    expect(documentXml).toContain("Sales grew &amp; margins held.");
    expect(documentXml).toContain("Quoted &quot;text&quot; &lt;tag&gt;");
    expect(documentXml).toContain("• First bullet");
    expect(documentXml).toContain("1. Second item");
    expect(decode(entries["word/styles.xml"]!)).toContain('w:styleId="Heading4"');
    expect(decode(entries["docProps/core.xml"]!)).toContain("<dc:title>Quarterly report</dc:title>");
    expect(decode(entries["[Content_Types].xml"]!)).toContain("wordprocessingml.document.main+xml");
  });

  it("accepts an empty block list and strips control characters", () => {
    const empty = buildDocxFromBlocks([]);
    expect(decode(unzipSync(empty.bytes)["word/document.xml"]!)).toContain("Converted document");
    const dirty = buildDocxFromBlocks([{ kind: "paragraph", text: "ok\u0007control\u001fchars" }]);
    expect(decode(unzipSync(dirty.bytes)["word/document.xml"]!)).toContain("okcontrolchars");
  });
});

describe("buildPptxFromImages", () => {
  const fakeJpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 1, 2, 3, 0xff, 0xd9]);

  it("writes a minimal presentation zip with one picture slide per image", () => {
    const result = buildPptxFromImages([{ jpeg: fakeJpeg, widthPx: 800, heightPx: 600 }, { jpeg: fakeJpeg, widthPx: 1600, heightPx: 900 }], { title: "Test deck" });
    expect(result.slides).toBe(2);
    const entries = unzipSync(result.bytes);
    const names = Object.keys(entries).sort();
    expect(names).toContain("ppt/presentation.xml");
    expect(names).toContain("ppt/slides/slide1.xml");
    expect(names).toContain("ppt/slides/slide2.xml");
    expect(names).toContain("ppt/slides/_rels/slide1.xml.rels");
    expect(names).toContain("ppt/media/image1.jpeg");
    expect(names).toContain("ppt/media/image2.jpeg");
    expect(names).toContain("ppt/slideMasters/slideMaster1.xml");
    expect(names).toContain("ppt/slideLayouts/slideLayout1.xml");
    expect(names).toContain("ppt/theme/theme1.xml");
    expect(names).toContain("docProps/core.xml");
    const presentation = decode(entries["ppt/presentation.xml"]!);
    expect(presentation).toContain('cx="12192000" cy="6858000"');
    expect(presentation).toContain('<p:sldId id="256" r:id="rIdS1"/><p:sldId id="257" r:id="rIdS2"/>');
    const slide1 = decode(entries["ppt/slides/slide1.xml"]!);
    // 4:3 image in a 16:9 slide: height fills 6858000, width = 6858000 × 4/3 = 9144000, centred at x = 1524000.
    expect(slide1).toContain('cx="9144000" cy="6858000"');
    expect(slide1).toContain('x="1524000" y="0"');
    expect(slide1).toContain('r:embed="rId2"');
    const slide2 = decode(entries["ppt/slides/slide2.xml"]!);
    // 16:9 image fills the whole 16:9 slide.
    expect(slide2).toContain('x="0" y="0"');
    expect(slide2).toContain('cx="12192000" cy="6858000"');
    expect(decode(entries["docProps/core.xml"]!)).toContain("<dc:title>Test deck</dc:title>");
    expect(entries["ppt/media/image1.jpeg"]).toEqual(fakeJpeg);
    expect(decode(entries["ppt/slides/_rels/slide2.xml.rels"]!)).toContain("../media/image2.jpeg");
    expect(decode(entries["[Content_Types].xml"]!)).toContain("presentationml.slide+xml");
  });

  it("rejects an empty slide list and supports a custom slide size", () => {
    expect(() => buildPptxFromImages([])).toThrow(/no rendered pages/i);
    const result = buildPptxFromImages([{ jpeg: fakeJpeg, widthPx: 100, heightPx: 100 }], { slideWidthEmu: 9144000, slideHeightEmu: 6858000 });
    const slide = decode(unzipSync(result.bytes)["ppt/slides/slide1.xml"]!);
    expect(slide).toContain('cx="6858000" cy="6858000"');
    expect(slide).toContain('x="1143000" y="0"');
  });
});

describe("buildRasterPdfFromJpegs and countPdfPages", () => {
  /** Minimal structurally valid JPEG with SOF0 dimensions for pdf-lib's embedJpg. */
  function jpeg(width: number, height: number): Uint8Array {
    return Uint8Array.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
      0xff, 0xc0, 0x00, 0x11, 0x08, (height >> 8) & 0xff, height & 0xff, (width >> 8) & 0xff, width & 0xff,
      0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
      0xff, 0xd9,
    ]);
  }

  it("wraps JPEG pages into a PDF with the requested point sizes", async () => {
    const bytes = await buildRasterPdfFromJpegs([
      { jpeg: jpeg(800, 1000), widthPt: 595.28, heightPt: 841.89 },
      { jpeg: jpeg(800, 600), widthPt: 841.89, heightPt: 595.28 },
    ]);
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPage(0).getWidth()).toBeCloseTo(595.28, 2);
    expect(doc.getPage(0).getHeight()).toBeCloseTo(841.89, 2);
    expect(doc.getPage(1).getWidth()).toBeCloseTo(841.89, 2);
    expect(doc.getCreator()).toBe("All For One");
    expect(await countPdfPages(bytes)).toBe(2);
    await expect(buildRasterPdfFromJpegs([])).rejects.toThrow(/no pages/i);
  });
});

describe("buildTextPdf", () => {
  it("writes a multi-page plain-text PDF", async () => {
    const text = Array.from({ length: 120 }, (_, index) => `Line ${index + 1}: the quick brown fox jumps over the lazy dog.`).join("\n");
    const result = await buildTextPdf(text, { fontSize: 12 });
    expect(result.pages).toBeGreaterThan(1);
    expect(result.lines).toBeGreaterThanOrEqual(120);
    expect(result.dropped).toBe("");
    const doc = await PDFDocument.load(result.bytes, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(result.pages);
    expect(doc.getPage(0).getWidth()).toBeCloseTo(595.28, 1);
  });

  it("renders a Markdown subset with headings, bullets and horizontal rules", async () => {
    const markdown = "# Report title\n\n## Highlights\n\nSales **grew** this quarter and the trail camera line did especially well across every region.\n\n- First bullet\n- Second bullet\n- Third bullet\n\n1. Numbered\n2. Another\n\n---\n\nClosing paragraph.";
    const result = await buildTextPdf(markdown, { markdown: true, title: "Report" });
    expect(result.pages).toBeGreaterThanOrEqual(1);
    expect(result.lines).toBeGreaterThan(6);
    expect(result.dropped).toBe("");
    const doc = await PDFDocument.load(result.bytes, { updateMetadata: false });
    expect(doc.getTitle()).toBe("Report");
  });

  it("supports custom page sizes and margins", async () => {
    const result = await buildTextPdf("A short line.", { pageWidth: 612, pageHeight: 792, margin: 72, fontSize: 10 });
    const doc = await PDFDocument.load(result.bytes, { updateMetadata: false });
    expect(doc.getPage(0).getWidth()).toBe(612);
    expect(doc.getPage(0).getHeight()).toBe(792);
    expect(result.lines).toBe(1);
  });

  it("reports characters standard fonts cannot draw", async () => {
    const result = await buildTextPdf("Latin text plus 東京 and emoji 😀 stay out.");
    expect(result.dropped.length).toBeGreaterThan(0);
    expect(result.dropped).toContain("東");
    expect(result.lines).toBeGreaterThan(0);
  });

  it("handles an empty document with one blank page", async () => {
    const result = await buildTextPdf("", { markdown: false });
    expect(result.pages).toBe(1);
    expect(result.lines).toBe(0);
  });
});

describe("itemsToLines still works after the outline additions", () => {
  it("keeps the existing line joining behaviour", () => {
    expect(itemsToLines([item("Hello", 10, 700, 25), item("world", 40, 700, 25)])).toEqual(["Hello world"]);
  });
});
