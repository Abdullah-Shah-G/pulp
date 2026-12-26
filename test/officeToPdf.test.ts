import { describe, expect, it } from "vitest";
import { strToU8, unzipSync, zipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import {
  MAX_OFFICE_ENTRIES,
  assertOfficeArchiveBudget,
  detectOfficeKind,
  extractEpub,
  extractOdp,
  extractPptx,
  odpToStructuredText,
  officeToPdf,
  pptxToStructuredText,
  epubToStructuredText,
  type EntryMap,
} from "../src/lib/officeToPdf";

function zip(files: Record<string, string>): EntryMap {
  const input: Record<string, Uint8Array> = {};
  for (const [name, content] of Object.entries(files)) input[name] = strToU8(content);
  return unzipSync(zipSync(input));
}

const PPTX_SLIDE_1 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld><p:spTree>
    <p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:bodyPr/><a:p><a:r><a:t>Quarterly review</a:t></a:r></a:p></p:txBody></p:sp>
    <p:sp><p:nvSpPr><p:cNvPr id="3" name="Content"/><p:nvSpPr/><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:txBody><a:bodyPr/><a:p><a:r><a:t>Trail camera sales grew &amp; margins held.</a:t></a:r></a:p><a:p><a:r><a:t>Second bullet in one shape</a:t></a:r></a:p></p:txBody></p:sp>
    <p:sp><p:nvSpPr><p:cNvPr id="4" name="Empty"/></p:nvSpPr><p:txBody><a:p><a:r><a:t> </a:t></a:r></a:p></p:txBody></p:sp>
  </p:spTree></p:cSld>
</p:sld>`;

const PPTX_SLIDE_2 = `<p:sld><p:cSld><p:spTree>
  <p:sp><p:nvSpPr/><p:nvPr><p:ph type="ctrTitle"/></p:nvPr><p:txBody><a:p><a:run><a:t>Roadmap</a:t></a:run></a:p></p:txBody></p:sp>
  <p:sp><p:txBody><a:p><a:r><a:t>Ship v2.3.0</a:t></a:r></a:p></p:txBody></p:sp>
</p:spTree></p:cSld></p:sld>`;

const PPTX_RELS_1 = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>
</Relationships>`;

const PPTX_NOTES_1 = `<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree>
  <p:sp><p:txBody><a:p><a:r><a:t>Remember to mention the spring budget.</a:t></a:r></a:p></p:txBody></p:sp>
</p:spTree></p:cSld></p:notes>`;

const pptxEntries = (): EntryMap =>
  zip({
    "[Content_Types].xml": "<Types/>",
    "ppt/presentation.xml": "<p:presentation/>",
    "ppt/slides/slide10.xml": PPTX_SLIDE_2,
    "ppt/slides/slide2.xml": PPTX_SLIDE_1,
    "ppt/slides/_rels/slide2.xml.rels": PPTX_RELS_1,
    "ppt/notesSlides/notesSlide1.xml": PPTX_NOTES_1,
  });

describe("PPTX extraction", () => {
  it("orders slides numerically, reads title placeholders, paragraphs and notes", () => {
    const slides = extractPptx(pptxEntries());
    expect(slides.map((slide) => slide.slide)).toEqual([1, 2]);
    // slide2.xml is slide 1; slide10.xml is slide 2.
    expect(slides[0]).toEqual({
      slide: 1,
      title: "Quarterly review",
      lines: ["Trail camera sales grew & margins held.", "Second bullet in one shape"],
      notes: ["Remember to mention the spring budget."],
    });
    expect(slides[1]!.title).toBe("Roadmap");
    expect(slides[1]!.lines).toEqual(["Ship v2.3.0"]);
    expect(slides[1]!.notes).toEqual([]);
  });

  it("falls back to the first line as the title when no title placeholder exists", () => {
    const entries = zip({ "ppt/slides/slide1.xml": `<p:sld><p:sp><p:txBody><a:p><a:r><a:t>Only body</a:t></a:r></a:p><a:p><a:r><a:t>More</a:t></a:r></a:p></p:txBody></p:sp></p:sld>` });
    const slides = extractPptx(entries);
    expect(slides[0]).toEqual({ slide: 1, title: "Only body", lines: ["Only body", "More"], notes: [] });
  });

  it("renders slides as Markdown-ish blocks and errors honestly when there are no slides", () => {
    const doc = pptxToStructuredText(pptxEntries());
    expect(doc.slides).toBe(2);
    expect(doc.title).toBe("Quarterly review");
    expect(doc.text).toContain("# Quarterly review");
    expect(doc.text).toContain("Trail camera sales grew & margins held.");
    expect(doc.text).toContain("Notes:\nRemember to mention the spring budget.");
    expect(doc.text).toContain("# Roadmap");
    expect(() => pptxToStructuredText(zip({ "word/document.xml": "<w:document/>" }))).toThrow(/No slides were found/i);
  });
});

describe("ODP extraction", () => {
  const odp = (): EntryMap =>
    zip({
      mimetype: "application/vnd.oasis.opendocument.presentation",
      "content.xml": `<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0">
        <office:body><office:presentation>
          <draw:page draw:name="Intro">
            <draw:frame presentation:class="title"><draw:text-box><text:p>Field report</text:p></draw:text-box></draw:frame>
            <draw:frame presentation:class="outline"><draw:text-box>
              <text:p>First point</text:p>
              <text:p>Second <text:line>wrapped</text:line> point</text:p>
            </draw:text-box></draw:frame>
          </draw:page>
          <draw:page draw:name="Second">
            <draw:frame presentation:class="title"><draw:text-box><text:p>Next steps</text:p></draw:text-box></draw:frame>
            <draw:frame><draw:text-box><text:p>Ship it</text:p></draw:text-box></draw:frame>
          </draw:page>
        </office:presentation></office:body>
      </office:document-content>`,
    });

  it("reads slide titles, outline text and line breaks", () => {
    const slides = extractOdp(odp());
    expect(slides).toHaveLength(2);
    expect(slides[0]).toEqual({ slide: 1, title: "Field report", lines: ["First point", "Second wrapped point"], notes: [] });
    expect(slides[1]).toEqual({ slide: 2, title: "Next steps", lines: ["Ship it"], notes: [] });
    const doc = odpToStructuredText(odp());
    expect(doc.slides).toBe(2);
    expect(doc.text).toContain("# Field report");
    expect(doc.text).toContain("# Next steps");
  });

  it("errors when content.xml is missing or has no slides", () => {
    expect(() => extractOdp(zip({ "content.xml": "" }))).toThrow(/no content\.xml/i);
    expect(() => extractOdp(zip({ "other.xml": "<x/>" }))).toThrow(/no content\.xml/i);
    expect(extractOdp(zip({ "content.xml": "<office:document-content><office:body><office:presentation/></office:body></office:document-content>" }))).toEqual([]);
    expect(() => odpToStructuredText(zip({ "content.xml": "<office:document-content><office:body><office:presentation/></office:body></office:document-content>" }))).toThrow(/No slides were found/i);
  });
});

function epubFiles(): Record<string, string> {
  return {
    mimetype: "application/epub+zip",
    "META-INF/container.xml": `<container><rootfiles><rootfile full-path="OEBPS/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
    "OEBPS/package.opf": `<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>Field Notes &amp; Stories</dc:title></metadata>
      <manifest>
        <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml"/>
        <item id="c2" href="text/chapter2.xhtml" media-type="application/xhtml+xml"/>
        <item id="c1" href="text/chapter1.xhtml" media-type="application/xhtml+xml"/>
      </manifest>
      <spine><itemref idref="c1"/><itemref idref="c2"/></spine>
    </package>`,
    "OEBPS/text/chapter1.xhtml": `<html><head><title>Ignored title</title></head><body><h1>First chapter</h1><p>Trail notes &amp; photos.</p><ul><li>One</li><li>Two</li></ul><script>alert(1)</script></body></html>`,
    "OEBPS/text/chapter2.xhtml": `<html><head><title>Second</title></head><body><h2>Second chapter</h2><p>Closing words.<br/>Next line.</p></body></html>`,
    "OEBPS/nav.xhtml": `<html><body><nav>Contents</nav></body></html>`,
  };
}

describe("EPUB extraction", () => {
  it("follows the spine order, resolves paths, strips tags and decodes entities", () => {
    const book = extractEpub(zip(epubFiles()));
    expect(book.title).toBe("Field Notes & Stories");
    expect(book.chapters.map((chapter) => chapter.href)).toEqual(["OEBPS/text/chapter1.xhtml", "OEBPS/text/chapter2.xhtml"]);
    expect(book.chapters[0]!.title).toBe("First chapter");
    expect(book.chapters[0]!.text).toContain("# First chapter");
    expect(book.chapters[0]!.text).toContain("Trail notes & photos.");
    expect(book.chapters[0]!.text).toContain("- One");
    expect(book.chapters[0]!.text).not.toContain("alert(1)");
    expect(book.chapters[1]!.text).toContain("## Second chapter");
    expect(book.chapters[1]!.text).toContain("Closing words.");
    expect(book.chapters[1]!.text).toContain("Next line.");
  });

  it("renders chapters with headings and de-duplicates a heading already at the top", () => {
    const doc = epubToStructuredText(zip(epubFiles()));
    expect(doc.chapters).toBe(2);
    expect(doc.title).toBe("Field Notes & Stories");
    expect(doc.text).toContain("# First chapter\n\nTrail notes & photos.");
    expect(doc.text).toContain("# Second chapter\n\nClosing words.");
  });

  it("falls back to alphabetically ordered XHTML files when the spine is empty", () => {
    const files = epubFiles();
    files["OEBPS/package.opf"] = `<package><metadata><dc:title>No spine</dc:title></metadata><manifest/></package>`;
    const book = extractEpub(zip(files));
    expect(book.chapters.map((chapter) => chapter.href)).toEqual(["OEBPS/text/chapter1.xhtml", "OEBPS/text/chapter2.xhtml"]);
  });

  it("finds the OPF even when container.xml is missing, and errors on non-EPUB zips", () => {
    const files = epubFiles();
    delete files["META-INF/container.xml"];
    expect(extractEpub(zip(files)).title).toBe("Field Notes & Stories");
    expect(() => extractEpub(zip({ "readme.txt": "hello" }))).toThrow(/no package document/i);
    expect(() =>
      extractEpub(
        zip({
          "META-INF/container.xml": `<container><rootfiles><rootfile full-path="content.opf"/></rootfiles></container>`,
          "content.opf": `<package><metadata><dc:title>Empty</dc:title></metadata><manifest/><spine/></package>`,
        }),
      ),
    ).toThrow(/No readable chapters/i);
  });
});

describe("officeToPdf and detectOfficeKind", () => {
  it("detects formats from file extensions", () => {
    expect(detectOfficeKind("deck.PPTX")).toBe("pptx");
    expect(detectOfficeKind("talk.odp")).toBe("odp");
    expect(detectOfficeKind("book.epub")).toBe("epub");
    expect(detectOfficeKind("unknown.bin")).toBe("auto");
  });

  it("turns a PPTX into a real multi-slide PDF and reports the dropped characters", async () => {
    const bytes = zipSync({ "ppt/slides/slide1.xml": strToU8(`<p:sld><p:sp><p:nvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr><p:txBody><a:p><a:r><a:t>Quarterly review</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:txBody><a:p><a:r><a:t>Trail sales rose 東京.</a:t></a:r></a:p></p:txBody></p:sp></p:sld>`) });
    const { pdf, outcome } = await officeToPdf(bytes, "pptx", { pageSize: "a4" });
    const doc = await PDFDocument.load(pdf, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(outcome.pages);
    expect(outcome.slides).toBe(1);
    expect(outcome.title).toBe("Quarterly review");
    expect(outcome.approximate).toBe(false);
    expect(outcome.dropped).toContain("東");
    expect(doc.getTitle()).toBe("Quarterly review");
  });

  it("auto-detects EPUB, ODP and PPTX zips and rejects non-zip data", async () => {
    const epub = zip(epubFiles());
    const fromEpub = await officeToPdf(zipSync(epub), "auto", { pageSize: "letter" });
    expect(fromEpub.outcome.approximate).toBe(true);
    expect(fromEpub.outcome.slides).toBe(2);
    expect(fromEpub.outcome.title).toBe("Field Notes & Stories");
    expect(fromEpub.outcome.pages).toBeGreaterThanOrEqual(1);
    expect(fromEpub.outcome.dropped).toBe("");

    const odp = zipSync({
      mimetype: strToU8("application/vnd.oasis.opendocument.presentation"),
      "content.xml": strToU8(`<office:document-content><office:body><office:presentation><draw:page><draw:frame presentation:class="title"><draw:text-box><text:p>Intro</text:p></draw:text-box></draw:frame></draw:page></office:presentation></office:body></office:document-content>`),
    });
    const fromOdp = await officeToPdf(odp, "auto");
    expect(fromOdp.outcome.approximate).toBe(true);
    expect(fromOdp.outcome.title).toBe("Intro");

    await expect(officeToPdf(strToU8("not a zip at all"), "pptx")).rejects.toThrow(/isn't a valid ZIP-based document/i);
  });

  it("rejects archives that exceed the entry or decompressed-size budget", async () => {
    expect(() => assertOfficeArchiveBudget(MAX_OFFICE_ENTRIES, 1024)).not.toThrow();
    expect(() => assertOfficeArchiveBudget(MAX_OFFICE_ENTRIES + 1, 1024)).toThrow(/more than 4,096 files/i);
    expect(() => assertOfficeArchiveBudget(10, 200 * 1024 * 1024 + 1)).toThrow(/more than 200 MB/i);

    const manyEntries: Record<string, Uint8Array> = {};
    for (let index = 0; index <= MAX_OFFICE_ENTRIES; index += 1) {
      manyEntries[`ppt/slides/slide${index + 1}.xml`] = strToU8("<p:sld/>");
    }
    await expect(officeToPdf(zipSync(manyEntries), "pptx")).rejects.toThrow(/more than 4,096 files/i);
  });
});
