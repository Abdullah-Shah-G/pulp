import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { clampAfterPage, describeMergeOrder, mergePdfsAndImages, mergeSegments, mergedPageTotal } from "../src/lib/mergePdfImages";

async function makePdf(pageCount: number, labels: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let index = 0; index < pageCount; index += 1) {
    const page = doc.addPage([300 + index, 400]);
    page.drawText(labels[index] ?? `page-${index + 1}`, { x: 20, y: 360, size: 14, font });
  }
  return doc.save({ useObjectStreams: false });
}

const jpeg = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
  0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x64, 0x00, 0x64, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9,
]);

async function imagePdf(widthPt: number, heightPt: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const image = await doc.embedJpg(jpeg);
  const page = doc.addPage([widthPt, heightPt]);
  page.drawImage(image, { x: 0, y: 0, width: widthPt, height: heightPt });
  return doc.save({ useObjectStreams: false });
}

describe("mergeSegments", () => {
  it("puts images after all PDFs for placement 'after'", () => {
    expect(mergeSegments([2, 3], 2, { placement: "after" })).toEqual([
      { kind: "pdf", index: 0 },
      { kind: "pdf", index: 1 },
      { kind: "image", index: 0 },
      { kind: "image", index: 1 },
    ]);
  });

  it("puts images before all PDFs for placement 'before'", () => {
    expect(mergeSegments([2], 1, { placement: "before" })).toEqual([
      { kind: "image", index: 0 },
      { kind: "pdf", index: 0 },
    ]);
  });

  it("splits the first PDF around the insertion page for placement 'after-page'", () => {
    expect(mergeSegments([4, 2], 2, { placement: "after-page", afterPage: 2 })).toEqual([
      { kind: "pdf", index: 0, pages: [0, 1] },
      { kind: "image", index: 0 },
      { kind: "image", index: 1 },
      { kind: "pdf", index: 0, pages: [2, 3] },
      { kind: "pdf", index: 1 },
    ]);
    // Clamps to the first PDF's length and to at least 1.
    expect(mergeSegments([3], 1, { placement: "after-page", afterPage: 99 })).toEqual([
      { kind: "pdf", index: 0, pages: [0, 1, 2] },
      { kind: "image", index: 0 },
    ]);
    expect(mergeSegments([3], 1, { placement: "after-page", afterPage: -4 })).toEqual([
      { kind: "pdf", index: 0, pages: [0] },
      { kind: "image", index: 0 },
      { kind: "pdf", index: 0, pages: [1, 2] },
    ]);
    expect(mergeSegments([3], 1, { placement: "after-page", afterPage: Number.NaN })).toEqual([
      { kind: "pdf", index: 0, pages: [0, 1, 2] },
      { kind: "image", index: 0 },
    ]);
  });

  it("handles images-only and PDF-only inputs", () => {
    expect(mergeSegments([], 2, { placement: "after-page", afterPage: 2 })).toEqual([
      { kind: "pdf", index: 0 },
      { kind: "pdf", index: 1 },
    ].filter(() => false).concat([{ kind: "image", index: 0 }, { kind: "image", index: 1 }]));
    expect(mergeSegments([2, 1], 0, { placement: "before" })).toEqual([
      { kind: "pdf", index: 0 },
      { kind: "pdf", index: 1 },
    ]);
  });
});

describe("clampAfterPage and mergedPageTotal", () => {
  it("clamps after-page values into 1..pageCount", () => {
    expect(clampAfterPage(2.4, 5)).toBe(2);
    expect(clampAfterPage(10, 5)).toBe(5);
    expect(clampAfterPage(0, 5)).toBe(1);
    expect(clampAfterPage(Number.NaN, 4)).toBe(4);
    expect(clampAfterPage(3, 0)).toBe(1);
  });

  it("totals pages across PDFs and images", () => {
    expect(mergedPageTotal([2, 3], 4)).toBe(9);
    expect(mergedPageTotal([], 2)).toBe(2);
    expect(mergedPageTotal([3], 0)).toBe(3);
  });
});

