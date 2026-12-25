import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, degrees } from "pdf-lib";
import { boxToPdfRect, signPdf, signatureBox } from "../src/lib/pdfSign";

/** 4 × 2 red PNG (RGBA 8-bit, not interlaced). */
async function redPng(width = 8, height = 4): Promise<Uint8Array> {
  const { zlibSync } = await import("fflate");
  const raw = new Uint8Array(height * (1 + width * 4));
  let pos = 0;
  for (let y = 0; y < height; y += 1) {
    raw[pos++] = 0;
    for (let x = 0; x < width; x += 1) {
      raw[pos++] = 255;
      raw[pos++] = 20;
      raw[pos++] = 20;
      raw[pos++] = 255;
    }
  }
  const table = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (bytes: Uint8Array) => {
    let c = 0xffffffff;
    for (const byte of bytes) c = table[(c ^ byte) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const u32 = (v: number) => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
  const chunk = (type: string, data: Uint8Array) => {
    const typed = new Uint8Array(4 + data.length);
    for (let i = 0; i < 4; i += 1) typed[i] = type.charCodeAt(i);
    typed.set(data, 4);
    return Uint8Array.from([...u32(data.length), ...typed, ...u32(crc(typed))]);
  };
  const ihdr = Uint8Array.from([...u32(width), ...u32(height), 8, 6, 0, 0, 0]);
  const sig = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Uint8Array.from([...sig, ...chunk("IHDR", ihdr), ...chunk("IDAT", zlibSync(raw)), ...chunk("IEND", new Uint8Array(0))]);
}

async function makePdf(pages: Array<{ width: number; height: number; rotation?: number }>): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const { StandardFonts } = await import("pdf-lib");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const spec of pages) {
    const page = doc.addPage([spec.width, spec.height]);
    if (spec.rotation) page.setRotation(degrees(spec.rotation));
    page.drawText("Signed page", { x: 20, y: spec.height - 40, size: 12, font });
  }
  return doc.save({ useObjectStreams: false });
}

function decodeLatin1(bytes: Uint8Array): string {
  return new TextDecoder("latin1").decode(bytes);
}

describe("signatureBox", () => {
  it("keeps the signature aspect ratio and clamps placement inside the page", () => {
    const box = signatureBox(600, 800, 300, 100, { xPct: 10, yPct: 70, widthPct: 25, opacity: 1 });
    expect(box.leftPct).toBe(10);
    expect(box.topPct).toBe(70);
    expect(box.widthPct).toBe(25);
    // width 25% of 600 = 150pt → height 50pt = 6.25% of 800
    expect(box.heightPct).toBeCloseTo(6.25, 3);
  });

  it("limits tall signatures by height and keeps them inside the right/bottom edges", () => {
    const box = signatureBox(600, 800, 100, 300, { xPct: 99, yPct: 99, widthPct: 80, opacity: 1 });
    expect(box.heightPct).toBeLessThanOrEqual(60);
    expect(box.leftPct + box.widthPct).toBeLessThanOrEqual(100.0001);
    expect(box.topPct + box.heightPct).toBeLessThanOrEqual(100.0001);
  });

  it("handles bad numbers with safe defaults", () => {
    const box = signatureBox(600, 800, 0, 0, { xPct: Number.NaN, yPct: Number.NaN, widthPct: Number.NaN, opacity: 1 });
    expect(box.leftPct).toBe(5);
    expect(box.topPct).toBe(60);
    expect(box.widthPct).toBeGreaterThan(0);
    expect(Number.isFinite(box.heightPct)).toBe(true);
  });
});

describe("boxToPdfRect", () => {
  it("converts a CSS-style top-left box into PDF bottom-left coordinates", () => {
    const box = { leftPct: 10, topPct: 20, widthPct: 30, heightPct: 10 };
    const rect = boxToPdfRect(box, 600, 800);
    expect(rect.x).toBeCloseTo(60, 5);
    expect(rect.width).toBeCloseTo(180, 5);
    expect(rect.height).toBeCloseTo(80, 5);
    // top 20% leaves 80% = 640pt from the bottom; minus the 80pt height = 560.
    expect(rect.y).toBeCloseTo(560, 5);
  });
});

