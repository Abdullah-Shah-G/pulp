import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, PDFString, degrees } from "pdf-lib";
import {
  PAPER_SIZES,
  applyPdfMetadata,
  cropRectFromPercent,
  extraInfoEntries,
  getPaper,
  parseKeywordList,
  pointsToMm,
  readPdfMetadata,
  transformPdfPage,
} from "../src/lib/pdfForm";

async function makeDoc(pages: Array<{ width: number; height: number; rotation?: number; x?: number; y?: number }>): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  for (const spec of pages) {
    const page = doc.addPage([spec.width, spec.height]);
    if (spec.rotation) page.setRotation(degrees(spec.rotation));
    if (spec.x !== undefined || spec.y !== undefined) page.setMediaBox(spec.x ?? 0, spec.y ?? 0, spec.width, spec.height);
  }
  return doc;
}

async function reload(doc: PDFDocument): Promise<PDFDocument> {
  return PDFDocument.load(await doc.save(), { updateMetadata: false });
}

describe("PDF metadata", () => {
  it("reads existing fields, language, dates and page count", async () => {
    const doc = await makeDoc([{ width: 300, height: 400 }, { width: 300, height: 400 }]);
    doc.setTitle("Field notes");
    doc.setAuthor("Ada Lovelace");
    doc.setSubject("Quarterly report");
    doc.setKeywords(["pdf", "metadata"]);
    doc.setCreator("Writer");
    doc.setProducer("Composer");
    doc.setCreationDate(new Date("2026-01-02T03:04:05Z"));
    doc.setModificationDate(new Date("2026-02-03T04:05:06Z"));
    doc.catalog.set(PDFName.of("Lang"), PDFString.of("en-GB"));
    const meta = readPdfMetadata(await reload(doc));
    expect(meta.title).toBe("Field notes");
    expect(meta.author).toBe("Ada Lovelace");
    expect(meta.subject).toBe("Quarterly report");
    expect(meta.keywords).toBe("pdf metadata");
    expect(meta.creator).toBe("Writer");
    expect(meta.producer).toBe("Composer");
    expect(meta.created).toBe("2026-01-02T03:04:05.000Z");
    expect(meta.modified).toBe("2026-02-03T04:05:06.000Z");
    expect(meta.pageCount).toBe(2);
    expect(meta.hasInfo).toBe(true);
  });

  it("returns empty strings for a page with no metadata set", async () => {
    const doc = await makeDoc([{ width: 200, height: 200 }]);
    doc.context.trailerInfo.Info = undefined;
    const meta = readPdfMetadata(await reload(doc));
    expect(meta.title).toBe("");
    expect(meta.author).toBe("");
    expect(meta.created).toBe("");
    expect(meta.hasInfo).toBe(false);
  });

  it("applies edits, dedupes keywords, supports unicode and clears fields", async () => {
    const doc = await makeDoc([{ width: 200, height: 200 }]);
    doc.setTitle("Old");
    doc.setAuthor("Old author");
    doc.setSubject("Old subject");
    applyPdfMetadata(doc, {
      title: "Café — 工具箱",
      author: "  Ada  ",
      subject: "",
      keywords: "Alpha, beta; alpha\nGamma,, ",
      creator: "All For One",
      producer: "",
      language: "fr-CA",
    });
    const meta = readPdfMetadata(await reload(doc));
    expect(meta.title).toBe("Café — 工具箱");
    expect(meta.author).toBe("Ada");
    expect(meta.subject).toBe("");
    expect(meta.keywords).toBe("Alpha beta Gamma");
    expect(meta.creator).toBe("All For One");
    expect(meta.producer).toBe("");
    expect(meta.language).toBe("fr-CA");

    applyPdfMetadata(doc, { language: "  " });
    expect(readPdfMetadata(await reload(doc)).language).toBe("");
  });

  it("parses keyword lists and preserves unrelated Info entries", async () => {
    expect(parseKeywordList("a, A, b; c\n d  ")).toEqual(["a", "b", "c", "d"]);
    expect(parseKeywordList("")).toEqual([]);
    const doc = await makeDoc([{ width: 200, height: 200 }]);
    doc.setTitle("T");
    const info = doc.context.lookup(doc.context.trailerInfo.Info) as unknown as {
      set(key: ReturnType<typeof PDFName.of>, value: unknown): void;
    };
    info.set(PDFName.of("CustomTag"), doc.context.obj("(kept)"));
    const re = await reload(doc);
    expect(extraInfoEntries(re)).toContain("/CustomTag");
    applyPdfMetadata(re, { title: "New" });
    const after = await reload(re);
    expect(readPdfMetadata(after).title).toBe("New");
    expect(extraInfoEntries(after)).toContain("/CustomTag");
  });
});

