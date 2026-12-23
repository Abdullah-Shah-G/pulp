import { PDFDocument, StandardFonts, degrees } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  addPageNumbers,
  applyPagePlan,
  extractPages,
  mergePdfs,
  splitPdf,
  watermarkPdf,
  type PageNumberOptions,
  type WatermarkOptions,
} from "../src/lib/pdfOps";

interface PageSpec {
  width: number;
  height: number;
  rotation?: number;
  label?: string;
}

async function makePdf(pages: PageSpec[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const spec of pages) {
    const page = doc.addPage([spec.width, spec.height]);
    if (spec.rotation) page.setRotation(degrees(spec.rotation));
    if (spec.label) page.drawText(spec.label, { x: 20, y: 20, size: 12, font });
  }
  return doc.save();
}

async function inspect(bytes: Uint8Array): Promise<{
  sizes: Array<{ width: number; height: number }>;
  rotations: number[];
}> {
  const doc = await PDFDocument.load(bytes);
  return {
    sizes: doc.getPages().map((page) => {
      const { width, height } = page.getSize();
      return { width, height };
    }),
    rotations: doc.getPages().map((page) => page.getRotation().angle),
  };
}

const threePage = () =>
  makePdf([
    { width: 100, height: 100, label: "one" },
    { width: 200, height: 200, rotation: 90, label: "two" },
    { width: 300, height: 300, label: "three" },
  ]);

describe("mergePdfs", () => {
  it("joins documents in order and keeps pages and rotation intact", async () => {
    const first = await makePdf([
      { width: 100, height: 100, label: "a" },
      { width: 200, height: 200, rotation: 90, label: "b" },
    ]);
    const second = await makePdf([{ width: 300, height: 300, label: "c" }]);
    const merged = await mergePdfs([first, second]);
    expect(merged.pageCount).toBe(3);
    const info = await inspect(merged.bytes);
    expect(info.sizes).toEqual([
      { width: 100, height: 100 },
      { width: 200, height: 200 },
      { width: 300, height: 300 },
    ]);
    expect(info.rotations).toEqual([0, 90, 0]);
  });

  it("accepts a single file", async () => {
    const merged = await mergePdfs([await threePage()]);
    expect(merged.pageCount).toBe(3);
  });

  it("rejects an empty list and names the file that failed to parse", async () => {
    await expect(mergePdfs([])).rejects.toThrow(/at least one PDF/i);
    const valid = await threePage();
    await expect(mergePdfs([valid, new Uint8Array([1, 2, 3, 4])])).rejects.toThrow(/File 2:/);
    await expect(mergePdfs([valid, valid, new Uint8Array([1, 2, 3, 4])])).rejects.toThrow(/File 3:/);
  });
});

describe("extractPages", () => {
  it("copies pages in the requested order, allowing duplicates", async () => {
    const source = await threePage();
    const output = await extractPages(source, [3, 1, 3]);
    const info = await inspect(output);
    expect(info.sizes.map((size) => size.width)).toEqual([300, 100, 300]);
  });

  it("keeps a page's rotation", async () => {
    const output = await extractPages(await threePage(), [2]);
    expect((await inspect(output)).rotations).toEqual([90]);
  });

  it("rejects empty selections and out-of-range pages", async () => {
    const source = await threePage();
    await expect(extractPages(source, [])).rejects.toThrow(/at least one page/i);
    await expect(extractPages(source, [4])).rejects.toThrow();
    await expect(extractPages(source, [0])).rejects.toThrow();
  });
});

describe("splitPdf", () => {
  it("returns one PDF per group", async () => {
    const outputs = await splitPdf(await threePage(), [[1, 2], [3], [3, 2]]);
    expect(outputs).toHaveLength(3);
    expect((await inspect(outputs[0]!)).sizes.map((size) => size.width)).toEqual([100, 200]);
    expect((await inspect(outputs[1]!)).sizes.map((size) => size.width)).toEqual([300]);
    expect((await inspect(outputs[2]!)).sizes.map((size) => size.width)).toEqual([300, 200]);
  });

  it("rejects missing or empty groups", async () => {
    const source = await threePage();
    await expect(splitPdf(source, [])).rejects.toThrow(/at least one page range/i);
    await expect(splitPdf(source, [[1], []])).rejects.toThrow(/at least one page/i);
  });
});

describe("applyPagePlan", () => {
  it("reorders pages and adds quarter-turn rotations", async () => {
    const output = await applyPagePlan(await threePage(), [
      { index: 2, turn: 1 },
      { index: 0, turn: 3 },
      { index: 1, turn: 2 },
    ]);
    const info = await inspect(output);
    expect(info.sizes.map((size) => size.width)).toEqual([300, 100, 200]);
    // page 3: 0 + 90 = 90; page 1: 0 + 270 = 270; page 2: 90 + 180 = 270.
    expect(info.rotations).toEqual([90, 270, 270]);
  });

  it("handles dropping pages, duplicates, negative turns and 360° wraps", async () => {
    const source = await threePage();
    const info = await inspect(
      await applyPagePlan(source, [
        { index: 1, turn: 4 },
        { index: 1, turn: -1 },
        { index: 1, turn: 0 },
      ]),
    );
    expect(info.sizes.map((size) => size.width)).toEqual([200, 200, 200]);
    expect(info.rotations).toEqual([90, 0, 90]);
  });

  it("rejects an empty plan", async () => {
    await expect(applyPagePlan(await threePage(), [])).rejects.toThrow(/at least one page/i);
  });
});

