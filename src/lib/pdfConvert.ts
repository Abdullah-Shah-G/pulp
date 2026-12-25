/**
 * Browser-side PDF conversion helpers built on pdf-lib + the positioned-text
 * heuristics in `pdfText.ts`:
 * - `buildDocxFromBlocks` writes a minimal, valid WordprocessingML `.docx`
 *   (ZIP of XML parts via fflate) with headings, paragraphs and list items.
 * - `buildPptxFromJpegs` writes a minimal `.pptx` with one full-bleed picture
 *   slide per rendered PDF page.
 * - `buildRasterPdfFromJpegs` wraps rendered page JPEGs into a new PDF.
 * - `buildTextPdf` lays out plain text / Markdown as a clean PDF with
 *   standard fonts.
 * All return bytes; only `buildTextPdf` and `buildDocx`/`buildPptx` need
 * pdf-lib/fflate, no DOM.
 */

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { zipSync, strToU8 } from "fflate";
import { loadPdfDocument, pdfErrorMessage, sanitizeForStandardFont, savePdfDocument } from "./pdf";
import type { OutlineBlock } from "./pdfText";

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Keep only characters that are legal in XML 1.0 (strips most control characters). */
function xmlSafe(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");
}

function zipXml(parts: Record<string, string>): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  for (const [name, content] of Object.entries(parts)) files[name] = strToU8(content);
  return zipSync(files, { level: 6 });
}

/* ------------------------------------------------------------------ */
/* DOCX                                                                */
/* ------------------------------------------------------------------ */

export interface DocxResult {
  bytes: Uint8Array;
  blocks: number;
  headings: number;
  paragraphs: number;
  listItems: number;
}

/** Build a minimal WordprocessingML document from outline blocks. */
export function buildDocxFromBlocks(blocks: OutlineBlock[], documentTitle = "Converted document"): DocxResult {
  const body: string[] = [];
  let headings = 0;
  let paragraphs = 0;
  let listItems = 0;
  for (const block of blocks) {
    const text = xmlEscape(xmlSafe(block.text));
    if (text.length === 0) continue;
    if (block.kind === "heading") {
      const level = Math.min(4, Math.max(1, block.level ?? 1));
      body.push(`<w:p><w:pPr><w:pStyle w:val="Heading${level}"/></w:pPr><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`);
      headings += 1;
    } else if (block.kind === "listItem") {
      // A plain bullet/number prefix keeps the minimal DOCX portable across readers.
      const prefix = block.ordered ? "1. " : "• ";
      body.push(`<w:p><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr><w:r><w:t xml:space="preserve">${xmlEscape(prefix)}${text}</w:t></w:r></w:p>`);
      listItems += 1;
    } else {
      body.push(`<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`);
      paragraphs += 1;
    }
  }
  if (body.length === 0) body.push(`<w:p><w:r><w:t xml:space="preserve">${xmlEscape(xmlSafe(documentTitle))}</w:t></w:r></w:p>`);

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;

  const documentRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body>
${body.join("\n")}
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>
</w:body>
</w:document>`;

  const headingStyles = [1, 2, 3, 4]
    .map((level) => {
      const sizes = [32, 28, 24, 22];
      return `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${level - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${sizes[level - 1]}"/><w:szCs w:val="${sizes[level - 1]}"/></w:rPr></w:style>`;
    })
    .join("\n");

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
${headingStyles}
</w:styles>`;

  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>${xmlEscape(xmlSafe(documentTitle))}</dc:title>
<dc:creator>All For One</dc:creator>
<cp:lastModifiedBy>All For One</cp:lastModifiedBy>
</cp:coreProperties>`;

  const app = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>All For One</Application></Properties>`;

  const bytes = zipXml({
    "[Content_Types].xml": contentTypes,
    "_rels/.rels": rootRels,
    "word/document.xml": document,
    "word/_rels/document.xml.rels": documentRels,
    "word/styles.xml": styles,
    "docProps/core.xml": core,
    "docProps/app.xml": app,
  });
  return { bytes, blocks: headings + paragraphs + listItems, headings, paragraphs, listItems };
}

/* ------------------------------------------------------------------ */
/* PPTX (one full-bleed picture per slide)                             */
/* ------------------------------------------------------------------ */

export interface SlideImage {
  jpeg: Uint8Array;
  /** Pixel dimensions of the JPEG. */
  widthPx: number;
  heightPx: number;
}

export interface PptxResult {
  bytes: Uint8Array;
  slides: number;
}

/** Build a minimal PowerPoint presentation with one JPEG picture per slide (16:9 or the image's aspect). */
export function buildPptxFromImages(images: SlideImage[], options: { title?: string; slideWidthEmu?: number; slideHeightEmu?: number } = {}): PptxResult {
  if (images.length === 0) throw new Error("There are no rendered pages to put in the presentation.");
  // 16:9 widescreen at 96 dpi: 13.333 × 7.5 inches → 12192000 × 6858000 EMU.
  const slideWidth = options.slideWidthEmu ?? 12_192_000;
  const slideHeight = options.slideHeightEmu ?? 6_858_000;
  const parts: Record<string, string | Uint8Array> = {};
  const contentOverrides: string[] = [
    '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>',
    '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>',
    '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>',
    '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>',
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>',
  ];
  const presentationRels: string[] = [];
  const presentationSlides: string[] = [];
  const slideIds: string[] = [];

  images.forEach((image, index) => {
    const number = index + 1;
    contentOverrides.push(`<Override PartName="/ppt/slides/slide${number}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`);
    presentationRels.push(`<Relationship Id="rIdS${number}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${number}.xml"/>`);
    presentationSlides.push(`<p:sldId id="${255 + number}" r:id="rIdS${number}"/>`);
    slideIds.push(`slide${number}`);
    // Fit the image inside the slide keeping its aspect ratio, centred.
    const imageAspect = image.widthPx / Math.max(1, image.heightPx);
    const slideAspect = slideWidth / slideHeight;
    let width = slideWidth;
    let height = slideHeight;
    if (imageAspect > slideAspect) height = Math.round(slideWidth / imageAspect);
    else width = Math.round(slideHeight * imageAspect);
    const x = Math.round((slideWidth - width) / 2);
    const y = Math.round((slideHeight - height) / 2);
    parts[`ppt/media/image${number}.jpeg`] = image.jpeg;
    parts[`ppt/slides/slide${number}.xml`] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
