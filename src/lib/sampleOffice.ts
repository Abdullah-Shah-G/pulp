/**
 * Locally generated sample PPTX, ODP and EPUB files so anyone can try the
 * Office & EPUB → PDF converter without uploading real documents. Built with
 * fflate in the browser; no network, no remote assets.
 */

import { strToU8, zipSync } from "fflate";

function bytesOf(files: Record<string, string>): Uint8Array {
  const input: Record<string, Uint8Array> = {};
  for (const [name, content] of Object.entries(files)) input[name] = strToU8(content);
  return zipSync(input);
}

function slideXml(title: string, bullets: string[]): string {
  const bulletParagraphs = bullets
    .map((line) => `<a:p><a:pPr lvl="0"/><a:r><a:t>${escapeXml(line)}</a:t></a:r></a:p>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld><p:spTree>
    <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
    <p:grpSpPr/>
    <p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
      <p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:t>${escapeXml(title)}</a:t></a:r></a:p></p:txBody></p:sp>
    <p:sp><p:nvSpPr><p:cNvPr id="3" name="Content"/><p:cNvSpPr/><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr>
      <p:spPr/><p:txBody><a:bodyPr/>${bulletParagraphs}</p:txBody></p:sp>
  </p:spTree></p:cSld>
</p:sld>`;
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** A three-slide sample deck with speaker notes on slide 1. */
export function createSamplePptx(): File {
  const slides: Array<{ title: string; bullets: string[]; notes?: string }> = [
    {
      title: "Quarterly Field Report",
      bullets: ["Trail camera sales grew in the north", "Wool socks stayed the top item under $30", "Two new stockists joined the west region"],
      notes: "Mention that the spring budget is prepared next week.",
    },
    {
      title: "Highlights",
      bullets: ["North region sold the most units", "East region brought the highest revenue", "Rain shell stock remains tight"],
    },
    {
      title: "Next steps",
      bullets: ["Confirm the spring figures", "Send the report to the trail crew", "Restock the rain shell before summer"],
    },
  ];
  const files: Record<string, string> = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  ${slides.map((_, index) => `<Override PartName="/ppt/slides/slide${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join("\n  ")}
  ${slides.map((_, index) => `<Override PartName="/ppt/slideLayouts/slideLayout${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>`).join("\n  ")}
</Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`,
    "ppt/presentation.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldIdLst>${slides.map((_, index) => `<p:sldId id="${256 + index}" r:id="rId${index + 1}"/>`).join("")}</p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000"/>
</p:presentation>`,
    "ppt/_rels/presentation.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${slides.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${index + 1}.xml"/>`).join("\n  ")}
</Relationships>`,
  };
  slides.forEach((slide, index) => {
    const n = index + 1;
    files[`ppt/slides/slide${n}.xml`] = slideXml(slide.title, slide.bullets);
    const notesRel = slide.notes
      ? `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${n}.xml"/>`
      : "";
    files[`ppt/slides/_rels/slide${n}.xml.rels`] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout${n}.xml"/>
  ${notesRel}
</Relationships>`;
    files[`ppt/slideLayouts/slideLayout${n}.xml`] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="titleOnly"><p:cSld name="Title Only"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld></p:sldLayout>`;
    if (slide.notes) {
      files[`ppt/notesSlides/notesSlide${n}.xml`] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree><p:sp><p:txBody><a:bodyPr/><a:p><a:r><a:t>${escapeXml(slide.notes)}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>
</p:notes>`;
    }
  });
  const bytes = bytesOf(files);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy], "allforone-sample-deck.pptx", { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation", lastModified: Date.now() });
}

/** A two-slide sample OpenDocument presentation. */
export function createSampleOdp(): File {
  const files: Record<string, string> = {
    mimetype: "application/vnd.oasis.opendocument.presentation",
    "META-INF/manifest.xml": `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">
  <manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.presentation"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`,
    "content.xml": `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.2">
  <office:body><office:presentation>
    <draw:page draw:name="Intro">
      <draw:frame presentation:class="title"><draw:text-box><text:p>Field notes</text:p></draw:text-box></draw:frame>
      <draw:frame presentation:class="outline"><draw:text-box>
        <text:p>Prepared on this device</text:p>
        <text:p>One slide section per page in the PDF</text:p>
        <text:p>Speaker notes and images are not included</text:p>
      </draw:text-box></draw:frame>
    </draw:page>
    <draw:page draw:name="Closing">
      <draw:frame presentation:class="title"><draw:text-box><text:p>Next steps</text:p></draw:text-box></draw:frame>
      <draw:frame presentation:class="outline"><draw:text-box><text:p>Confirm the spring figures</text:p><text:p>Send the report</text:p></draw:text-box></draw:frame>
    </draw:page>
  </office:presentation></office:body>
</office:document-content>`,
  };
  const bytes = bytesOf(files);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy], "allforone-sample-talk.odp", { type: "application/vnd.oasis.opendocument.presentation", lastModified: Date.now() });
}

/** A two-chapter sample EPUB in spine order. */
export function createSampleEpub(): File {
  const chapter = (title: string, heading: string, paragraphs: string[], list: string[]) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="en" lang="en">
<head><meta charset="utf-8"/><title>${escapeXml(title)}</title></head>
<body>
  <h1>${escapeXml(heading)}</h1>
  ${paragraphs.map((p) => `<p>${escapeXml(p)}</p>`).join("\n  ")}
  <ul>
    ${list.map((item) => `<li>${escapeXml(item)}</li>`).join("\n    ")}
  </ul>
</body>
</html>`;
  const files: Record<string, string> = {
    mimetype: "application/epub+zip",
    "META-INF/container.xml": `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/package.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`,
    "OEBPS/package.opf": `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">allforone-sample-book</dc:identifier>
    <dc:title>Field Notes &amp; Stories</dc:title>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">2026-12-25T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="c1" href="text/chapter1.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="text/chapter2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine><itemref idref="c1"/><itemref idref="c2"/></spine>
</package>`,
    "OEBPS/nav.xhtml": `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head>
<body><nav epub:type="toc"><ol><li><a href="text/chapter1.xhtml">First chapter</a></li><li><a href="text/chapter2.xhtml">Second chapter</a></li></ol></nav></body></html>`,
    "OEBPS/text/chapter1.xhtml": chapter(
      "First chapter",
      "First chapter",
      ["Trail notes & photos from a season on the ridge.", "The camera traps caught more than we expected, and the wool socks sold out twice."],
      ["Camera traps checked every Monday", "Trail maps reprinted in March", "Rain shell restocked before summer"],
    ),
    "OEBPS/text/chapter2.xhtml": chapter(
      "Second chapter",
      "Second chapter",
      ["Closing words from the field crew.", "Everything in this book is assembled inside your browser so the EPUB conversion can be tried without a real file."],
      ["Confirm the spring budget", "Send the report to the trail crew"],
    ),
  };
  const bytes = bytesOf(files);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy], "allforone-sample-book.epub", { type: "application/epub+zip", lastModified: Date.now() });
}