describe("watermarkPdf", () => {
  const base: WatermarkOptions = {
    text: "DRAFT",
    font: "sansBold",
    fontSize: 48,
    angle: -30,
    opacity: 0.25,
    color: "#ff5a36",
    layout: "single",
    pages: [1],
  };

  it("stamps the selected pages as a single watermark", async () => {
    const source = await threePage();
    const outcome = await watermarkPdf(source, base);
    expect(outcome.pages).toBe(1);
    expect(outcome.dropped).toBe("");
    expect(outcome.bytes.byteLength).toBeGreaterThan(source.byteLength);
    expect((await inspect(outcome.bytes)).sizes).toHaveLength(3);
  });

  it("supports a tiled layout on rotated pages and multiple pages", async () => {
    const source = await threePage();
    const outcome = await watermarkPdf(source, {
      ...base,
      text: "CONFIDENTIAL",
      layout: "tiled",
      pages: [1, 2, 3],
      angle: 0,
      opacity: 1.5,
    });
    expect(outcome.pages).toBe(3);
    const info = await inspect(outcome.bytes);
    expect(info.rotations).toEqual([0, 90, 0]);
    expect(outcome.bytes.byteLength).toBeGreaterThan(source.byteLength * 2);
  });

  it("reports dropped characters the standard fonts can't draw", async () => {
    const outcome = await watermarkPdf(await threePage(), { ...base, text: "DRAFT ✓ 東京" });
    expect(outcome.dropped).toContain("✓");
    expect(outcome.dropped).toContain("東");
    expect(outcome.dropped).toContain("京");
  });

  it("rejects empty or entirely unsupported text", async () => {
    const source = await threePage();
    await expect(watermarkPdf(source, { ...base, text: "   " })).rejects.toThrow(/Enter the watermark text/i);
    await expect(watermarkPdf(source, { ...base, text: "✓東京" })).rejects.toThrow(/standard PDF fonts/i);
  });

  it("supports every standard font key and colour format", async () => {
    const source = await threePage();
    for (const font of ["sans", "sansBold", "serif", "serifBold", "mono", "monoBold"] as const) {
      const outcome = await watermarkPdf(source, { ...base, font, color: "000000", fontSize: 1, opacity: 0 });
      expect(outcome.pages).toBe(1);
    }
  });
});

describe("addPageNumbers", () => {
  const base: PageNumberOptions = {
    template: "Page {n} of {total}",
    position: "bottom-center",
    margin: 24,
    fontSize: 10,
    font: "sans",
    color: "#0c100f",
    startAt: 1,
    skipFirst: false,
  };

  it("numbers every page", async () => {
    const source = await threePage();
    const outcome = await addPageNumbers(source, base);
    expect(outcome.count).toBe(3);
    expect(outcome.dropped).toBe("");
    expect(outcome.bytes.byteLength).toBeGreaterThan(source.byteLength);
    expect((await inspect(outcome.bytes)).sizes).toHaveLength(3);
  });

  it("can skip the first page and start at another number", async () => {
    const source = await threePage();
    expect((await addPageNumbers(source, { ...base, skipFirst: true })).count).toBe(2);
    expect((await addPageNumbers(source, { ...base, skipFirst: true, startAt: 5 })).count).toBe(2);
  });

  it("supports every corner and edge position", async () => {
    const source = await threePage();
    for (const position of [
      "top-left",
      "top-center",
      "top-right",
      "bottom-left",
      "bottom-center",
      "bottom-right",
    ] as const) {
      expect((await addPageNumbers(source, { ...base, position, template: "{n}/{total}" })).count).toBe(3);
    }
  });

  it("clamps extreme font sizes and margins and defaults an empty template to {n}", async () => {
    const source = await threePage();
    expect((await addPageNumbers(source, { ...base, template: "   ", fontSize: 1000, margin: 9999 })).count).toBe(3);
    expect((await addPageNumbers(source, { ...base, fontSize: -5, margin: -20 })).count).toBe(3);
  });

  it("requires {n} in the template", async () => {
    await expect(addPageNumbers(await threePage(), { ...base, template: "Page {total}" })).rejects.toThrow(
      /needs \{n\}/i,
    );
  });

  it("reports dropped characters in the label", async () => {
    const source = await threePage();
    const withDropped = await addPageNumbers(source, { ...base, template: "Página ✓ {n}" });
    expect(withDropped.count).toBe(3);
    expect(withDropped.dropped).toContain("✓");

    const withJapanese = await addPageNumbers(source, { ...base, template: "{n} ページ" });
    expect(withJapanese.count).toBe(3);
    expect(withJapanese.dropped).toContain("ペ");
    expect(withJapanese.dropped).toContain("ジ");
  });

  it("works on rotated pages", async () => {
    const outcome = await addPageNumbers(await threePage(), { ...base, position: "top-right" });
    expect(outcome.count).toBe(3);
    expect((await inspect(outcome.bytes)).rotations).toEqual([0, 90, 0]);
  });
});