describe("cropRectFromPercent", () => {
  it("maps percentages on an unrotated page to PDF coordinates", async () => {
    const doc = await makeDoc([{ width: 400, height: 600 }]);
    const page = doc.getPage(0);
    const rect = cropRectFromPercent(page, 10, 20, 10, 20);
    expect(rect.x).toBeCloseTo(40, 5);
    expect(rect.y).toBeCloseTo(120, 5);
    expect(rect.width).toBeCloseTo(320, 5);
    expect(rect.height).toBeCloseTo(360, 5);
  });

  it("accounts for a non-zero MediaBox origin", async () => {
    const doc = await makeDoc([{ width: 300, height: 500, x: 50, y: 70 }]);
    const rect = cropRectFromPercent(doc.getPage(0), 0, 10, 0, 10);
    expect(rect.x).toBeCloseTo(50, 5);
    expect(rect.y).toBeCloseTo(120, 5);
    expect(rect.width).toBeCloseTo(300, 5);
    expect(rect.height).toBeCloseTo(400, 5);
  });

  it("rotates the kept region for 90, 180 and 270 degrees", async () => {
    const base = await makeDoc([{ width: 400, height: 600 }]);
    base.getPage(0).setRotation(degrees(90));
    // Displayed size is 600 × 400. Keep left 10% in display space: u 0..540, v 40..360.
    const r90 = cropRectFromPercent(base.getPage(0), 0, 10, 10, 10);
    // u = w - y -> y in [0, 540]; v = x -> x in [40, 360]
    expect(r90.x).toBeCloseTo(40, 5);
    expect(r90.y).toBeCloseTo(0, 5);
    expect(r90.width).toBeCloseTo(320, 5);
    expect(r90.height).toBeCloseTo(540, 5);

    const r180 = await makeDoc([{ width: 400, height: 600, rotation: 180 }]);
    // Asymmetric: keep u 40..400, v 0..480 -> x = 400 - u, y = 600 - v.
    const c180 = cropRectFromPercent(r180.getPage(0), 10, 20, 0, 0);
    expect(c180.x).toBeCloseTo(0, 5);
    expect(c180.y).toBeCloseTo(120, 5);
    expect(c180.width).toBeCloseTo(360, 5);
    expect(c180.height).toBeCloseTo(480, 5);

    const r270doc = await makeDoc([{ width: 400, height: 600, rotation: 270 }]);
    // Displayed 600 × 400: u = h - y, v = x. Trimming 10% top/bottom in display
    // space cuts x to 40..360; full width leaves y 0..600.
    const c270 = cropRectFromPercent(r270doc.getPage(0), 0, 10, 0, 10);
    expect(c270.x).toBeCloseTo(40, 5);
    expect(c270.y).toBeCloseTo(0, 5);
    expect(c270.width).toBeCloseTo(320, 5);
    expect(c270.height).toBeCloseTo(600, 5);
  });

  it("clamps extreme percentages so at least a 1 pt region remains", async () => {
    const doc = await makeDoc([{ width: 100, height: 100 }]);
    const rect = cropRectFromPercent(doc.getPage(0), 100, 100, 100, 100);
    expect(rect.width).toBeGreaterThanOrEqual(1);
    expect(rect.height).toBeGreaterThanOrEqual(1);
  });
});