<p:cSld><p:spTree>
<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
<p:pic>
<p:nvPicPr><p:cNvPr id="2" name="Page ${number}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>
<p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
<p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${width}" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
</p:pic>
</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
    parts[`ppt/slides/_rels/slide${number}.xml.rels`] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${number}.jpeg"/>
</Relationships>`;
  });

  parts["[Content_Types].xml"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="jpeg" ContentType="image/jpeg"/>
${contentOverrides.join("\n")}
</Types>`;
  parts["_rels/.rels"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;
  parts["ppt/presentation.xml"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" saveSubsetFonts="1">
<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
<p:sldIdLst>${presentationSlides.join("")}</p:sldIdLst>
<p:sldSz cx="${slideWidth}" cy="${slideHeight}"/>
<p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`;
  parts["ppt/_rels/presentation.xml.rels"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
<Relationship Id="rIdT" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>
${presentationRels.join("\n")}
</Relationships>`;
  parts["ppt/slideMasters/slideMaster1.xml"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>`;
  parts["ppt/slideMasters/_rels/slideMaster1.xml.rels"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`;
  parts["ppt/slideLayouts/slideLayout1.xml"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">
<p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sldLayout>`;
  parts["ppt/slideLayouts/_rels/slideLayout1.xml.rels"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`;
  parts["ppt/theme/theme1.xml"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="All For One">
<a:themeElements>
<a:clrScheme name="All For One"><a:dk1><a:srgbClr val="0C100F"/></a:dk1><a:lt1><a:srgbClr val="F4F1E6"/></a:lt1><a:dk2><a:srgbClr val="1B2422"/></a:dk2><a:lt2><a:srgbClr val="FFFFFF"/></a:lt2><a:accent1><a:srgbClr val="FF5A36"/></a:accent1><a:accent2><a:srgbClr val="6EE7C8"/></a:accent2><a:accent3><a:srgbClr val="FFB454"/></a:accent3><a:accent4><a:srgbClr val="3B82F6"/></a:accent4><a:accent5><a:srgbClr val="8B5CF6"/></a:accent5><a:accent6><a:srgbClr val="64748B"/></a:accent6><a:hlink><a:srgbClr val="FF5A36"/></a:hlink><a:folHlink><a:srgbClr val="6EE7C8"/></a:folHlink></a:clrScheme>
<a:fontScheme name="All For One"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>
<a:fmtScheme name="All For One"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>
</a:themeElements>
</a:theme>`;
  parts["docProps/core.xml"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xmlEscape(xmlSafe(options.title ?? "Converted presentation"))}</dc:title><dc:creator>All For One</dc:creator></cp:coreProperties>`;
  parts["docProps/app.xml"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>All For One</Application><Slides>${images.length}</Slides></Properties>`;

  const files: Record<string, Uint8Array> = {};
  for (const [name, content] of Object.entries(parts)) files[name] = typeof content === "string" ? strToU8(content) : content;
  return { bytes: zipSync(files, { level: 6 }), slides: images.length };
}

/* ------------------------------------------------------------------ */
/* Raster PDF from JPEG pages                                          */
/* ------------------------------------------------------------------ */

export interface RasterPageJpeg {
  jpeg: Uint8Array;
  /** Page size in PDF points. */
  widthPt: number;
  heightPt: number;
}

/** Wrap rendered page JPEGs into a new PDF, one full-page image per page. */
export async function buildRasterPdfFromJpegs(pages: RasterPageJpeg[]): Promise<Uint8Array> {
  if (pages.length === 0) throw new Error("There are no pages to write.");
  const doc = await PDFDocument.create();
  for (const page of pages) {
    const image = await doc.embedJpg(page.jpeg);
    const output = doc.addPage([page.widthPt, page.heightPt]);
    output.drawImage(image, { x: 0, y: 0, width: page.widthPt, height: page.heightPt });
  }
  doc.setProducer("All For One");
  doc.setCreator("All For One");
  return doc.save();
}

/* ------------------------------------------------------------------ */
/* Plain text / Markdown → PDF                                         */
/* ------------------------------------------------------------------ */

export interface TextPdfOptions {
  /** Page size in points; defaults to A4. */
  pageWidth?: number;
  pageHeight?: number;
  margin?: number;
  fontSize?: number;
  /** Interpret a small Markdown subset (headings, bullets, numbered lists, bold, code, rules). */
  markdown?: boolean;
  title?: string;
}

export interface TextPdfResult {
  bytes: Uint8Array;
  pages: number;
  lines: number;
  /** Characters the standard WinAnsi font couldn't draw (removed with a warning). */
  dropped: string;
}

interface StyledLine {
  text: string;
  size: number;
  bold: boolean;
  mono: boolean;
  indent: number;
  spaceBefore: number;
  color: ReturnType<typeof rgb>;
  rule?: boolean;
  // "rule" lines are drawn as a horizontal rule instead of text.
}

function parseMarkdownLines(source: string, baseSize: number): StyledLine[] {
  const lines: StyledLine[] = [];
  let inCode = false;
  const clean = (value: string) => value.replace(/`([^`]+)`/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\*([^*]+)\*/g, "$1").replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)");
  for (const raw of source.replace(/\r\n?/g, "\n").split("\n")) {
    if (/^\s*(```|~~~)/.test(raw)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      lines.push({ text: raw, size: baseSize - 1.5, bold: false, mono: true, indent: 16, spaceBefore: 0, color: rgb(0.23, 0.25, 0.24) });
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(raw)) {
      lines.push({ text: "", size: baseSize, bold: false, mono: false, indent: 0, spaceBefore: 6, color: rgb(0.5, 0.52, 0.5), rule: true });
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(raw);
    if (heading) {
      const level = heading[1]!.length;
      const sizes = [baseSize * 1.8, baseSize * 1.45, baseSize * 1.2, baseSize * 1.08];
      lines.push({ text: clean(heading[2]!), size: sizes[level - 1]!, bold: true, mono: false, indent: 0, spaceBefore: level === 1 ? 4 : 10, color: rgb(0.07, 0.1, 0.09) });
      continue;
    }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(raw);
    if (bullet) {
      lines.push({ text: `• ${clean(bullet[1]!)}`, size: baseSize, bold: false, mono: false, indent: 14, spaceBefore: 0, color: rgb(0.12, 0.16, 0.15) });
      continue;
    }
    const ordered = /^\s*(\d{1,3})[.)]\s+(.*)$/.exec(raw);
    if (ordered) {
      lines.push({ text: `${ordered[1]}. ${clean(ordered[2]!)}`, size: baseSize, bold: false, mono: false, indent: 14, spaceBefore: 0, color: rgb(0.12, 0.16, 0.15) });
      continue;
    }
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      lines.push({ text: "", size: baseSize, bold: false, mono: false, indent: 0, spaceBefore: 0, color: rgb(0, 0, 0) });
      continue;
    }
    // Strip simple blockquote and bold markers.
    lines.push({ text: clean(trimmed.replace(/^>\s?/, "")), size: baseSize, bold: /^\*\*.*\*\*$/.test(trimmed), mono: false, indent: 0, spaceBefore: 0, color: rgb(0.09, 0.12, 0.11) });
  }
  return lines;
}

function wrapWords(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  if (text.trim().length === 0) return [""];
  const words = text.split(/(\s+)/).filter((part) => part.length > 0);
  const out: string[] = [];
  let current = "";
  const push = () => {
    out.push(current.replace(/\s+$/, ""));
    current = "";
  };
  for (const word of words) {
    if (/^\s+$/.test(word)) {
      if (current.length > 0) current += " ";
      continue;
    }
    // Break very long words character by character so nothing overflows the page.
    let piece = word;
    while (font.widthOfTextAtSize(piece, size) > maxWidth && piece.length > 1) {
      let cut = piece.length - 1;
      while (cut > 1 && font.widthOfTextAtSize(piece.slice(0, cut), size) > maxWidth) cut -= 1;
      if (current.length > 0) push();
      out.push(piece.slice(0, cut));
      piece = piece.slice(cut);
    }
    const candidate = current.length === 0 ? piece : current + piece;
    if (font.widthOfTextAtSize(candidate, size) > maxWidth && current.length > 0) {
      push();
      current = piece;
    } else {
      current = candidate;
    }
  }
  if (current.length > 0) push();
  return out.length > 0 ? out : [""];
}

/** Lay out plain text or a Markdown subset as a clean PDF using standard fonts. */
export async function buildTextPdf(source: string, options: TextPdfOptions = {}): Promise<TextPdfResult> {
  const pageWidth = options.pageWidth ?? 595.28;
  const pageHeight = options.pageHeight ?? 841.89;
  const margin = Math.min(96, Math.max(24, options.margin ?? 56));
  const fontSize = Math.min(20, Math.max(8, options.fontSize ?? 11));
  const doc = await PDFDocument.create();
  const fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    mono: await doc.embedFont(StandardFonts.Courier),
  };
  const dropped = new Set<string>();
  const sanitize = (font: PDFFont, text: string): string => {
    // Keep bullets and avoid dropping them (Helvetica WinAnsi includes the bullet).
    const result = sanitizeForStandardFont(font, text);
    for (const character of result.dropped) dropped.add(character);
    return result.text;
  };
  const styled: StyledLine[] =
    options.markdown === false
      ? source.replace(/\r\n?/g, "\n").split("\n").map((line) => ({ text: line, size: fontSize, bold: false, mono: false, indent: 0, spaceBefore: 0, color: rgb(0.09, 0.12, 0.11) }))
      : parseMarkdownLines(source, fontSize);

  let page: PDFPage = doc.addPage([pageWidth, pageHeight]);
  let cursor = pageHeight - margin;
  const bottom = margin;
  let pageCount = 1;
  let lineCount = 0;
  const textWidth = pageWidth - margin * 2;

  const newPage = () => {
    page = doc.addPage([pageWidth, pageHeight]);
    pageCount += 1;
    cursor = pageHeight - margin;
  };

  for (const line of styled) {
    if (line.rule) {
      if (cursor - 10 < bottom) newPage();
      cursor -= 8;
      page.drawLine({ start: { x: margin, y: cursor }, end: { x: pageWidth - margin, y: cursor }, thickness: 0.75, color: line.color });
      cursor -= 10;
      continue;
    }
    const font = line.mono ? fonts.mono : line.bold ? fonts.bold : fonts.regular;
    const cleanText = sanitize(font, line.text);
    if (cleanText.length === 0) {
      cursor -= line.size * 0.8;
      if (cursor < bottom) newPage();
      continue;
    }
    const leading = line.size * 1.42;
    const wrapped = wrapWords(cleanText, font, line.size, textWidth - line.indent);
    let first = true;
    for (const piece of wrapped) {
      const gapBefore = first ? line.spaceBefore * 0.5 : 0;
      // Keep a heading together with at least the first lines beneath it when possible.
      if (cursor - gapBefore - leading < bottom) newPage();
      else cursor -= gapBefore;
      cursor -= leading;
      page.drawText(piece, { x: margin + line.indent, y: cursor, size: line.size, font, color: line.color });
      lineCount += 1;
      first = false;
    }
  }
  if (options.title) doc.setTitle(options.title);
  doc.setProducer("All For One");
  doc.setCreator("All For One");
  const bytes = await savePdfDocument(doc);
  return { bytes, pages: pageCount, lines: lineCount, dropped: [...dropped].join("") };
}

/** Build a PDF by appending JPEG-encoded pages (used by HTML/image-to-PDF flows). */
export async function countPdfPages(bytes: Uint8Array): Promise<number> {
  try {
    const doc = await loadPdfDocument(bytes);
    return doc.getPageCount();
  } catch (error) {
    throw new Error(pdfErrorMessage(error), { cause: error });
  }
}
