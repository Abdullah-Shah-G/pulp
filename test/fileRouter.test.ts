import { describe, expect, it } from "vitest";
import { clearOfferedFiles, offerFilesToTool, takeOfferedFiles } from "../src/lib/fileHandoff";
import { detectFileKind, kindLabel, knownSlugs, routeFiles } from "../src/lib/fileRouter";

describe("drop-anywhere file router", () => {
  it("detects common file kinds from extension and MIME type", () => {
    expect(detectFileKind({ name: "report.PDF", type: "" })).toBe("pdf");
    expect(detectFileKind({ name: "scan", type: "application/pdf" })).toBe("pdf");
    expect(detectFileKind({ name: "photo.jpeg", type: "image/jpeg" })).toBe("image");
    expect(detectFileKind({ name: "clipboard", type: "image/png" })).toBe("image");
    expect(detectFileKind({ name: "logo.svg", type: "" })).toBe("svg");
    expect(detectFileKind({ name: "budget.xlsx", type: "" })).toBe("spreadsheet");
    expect(detectFileKind({ name: "rows.csv", type: "" })).toBe("csv");
    expect(detectFileKind({ name: "bundle.zip", type: "" })).toBe("archive");
    expect(detectFileKind({ name: "deck.pptx", type: "" })).toBe("office");
    expect(detectFileKind({ name: "talk.odp", type: "" })).toBe("office");
    expect(detectFileKind({ name: "book.epub", type: "application/epub+zip" })).toBe("epub");
    expect(detectFileKind({ name: "data.json", type: "" })).toBe("json");
    expect(detectFileKind({ name: "notes.md", type: "text/markdown" })).toBe("text");
    expect(detectFileKind({ name: "index.tsx", type: "" })).toBe("code");
    expect(detectFileKind({ name: "song.mp3", type: "" })).toBe("audio");
    expect(detectFileKind({ name: "clip.webm", type: "video/webm" })).toBe("video");
    expect(detectFileKind({ name: "mystery", type: "" })).toBe("other");
  });

  it("labels kinds for the chooser", () => {
    expect(kindLabel("pdf")).toBe("PDF document");
    expect(kindLabel("spreadsheet")).toBe("Excel workbook");
    expect(kindLabel("other")).toBe("File");
  });

  it("suggests the CSV viewer for a dropped CSV or TSV file", () => {
    const route = routeFiles([{ name: "sales.csv", type: "text/csv" }]);
    expect(route.slugs).toContain("csv-viewer");
  });

  it("routes PPTX, ODP and EPUB files to the Office & EPUB to PDF tool", () => {
    expect(routeFiles([{ name: "deck.pptx", type: "" }]).slugs).toEqual(["office-to-pdf"]);
    expect(routeFiles([{ name: "talk.odp", type: "" }]).kinds).toEqual(["office"]);
    expect(routeFiles([{ name: "book.epub", type: "" }]).kinds).toEqual(["epub"]);
    expect(routeFiles([{ name: "book.epub", type: "" }]).slugs).toEqual(["office-to-pdf"]);
    expect(kindLabel("office")).toBe("Presentation (PPTX / ODP)");
    expect(kindLabel("epub")).toBe("EPUB book");
  });

  it("suggests PDF tools first for a dropped PDF", () => {
    const route = routeFiles([{ name: "invoice.pdf", type: "application/pdf" }]);
    expect(route.kinds).toEqual(["pdf"]);
    expect(route.slugs[0]).toBe("merge-pdf");
    expect(route.slugs).toContain("pdf-to-text");
    expect(route.slugs).toContain("pdf-to-excel");
    expect(route.slugs).toContain("pdf-metadata");
    expect(route.slugs).toContain("pdf-page-crop");
    expect(route.slugs).toContain("pdf-extract-images");
    expect(route.slugs).toContain("compare-pdf");
    expect(route.slugs).toContain("compress-pdf");
    expect(route.slugs).toContain("sign-pdf");
    expect(route.slugs).toContain("fill-pdf-form");
    expect(route.slugs).toContain("pdf-convert");
    expect(route.slugs).toContain("merge-pdf-images");
    expect(route.notes).toEqual([]);
  });

  it("suggests image tools for an image and keeps them unique for batches", () => {
    const route = routeFiles([
      { name: "a.png", type: "image/png" },
      { name: "b.jpg", type: "image/jpeg" },
    ]);
    expect(route.kinds).toEqual(["image"]);
    const expected = [
      "image-press",
      "crop-rotate",
      "photo-editor",
      "image-gray",
      "image-upscale",
      "image-split",
      "image-circle",
      "image-converter",
      "image-collage",
      "image-watermark",
      "favicon-generator",
      "image-trace",
      "social-card",
      "meme",
      "exif-meta",
      "id-photo",
      "gif-maker",
      "frame-extract",
      "base64-encoder",
    ];
    expect(route.slugs).toEqual(expected);
  });

  it("handles mixed batches, spreadsheet inputs and unsupported audio/video honestly", () => {
    const mixed = routeFiles([
      { name: "rows.csv", type: "text/csv" },
      { name: "song.mp3", type: "audio/mpeg" },
    ]);
    expect(mixed.kinds).toEqual(["csv", "audio"]);
    expect(mixed.slugs).toEqual(["excel-to-pdf", "spreadsheet-converter", "csv-viewer"]);
    expect(mixed.notes.join(" ")).toContain("Audio and video tools aren't built yet");

    const zip = routeFiles([{ name: "pack.zip", type: "application/zip" }]);
    expect(zip.slugs).toEqual(["zip-tools"]);
  });

  it("notes that unknown files can still be hashed or zipped", () => {
    const route = routeFiles([{ name: "blob.bin", type: "application/octet-stream" }]);
    expect(route.kinds).toEqual(["other"]);
    expect(route.slugs).toEqual(["hash-checksum", "zip-tools"]);
    expect(route.notes.join(" ")).toContain("Unknown file types");
  });

  it("drops slugs missing from the live registry", () => {
    expect(knownSlugs(["merge-pdf", "nope", "zip-tools"], ["zip-tools", "merge-pdf"])).toEqual([
      "merge-pdf",
      "zip-tools",
    ]);
  });

  it("hands files to the chosen tool once, only for that tool", () => {
    clearOfferedFiles();
    const file = new File(["hello"], "note.txt", { type: "text/plain" });
    offerFilesToTool([file], "zip-tools");
    expect(takeOfferedFiles("image-press")).toBeNull();
    expect(takeOfferedFiles("zip-tools")).toEqual([file]);
    expect(takeOfferedFiles("zip-tools")).toBeNull();
  });
});