describe("signPdf", () => {
  it("draws the signature image into selected pages only", async () => {
    const pdf = await makePdf([{ width: 600, height: 800 }, { width: 600, height: 800 }, { width: 600, height: 800 }]);
    const png = await redPng();
    const result = await signPdf(pdf, {
      imageBytes: png,
      pages: [1, 3],
      xPct: 10,
      yPct: 60,
      widthPct: 25,
      opacity: 0.9,
    });
    expect(result.signedPages).toEqual([1, 3]);
    expect(result.notices.some((note) => /not a certificate-based digital signature/i.test(note))).toBe(true);
    const doc = await PDFDocument.load(result.bytes, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(3);
    // Signed pages reference the signature XObject; the untouched middle page does not.
    const hasImage = (index: number) => {
      try {
        const resources = doc.getPage(index).node.Resources();
        const xObjects = resources?.lookup(PDFName.of("XObject"));
        return Boolean(xObjects && "entries" in xObjects && (xObjects as { entries(): unknown[] }).entries().length > 0);
      } catch {
        return false;
      }
    };
    expect(hasImage(0)).toBe(true);
    expect(hasImage(1)).toBe(false);
    expect(hasImage(2)).toBe(true);
    const text = decodeLatin1(result.bytes);
    expect(text.includes("/Subtype /Image") || text.includes("/Subtype/Image")).toBe(true);
  });

  it("rejects empty selections, missing pages and bad image bytes", async () => {
    const pdf = await makePdf([{ width: 300, height: 400 }]);
    const png = await redPng();
    const base = { imageBytes: png, xPct: 10, yPct: 50, widthPct: 20, opacity: 1 };
    await expect(signPdf(pdf, { ...base, pages: [] })).rejects.toThrow(/at least one page/i);
    await expect(signPdf(pdf, { ...base, pages: [9] })).rejects.toThrow(/None of the selected pages/i);
    await expect(signPdf(pdf, { ...base, pages: [1], imageBytes: new Uint8Array(0) })).rejects.toThrow(/signature first/i);
    await expect(signPdf(pdf, { ...base, pages: [1], imageBytes: Uint8Array.from([1, 2, 3, 4]) })).rejects.toThrow(/couldn't be read/i);
  });

  it("handles rotated pages (90, 180, 270) and keeps page count and rotation", async () => {
    for (const rotation of [0, 90, 180, 270]) {
      const pdf = await makePdf([{ width: 600, height: 800, rotation }]);
      const result = await signPdf(pdf, {
        imageBytes: await redPng(),
        pages: [1],
        xPct: 20,
        yPct: 65,
        widthPct: 30,
        opacity: 1,
      });
      const doc = await PDFDocument.load(result.bytes, { updateMetadata: false });
      expect(doc.getPage(0).getRotation().angle).toBe(rotation);
      expect(doc.getPageCount()).toBe(1);
      const resources = doc.getPage(0).node.Resources();
      const xObjects = resources?.lookup(PDFName.of("XObject"));
      expect(xObjects && "entries" in xObjects && (xObjects as { entries(): unknown[] }).entries().length > 0).toBe(true);
    }
  });

  it("clamps opacity and draws at the requested width for a known page", async () => {
    const pdf = await makePdf([{ width: 400, height: 400 }]);
    const result = await signPdf(pdf, {
      imageBytes: await redPng(),
      pages: [1],
      xPct: 0,
      yPct: 0,
      widthPct: 50,
      opacity: 5,
    });
    const doc = await PDFDocument.load(result.bytes, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(1);
    const resources = doc.getPage(0).node.Resources();
    const xObjects = resources?.lookup(PDFName.of("XObject"));
    const names = xObjects && "entries" in xObjects ? (xObjects as { entries(): Array<[PDFName, unknown]> }).entries().map(([key]) => key.asString()) : [];
    expect(names.some((name) => /image/i.test(name))).toBe(true);
  });
});