describe("mergePdfsAndImages", () => {
  it("merges a PDF and an image after the PDF, keeping page order and sizes", async () => {
    const pdf = await makePdf(2, ["first", "second"]);
    const img = await imagePdf(400, 300);
    const result = await mergePdfsAndImages({ pdfs: [pdf], imagePdfs: [img], options: { placement: "after" } });
    expect(result.error).toBeNull();
    expect(result.pdfPages).toBe(2);
    expect(result.imagePages).toBe(1);
    expect(result.totalPages).toBe(3);
    expect(result.order).toEqual(["pdf", "pdf", "image"]);
    const doc = await PDFDocument.load(result.bytes, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(3);
    expect(doc.getPage(0).getWidth()).toBe(300);
    expect(doc.getPage(1).getWidth()).toBe(301);
    expect(doc.getPage(2).getWidth()).toBe(400);
    expect(doc.getPage(2).getHeight()).toBe(300);
  });

  it("places images before the PDFs", async () => {
    const pdf = await makePdf(2, ["a", "b"]);
    const img = await imagePdf(300, 300);
    const result = await mergePdfsAndImages({ pdfs: [pdf], imagePdfs: [img], options: { placement: "before" } });
    expect(result.order).toEqual(["image", "pdf", "pdf"]);
    const doc = await PDFDocument.load(result.bytes, { updateMetadata: false });
    expect(doc.getPage(0).getWidth()).toBe(300);
    expect(doc.getPage(0).getHeight()).toBe(300);
    expect(doc.getPage(1).getWidth()).toBe(300);
    expect(doc.getPage(2).getWidth()).toBe(301);
  });

  it("inserts images after a chosen page of the first PDF and keeps later PDFs after", async () => {
    const first = await makePdf(3, ["p1", "p2", "p3"]);
    const second = await makePdf(1, ["q1"]);
    const img1 = await imagePdf(400, 300);
    const img2 = await imagePdf(500, 300);
    const result = await mergePdfsAndImages({ pdfs: [first, second], imagePdfs: [img1, img2], options: { placement: "after-page", afterPage: 1 } });
    expect(result.order).toEqual(["pdf", "image", "image", "pdf", "pdf", "pdf"]);
    expect(result.totalPages).toBe(6);
    const doc = await PDFDocument.load(result.bytes, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(6);
    // page 1 of first PDF is 300 wide, images are 400 and 500, page 2 is 301, page 3 is 302, second PDF is 300 wide.
    expect([0, 1, 2, 3, 4, 5].map((index) => doc.getPage(index).getWidth())).toEqual([300, 400, 500, 301, 302, 300]);
  });

  it("supports images-only and PDF-only merges", async () => {
    const img = await imagePdf(300, 300);
    const imagesOnly = await mergePdfsAndImages({ pdfs: [], imagePdfs: [img, img], options: { placement: "after" } });
    expect(imagesOnly.totalPages).toBe(2);
    expect(imagesOnly.order).toEqual(["image", "image"]);
    const pdf = await makePdf(2, ["x", "y"]);
    const pdfOnly = await mergePdfsAndImages({ pdfs: [pdf], imagePdfs: [], options: { placement: "after-page", afterPage: 1 } });
    expect(pdfOnly.totalPages).toBe(2);
    expect(pdfOnly.imagePages).toBe(0);
    expect(pdfOnly.order).toEqual(["pdf", "pdf"]);
  });

  it("rejects an empty merge", async () => {
    await expect(mergePdfsAndImages({ pdfs: [], imagePdfs: [], options: { placement: "after" } })).rejects.toThrow(/at least one PDF or image/i);
  });
});

describe("describeMergeOrder", () => {
  it("groups consecutive pages of the same kind into a readable sentence", () => {
    expect(describeMergeOrder({ pdfPages: 2, imagePages: 2, totalPages: 4, order: ["pdf", "pdf", "image", "image"] })).toBe("4 pages total: 2 PDF pages, then 2 image pages.");
    expect(describeMergeOrder({ pdfPages: 1, imagePages: 1, totalPages: 2, order: ["image", "pdf"] })).toBe("2 pages total: 1 image page, then 1 PDF page.");
    expect(describeMergeOrder({ pdfPages: 3, imagePages: 2, totalPages: 5, order: ["pdf", "image", "image", "pdf", "pdf"] })).toBe("5 pages total: 1 PDF page, then 2 image pages, then 2 PDF pages.");
    expect(describeMergeOrder({ pdfPages: 0, imagePages: 1, totalPages: 1, order: ["image"] })).toBe("1 page total: 1 image page.");
  });
});