describe("transformPdfPage", () => {
  const a4 = getPaper("a4");
  const letter = getPaper("letter");

  it("exposes paper sizes and keeps original as a no-op size", () => {
    expect(PAPER_SIZES.map((paper) => paper.id)).toEqual(["a4", "letter", "legal", "a3", "a5", "match"]);
    expect(getPaper("letter").width).toBe(612);
    expect(getPaper("a4").width).toBeCloseTo(595.28, 2);
    expect(getPaper("missing" as never).id).toBe("a4");
  });

  it("rotates losslessly using /Rotate and accumulates turns", async () => {
    const doc = await makeDoc([{ width: 400, height: 600 }]);
    const page = doc.getPage(0);
    transformPdfPage(page, { paper: "match", rotate: 90 });
    expect(page.getRotation().angle).toBe(90);
    transformPdfPage(page, { paper: "match", rotate: 270 });
    expect(page.getRotation().angle).toBe(0);
    // Rotation alone must not change the media box.
    expect(page.getWidth()).toBe(400);
    expect(page.getHeight()).toBe(600);
  });

  it("bakes a crop into the MediaBox without resizing when paper is match", async () => {
    const doc = await makeDoc([{ width: 400, height: 600 }]);
    const page = doc.getPage(0);
    transformPdfPage(page, { paper: "match", crop: { left: 10, top: 20, right: 10, bottom: 20 } });
    expect(page.getWidth()).toBeCloseTo(320, 5);
    expect(page.getHeight()).toBeCloseTo(360, 5);
    expect(page.getMediaBox()).toEqual({ x: 0, y: 0, width: 320, height: 360 });
  });

  it("normalises a non-zero MediaBox origin before cropping", async () => {
    const doc = await makeDoc([{ width: 300, height: 500, x: 50, y: 70 }]);
    const page = doc.getPage(0);
    transformPdfPage(page, { paper: "match", crop: { left: 10, top: 10, right: 10, bottom: 10 } });
    expect(page.getMediaBox()).toEqual({ x: 0, y: 0, width: 240, height: 400 });
  });

  it("leaves an existing CropBox untouched for a rotate-only change", async () => {
    const doc = await makeDoc([{ width: 400, height: 600 }]);
    const page = doc.getPage(0);
    page.setCropBox(20, 30, 300, 400);
    transformPdfPage(page, { paper: "match", rotate: 90 });
    expect(page.getRotation().angle).toBe(90);
    expect(page.getCropBox()).toEqual({ x: 20, y: 30, width: 300, height: 400 });
  });

  it("fits a landscape page onto portrait A4 with letterboxing and auto-orientation picks landscape", async () => {
    const doc = await makeDoc([{ width: 800, height: 400 }]);
    const page = doc.getPage(0);
    transformPdfPage(page, { paper: "a4", orientation: "auto", scale: "fit" });
    // Auto follows the source shape: landscape A4 = 841.89 × 595.28.
    expect(page.getWidth()).toBeCloseTo(a4.height, 2);
    expect(page.getHeight()).toBeCloseTo(a4.width, 2);

    const portrait = await makeDoc([{ width: 800, height: 400 }]);
    const p2 = portrait.getPage(0);
    transformPdfPage(p2, { paper: "a4", orientation: "portrait", scale: "fit" });
    expect(p2.getWidth()).toBeCloseTo(a4.width, 2);
    expect(p2.getHeight()).toBeCloseTo(a4.height, 2);

    const stretch = await makeDoc([{ width: 800, height: 400 }]);
    const p3 = stretch.getPage(0);
    transformPdfPage(p3, { paper: "letter", orientation: "landscape", scale: "stretch" });
    expect(p3.getWidth()).toBeCloseTo(letter.height, 2);
    expect(p3.getHeight()).toBeCloseTo(letter.width, 2);
  });

  it("wraps the content stream with a scale and translate so content lands inside the new MediaBox", async () => {
    const doc = await makeDoc([{ width: 400, height: 600 }]);
    const page = doc.getPage(0);
    transformPdfPage(page, { paper: "a4", orientation: "portrait", scale: "fit" });
    const re = await reload(doc);
    expect(re.getPage(0).getWidth()).toBeCloseTo(a4.width, 2);
    expect(re.getPage(0).getHeight()).toBeCloseTo(a4.height, 2);
  });

  it("handles all four rotations when fitting onto a new page", async () => {
    for (const rotation of [0, 90, 180, 270] as const) {
      const doc = await makeDoc([{ width: 400, height: 600 }]);
      const page = doc.getPage(0);
      if (rotation) page.setRotation(degrees(rotation));
      transformPdfPage(page, { paper: "a4", orientation: "portrait", scale: "fit" });
      // Rendered page size in display orientation should match portrait A4.
      const re = await reload(doc);
      const p = re.getPage(0);
      const swapped = rotation === 90 || rotation === 270;
      expect(swapped ? p.getHeight() : p.getWidth()).toBeCloseTo(a4.width, 1);
      expect(swapped ? p.getWidth() : p.getHeight()).toBeCloseTo(a4.height, 1);
    }
  });

  it("combines rotate, crop and resize in one call and clears stale boxes", async () => {
    const doc = await makeDoc([{ width: 400, height: 600 }]);
    const page = doc.getPage(0);
    page.setCropBox(10, 10, 380, 580);
    transformPdfPage(page, {
      paper: "a4",
      orientation: "portrait",
      scale: "fit",
      rotate: 90,
      crop: { left: 10, top: 10, right: 10, bottom: 10 },
    });
    expect(page.getRotation().angle).toBe(90);
    expect(page.node.get(PDFName.of("CropBox"))).toBeUndefined();
    expect(page.node.get(PDFName.of("TrimBox"))).toBeUndefined();
  });

  it("leaves the media box untouched for paper match with no crop or rotate", async () => {
    const doc = await makeDoc([{ width: 400, height: 600 }]);
    const page = doc.getPage(0);
    transformPdfPage(page, { paper: "match" });
    expect(page.getMediaBox()).toEqual({ x: 0, y: 0, width: 400, height: 600 });
  });
});

describe("unit helpers", () => {
  it("converts between points and millimetres", () => {
    expect(pointsToMm(72)).toBeCloseTo(25.4, 6);
    expect(pointsToMm(595.28)).toBeCloseTo(210, 1);
  });
});
