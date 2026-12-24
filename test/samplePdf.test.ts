import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { createSampleCoverPdf, createSamplePdf } from "../src/lib/samplePdf";

describe("sample PDFs", () => {
  it("builds the four-page sample report", async () => {
    const file = await createSamplePdf();
    expect(file.name).toBe("allforone-sample-report.pdf");
    expect(file.type).toBe("application/pdf");
    const doc = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()));
    expect(doc.getPageCount()).toBe(4);
    expect(doc.getTitle()).toBe("All For One Tool sample field report");
    expect(doc.getAuthor()).toBe("All For One Tool");
    const sizes = doc.getPages().map((page) => page.getSize());
    expect(sizes[0]).toEqual({ width: 595.28, height: 841.89 });
    expect(sizes[1]).toEqual({ width: 595.28, height: 841.89 });
    // Page 3 is the landscape chart, page 4 returns to portrait.
    expect(sizes[2]!.width).toBeGreaterThan(sizes[2]!.height);
    expect(sizes[3]).toEqual({ width: 595.28, height: 841.89 });
  });

  it("builds the one-page cover sheet", async () => {
    const file = await createSampleCoverPdf();
    expect(file.name).toBe("allforone-cover-sheet.pdf");
    expect(file.type).toBe("application/pdf");
    const doc = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()));
    expect(doc.getPageCount()).toBe(1);
  });
});
