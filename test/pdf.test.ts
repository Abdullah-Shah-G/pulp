import { EncryptedPDFError, PDFDocument, StandardFonts, degrees } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  drawVisualText,
  hexToRgb,
  loadPdfDocument,
  normaliseRotation,
  pdfErrorMessage,
  pdfPageCount,
  sanitizeForStandardFont,
  savePdfDocument,
  visualPage,
  visualToPdfPoint,
} from "../src/lib/pdf";

async function blankPdf(pages: Array<[number, number]> = [[200, 100]]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const [width, height] of pages) doc.addPage([width, height]);
  return doc.save();
}

describe("pdfErrorMessage", () => {
  it("recognises encrypted PDFs", () => {
    expect(pdfErrorMessage(new EncryptedPDFError())).toMatch(/password-protected/);
    expect(pdfErrorMessage(new Error("File is encrypted"))).toMatch(/password-protected/);
    expect(pdfErrorMessage(new Error("Incorrect password"))).toMatch(/password-protected/);
  });

  it("recognises damaged or non-PDF input", () => {
    expect(pdfErrorMessage(new Error("No PDF header found"))).toMatch(/doesn't look like a valid PDF/);
    expect(pdfErrorMessage(new Error("Failed to parse PDF document"))).toMatch(/doesn't look like a valid PDF/);
    expect(pdfErrorMessage(new Error("Invalid PDF structure"))).toMatch(/doesn't look like a valid PDF/);
  });

  it("recognises memory problems and falls back to a generic sentence", () => {
    expect(pdfErrorMessage(new Error("Out of memory"))).toMatch(/too large/);
    expect(pdfErrorMessage(new Error("allocation failed"))).toMatch(/too large/);
    expect(pdfErrorMessage(new Error("Something odd"))).toBe("Couldn't process this PDF: Something odd");
    expect(pdfErrorMessage("plain string")).toBe("Couldn't process this PDF: plain string");
    expect(pdfErrorMessage(null)).toBe("Couldn't process this PDF.");
    expect(pdfErrorMessage(new Error("   "))).toBe("Couldn't process this PDF.");
  });
});

describe("loadPdfDocument and savePdfDocument", () => {
  it("round-trips a valid PDF and counts pages", async () => {
    const bytes = await blankPdf([
      [100, 100],
      [200, 200],
      [300, 300],
    ]);
    const doc = await loadPdfDocument(bytes);
    expect(doc.getPageCount()).toBe(3);
    expect(await pdfPageCount(bytes)).toBe(3);
    const saved = await savePdfDocument(doc);
    expect(saved).toBeInstanceOf(Uint8Array);
    expect(await pdfPageCount(saved)).toBe(3);
  });

  it("rejects empty files and non-PDF bytes with friendly errors", async () => {
    await expect(loadPdfDocument(new Uint8Array())).rejects.toThrow(/empty/i);
    await expect(loadPdfDocument(new TextEncoder().encode("not a pdf at all"))).rejects.toThrow(
      /doesn't look like a valid PDF/,
    );
  });
});

describe("hexToRgb", () => {
  it("converts six-digit hex with or without a hash", () => {
    expect(hexToRgb("#ff5a36")).toEqual({ type: "RGB", red: 1, green: 90 / 255, blue: 54 / 255 });
    expect(hexToRgb("000000")).toEqual({ type: "RGB", red: 0, green: 0, blue: 0 });
    expect(hexToRgb("  #FFFFFF ")).toEqual({ type: "RGB", red: 1, green: 1, blue: 1 });
  });

  it("falls back to black for malformed values", () => {
    expect(hexToRgb("#fff")).toEqual({ type: "RGB", red: 0, green: 0, blue: 0 });
    expect(hexToRgb("nope")).toEqual({ type: "RGB", red: 0, green: 0, blue: 0 });
    expect(hexToRgb("")).toEqual({ type: "RGB", red: 0, green: 0, blue: 0 });
  });
});

describe("normaliseRotation", () => {
  it("wraps angles into 0, 90, 180 or 270", () => {
    expect(normaliseRotation(0)).toBe(0);
    expect(normaliseRotation(90)).toBe(90);
    expect(normaliseRotation(180)).toBe(180);
    expect(normaliseRotation(270)).toBe(270);
    expect(normaliseRotation(360)).toBe(0);
    expect(normaliseRotation(450)).toBe(90);
    expect(normaliseRotation(-90)).toBe(270);
    expect(normaliseRotation(-450)).toBe(270);
    expect(normaliseRotation(720)).toBe(0);
  });

  it("rounds to the nearest quarter turn", () => {
    expect(normaliseRotation(44)).toBe(0);
    expect(normaliseRotation(46)).toBe(90);
    expect(normaliseRotation(134)).toBe(90);
    expect(normaliseRotation(-46)).toBe(270);
  });
});

describe("visual coordinates", () => {
  it("reports display dimensions after /Rotate", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([200, 100]);
    expect(visualPage(page)).toEqual({ width: 200, height: 100, rotation: 0 });
    page.setRotation(degrees(90));
    expect(visualPage(page)).toEqual({ width: 100, height: 200, rotation: 90 });
    page.setRotation(degrees(180));
    expect(visualPage(page)).toEqual({ width: 200, height: 100, rotation: 180 });
    page.setRotation(degrees(270));
    expect(visualPage(page)).toEqual({ width: 100, height: 200, rotation: 270 });
  });

  it("maps display points back to unrotated PDF coordinates", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([200, 100]);
    const u = 10;
    const v = 20;
    expect(visualToPdfPoint(page, u, v)).toEqual({ x: 10, y: 20 });
    page.setRotation(degrees(90));
    expect(visualToPdfPoint(page, u, v)).toEqual({ x: 180, y: 10 });
    page.setRotation(degrees(180));
    expect(visualToPdfPoint(page, u, v)).toEqual({ x: 190, y: 20 });
    page.setRotation(degrees(270));
    expect(visualToPdfPoint(page, u, v)).toEqual({ x: 20, y: 90 });
  });

  it("draws upright text on rotated pages without throwing", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const before = await doc.save();
    for (const rotation of [0, 90, 180, 270]) {
      const page = doc.addPage([300, 200]);
      page.setRotation(degrees(rotation));
      drawVisualText(page, font, "Hello", {
        anchor: "center",
        u: 150,
        v: 100,
        angle: 30,
        size: 24,
        opacity: 0.5,
      });
      drawVisualText(page, font, "Left / right", { anchor: "left", u: 10, v: 10, size: 10 });
      drawVisualText(page, font, "Right", { anchor: "right", u: 290, v: 10, size: 10 });
    }
    const after = await doc.save();
    expect(after.byteLength).toBeGreaterThan(before.byteLength);
  });
});

describe("sanitizeForStandardFont", () => {
  it("drops characters the standard font can't draw and reports them", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const result = sanitizeForStandardFont(font, "Café ✓ 東京 — 100%");
    // Dropped glyphs leave the spaces around them behind, so runs can widen.
    expect(result.text).toBe("Café   — 100%");
    expect(result.dropped).toContain("✓");
    expect(result.dropped).toContain("東");
    expect(result.dropped).toContain("京");
  });

  it("turns line breaks and tabs into spaces and trims the result", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    expect(sanitizeForStandardFont(font, "  line one\nline\ttwo  ").text).toBe("line one line two");
    expect(sanitizeForStandardFont(font, "   ")).toEqual({ text: "", dropped: "" });
    expect(sanitizeForStandardFont(font, "🎉🎉")).toEqual({ text: "", dropped: "🎉" });
  });
});
