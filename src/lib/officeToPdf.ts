/**
 * Turn PowerPoint (.pptx), OpenDocument Presentation (.odp) and EPUB files —
 * all ZIP + XML/XHTML — into plain text that can be laid out as PDF with the
 * standard fonts. Pure logic: callers pass the unzipped entry map, so the
 * parsing and page/section ordering can be unit-tested in Node.
 *
 * Honest limits: PPTX/ODP geometry (positions, themes, images, charts,
 * animations) is not recreated — only the text on each slide, in shape order,
 * with the slide's notes when present. EPUBs are rendered as chapters in spine
 * order with headings, paragraphs and lists; DRM-protected files can't be
 * decrypted here, and CSS layout is not applied.
 */

import { strFromU8, unzipSync } from "fflate";
import { countPdfPages } from "./pdfConvert";

export type EntryMap = Record<string, Uint8Array>;

/** Guard PPTX/ODP/EPUB archives against zip bombs and pathological entry counts. */
export const MAX_OFFICE_ENTRIES = 4096;
export const MAX_OFFICE_EXTRACTED_BYTES = 200 * 1024 * 1024;

class OfficeArchiveLimitError extends Error {}

/** Throws a friendly error as soon as an archive crosses an extraction budget. */
export function assertOfficeArchiveBudget(entryCount: number, declaredBytes: number): void {
  if (entryCount > MAX_OFFICE_ENTRIES) {
    throw new OfficeArchiveLimitError(
      `This document contains more than ${MAX_OFFICE_ENTRIES.toLocaleString("en-GB")} files — too many to convert safely here.`,
    );
  }
  if (declaredBytes > MAX_OFFICE_EXTRACTED_BYTES) {
    throw new OfficeArchiveLimitError(
      "This document expands to more than 200 MB — too large to convert safely here.",
    );
  }
}

export interface OfficeToPdfOutcome {
  pages: number;
  slides: number;
  characters: number;
  dropped: string;
  title: string;
  /** True when the source was an OpenDocument/EPUB and geometry was approximated. */
  approximate: boolean;
}

/* ------------------------------------------------------------------ */
/* Tiny XML helpers (namespace-prefix tolerant, no DOM needed)         */
/* ------------------------------------------------------------------ */

function decodeXml(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => safeCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_match, dec: string) => safeCodePoint(Number.parseInt(dec, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function safeCodePoint(code: number): string {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return "";
  try {
    return String.fromCodePoint(code);
  } catch {
    return "";
  }
}

/** Strip the namespace prefix from an XML tag name (`p:sp` → `sp`). */
function localName(tag: string): string {
  const index = tag.indexOf(":");
  return index >= 0 ? tag.slice(index + 1) : tag;
}

const TAG_RE = /<(\/?)([A-Za-z0-9_.:-]+)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;

interface Span {
  inner: string;
  tag: string;
}

/**
 * Scan well-formed XML and return the inner content of every element whose
 * local tag name matches, in document order. Uses an explicit stack so nested
 * elements with the same name pair correctly.
 */
function scanElements(xml: string, wanted: string): Span[] {
  const out: Span[] = [];
  const stack: Array<{ tag: string; innerStart: number }> = [];
  TAG_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TAG_RE.exec(xml))) {
    const closing = match[1] === "/";
    const name = match[2]!;
    const attrs = match[3] ?? "";
    const selfClosing = attrs.trimEnd().endsWith("/");
    const local = localName(name);
    if (closing) {
      for (let index = stack.length - 1; index >= 0; index -= 1) {
        if (stack[index]!.tag === name) {
          const open = stack[index]!;
          stack.length = index;
          if (local === wanted) out.push({ tag: name, inner: xml.slice(open.innerStart, match.index) });
          break;
        }
      }
      continue;
    }
    if (selfClosing) {
      if (local === wanted) out.push({ tag: name, inner: "" });
      continue;
    }
    stack.push({ tag: name, innerStart: match.index + match[0].length });
  }
  return out;
}

/** Inner XML of every matching element, easy to iterate. */
function elements(xml: string, tag: string): string[] {
  return scanElements(xml, localName(tag)).map((span) => span.inner);
}

/** Opening tags of matching elements, with their attributes (self-closing included). */
function openingTags(xml: string, tag: string): string[] {
  const out: string[] = [];
  TAG_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TAG_RE.exec(xml))) {
    if (match[1] === "/") continue;
    if (localName(match[2]!) === localName(tag)) out.push(`<${match[2]}${match[3] ?? ""}>`);
  }
  return out;
}

function attr(tagText: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(tagText);
  if (!match) return null;
  return decodeXml(match[2] ?? match[3] ?? "");
}

function textOf(xml: string): string {
  return decodeXml(xml.replace(/<[^>]+>/g, ""));
}

function collapse(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/* ------------------------------------------------------------------ */
/* PPTX                                                                */
/* ------------------------------------------------------------------ */

export interface PptxSlideText {
  slide: number;
  title: string;
  lines: string[];
  notes: string[];
}

function pptxSlideFiles(entries: EntryMap): string[] {
  return Object.keys(entries)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = Number(/slide(\d+)\.xml$/i.exec(a)?.[1] ?? 0);
      const nb = Number(/slide(\d+)\.xml$/i.exec(b)?.[1] ?? 0);
      return na - nb;
    });
}

function pptxRelationships(entries: EntryMap, slideFile: string): Record<string, string> {
  const base = slideFile.replace(/slides\/([^/]+)$/i, "slides/_rels/$1.rels");
  const rels = entries[base];
  const map: Record<string, string> = {};
  if (!rels) return map;
  const xml = strFromU8(rels);
  for (const match of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(match[0], "Id");
    const target = attr(match[0], "Target");
    if (id && target) map[id] = target;
  }
  return map;
}

function pptxNotesFor(entries: EntryMap, rels: Record<string, string>): string[] {
  for (const target of Object.values(rels)) {
    if (!/notesSlide\d+\.xml$/i.test(target)) continue;
    const resolved = `ppt/${target.replace(/^\.\.\//, "").replace(/^\.\//, "")}`.replace(/^ppt\/ppt\//, "ppt/");
    const bytes = entries[resolved] ?? entries[`ppt/slides/${target.replace(/^\.\.\//, "")}`];
    if (!bytes) continue;
    const xml = strFromU8(bytes);
    const lines: string[] = [];
    for (const paragraph of elements(xml, "p")) {
      const text = collapse(elements(paragraph, "t").map((run) => textOf(run)).join(""));
      if (text) lines.push(text);
    }
    return lines;
  }
  return [];
}

/** Extract slide titles, body lines and notes from a PowerPoint entry map. */
export function extractPptx(entries: EntryMap): PptxSlideText[] {
  const slides: PptxSlideText[] = [];
  for (const match of pptxSlideFiles(entries).entries()) {
    const [index, file] = match;
    const xml = strFromU8(entries[file]!);
    const rels = pptxRelationships(entries, file);
    const lines: string[] = [];
    let title = "";
    // Each shape (p:sp) has its paragraphs (a:p) with runs (a:t).
    const shapeBodies = elements(xml, "sp");
    for (let shapeIndex = 0; shapeIndex < shapeBodies.length; shapeIndex += 1) {
      const shape = shapeBodies[shapeIndex]!;
      const paragraphs: string[] = [];
      for (const paragraph of elements(shape, "p")) {
        const runs = elements(paragraph, "t").map((run) => textOf(run)).join("");
        const text = collapse(runs);
        if (text) paragraphs.push(text);
      }
      if (paragraphs.length === 0) continue;
      // The placeholder type lives on the nested <p:ph type="title|ctrTitle"> element.
      const placeholder = /<[A-Za-z0-9_.-]*:?ph\b[^>]*>/i.exec(shape)?.[0] ?? "";
      const placeholderType = (attr(placeholder, "type") ?? "").toLowerCase();
      const isTitle = placeholderType === "title" || placeholderType === "ctrtitle";
      if (!title && isTitle && paragraphs[0]) {
        title = paragraphs[0];
        lines.push(...paragraphs.slice(1));
      } else {
        lines.push(...paragraphs);
      }
    }
    if (!title) title = lines[0] ?? "";
    const notes = pptxNotesFor(entries, rels);
    slides.push({ slide: index + 1, title, lines, notes });
  }
  return slides;
}

/** Render PPTX slides as one text block per slide (title, body, notes). */
export function pptxToStructuredText(entries: EntryMap): { text: string; slides: number; title: string } {
  const slides = extractPptx(entries);
  if (slides.length === 0) throw new Error("No slides were found in this PowerPoint file. Is it a .pptx (not the older .ppt)?");
  const blocks: string[] = [];
  for (const slide of slides) {
    const block: string[] = [`# ${slide.title || `Slide ${slide.slide}`}`];
    for (const line of slide.lines) block.push(line);
    if (slide.notes.length > 0) {
      block.push("", "Notes:", ...slide.notes);
    }
    blocks.push(block.join("\n"));
  }
  const title = slides[0]?.title || "Presentation";
  return { text: `${blocks.join("\n\n")}\n`, slides: slides.length, title };
}

/* ------------------------------------------------------------------ */
/* ODP                                                                 */
/* ------------------------------------------------------------------ */

/** Extract slide text from an OpenDocument Presentation entry map (content.xml). */
export function extractOdp(entries: EntryMap): PptxSlideText[] {
  const content = entries["content.xml"];
  if (!content || content.length === 0) throw new Error("This .odp file has no content.xml — it may be damaged or use a different format.");
  const xml = strFromU8(content);
  const slides: PptxSlideText[] = [];
  const pages = elements(xml, "page");
  pages.forEach((pageXml, index) => {
    const lines: string[] = [];
    let title = "";
    const frameTags = openingTags(pageXml, "frame");
    const frameBodies = elements(pageXml, "frame");
    for (let frameIndex = 0; frameIndex < frameBodies.length; frameIndex += 1) {
      const frame = frameBodies[frameIndex]!;
      // Line elements inside text boxes, plus plain paragraphs.
      const paragraphs: string[] = [];
      for (const paragraph of elements(frame, "p")) {
        // Treat <text:line> elements as spaces so wrapped lines read as one sentence.
        const joined = paragraph.replace(/<[A-Za-z0-9_.-]*:?line\b[^>]*>/gi, " ");
        const text = collapse(decodeXml(joined.replace(/<[^>]+>/g, "")));
        if (text) paragraphs.push(text);
      }
      if (paragraphs.length === 0) continue;
      const frameTag = frameTags[frameIndex] ?? "";
      const frameClass = (/class\s*=\s*["']([^"']*)["']/i.exec(frameTag)?.[1] ?? "").toLowerCase();
      if (frameClass === "title" && paragraphs[0]) {
        title = paragraphs[0];
        lines.push(...paragraphs.slice(1));
      } else {
        lines.push(...paragraphs);
      }
    }
    if (!title && lines.length > 0) title = lines[0];
    slides.push({ slide: index + 1, title, lines, notes: [] });
  });
  return slides;
}

export function odpToStructuredText(entries: EntryMap): { text: string; slides: number; title: string } {
  const slides = extractOdp(entries);
  if (slides.length === 0) throw new Error("No slides were found in this OpenDocument presentation.");
  const blocks = slides.map((slide) => [`# ${slide.title || `Slide ${slide.slide}`}`, ...slide.lines].join("\n"));
  return { text: `${blocks.join("\n\n")}\n`, slides: slides.length, title: slides[0]?.title || "Presentation" };
}

/* ------------------------------------------------------------------ */
/* EPUB                                                                */
/* ------------------------------------------------------------------ */

export interface EpubChapter {
  href: string;
  title: string;
  text: string;
}

function xhtmlToStructuredText(xhtml: string): string {
  const bodyMatch = /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(xhtml);
  let source = bodyMatch ? bodyMatch[1]! : xhtml;
  source = source
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, "");
  // Decode entities first so &lt;h1&gt; in text doesn't become a tag.
  const decoded = decodeXml(source);
  let text = decoded
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_match, level: string, inner: string) => `\n${"#".repeat(Math.min(4, Number(level)))} ${collapse(inner.replace(/<[^>]+>/g, " "))}\n`)
    .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_match, inner: string) => `\n> ${collapse(inner.replace(/<[^>]+>/g, " "))}\n`)
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_match, inner: string) => `\n- ${collapse(inner.replace(/<[^>]+>/g, " "))}`)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|header|footer|li|ul|ol|pre|blockquote|h[1-6]|tr)>/gi, "\n")
    .replace(/<(p|div|section|article|header|footer|tr|ul|ol|pre|blockquote)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  text = text
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text;
}

function epubTitleFromXhtml(xhtml: string): string {
  const heading = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(xhtml)?.[1];
  if (heading) {
    const text = collapse(decodeXml(heading.replace(/<[^>]+>/g, "")));
    if (text) return text;
  }
  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(xhtml)?.[1];
  return titleTag ? collapse(decodeXml(titleTag.replace(/<[^>]+>/g, ""))) : "";
}

function resolveZipPath(base: string, relative: string): string {
  const parts = base.split("/").filter(Boolean);
  for (const piece of relative.split("/")) {
    if (piece === "" || piece === ".") continue;
    if (piece === "..") parts.pop();
    else parts.push(piece);
  }
  return parts.join("/");
}

/** Extract EPUB chapters in spine order from an unzipped EPUB entry map. */
export function extractEpub(entries: EntryMap): { title: string; chapters: EpubChapter[] } {
  const container = entries["META-INF/container.xml"];
  let opfPath = "OEBPS/content.opf";
  if (container) {
    const xml = strFromU8(container);
    const match = /<rootfile\b[^>]*full-path\s*=\s*"([^"]+)"/i.exec(xml);
    if (match) opfPath = match[1]!;
  }
  const opfBytes = entries[opfPath] ?? Object.entries(entries).find(([name]) => name.toLowerCase().endsWith(".opf"))?.[1];
  if (!opfBytes) throw new Error("This EPUB has no package document (.opf) — it may be damaged or not a standard EPUB.");
  const opf = strFromU8(opfBytes);
  const baseDir = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/")) : "";
  const title = collapse(decodeXml((/<dc:title\b[^>]*>([\s\S]*?)<\/dc:title>/i.exec(opf)?.[1] ?? "EPUB").replace(/<[^>]+>/g, ""))) || "EPUB";
  const manifest = new Map<string, string>();
  for (const match of opf.matchAll(/<item\b[^>]*>/gi)) {
    const id = attr(match[0], "id");
    const href = attr(match[0], "href");
    if (id && href) manifest.set(id, resolveZipPath(baseDir, href));
  }
  const spine: string[] = [];
  for (const match of opf.matchAll(/<itemref\b[^>]*>/gi)) {
    const idref = attr(match[0], "idref");
    const href = idref ? manifest.get(idref) : undefined;
    if (href) spine.push(href);
  }
  // Fall back to every XHTML/HTML file in natural order if there is no spine.
  if (spine.length === 0) {
    for (const name of Object.keys(entries).sort()) {
      if (/\.(xhtml|html|htm)$/i.test(name) && !/(nav|toc)\.x?html?$/i.test(name)) spine.push(name);
    }
  }
  const chapters: EpubChapter[] = [];
  for (const href of spine) {
    const bytes = entries[href];
    if (!bytes) continue;
    const xhtml = strFromU8(bytes);
    const text = xhtmlToStructuredText(xhtml);
    if (!text) continue;
    chapters.push({ href, title: epubTitleFromXhtml(xhtml) || `Chapter ${chapters.length + 1}`, text });
  }
  if (chapters.length === 0) throw new Error("No readable chapters were found in this EPUB (its spine is empty or its XHTML files are missing). DRM-protected books can't be opened here.");
  return { title, chapters };
}

/** Render EPUB chapters as one structured Markdown-ish text block. */
export function epubToStructuredText(entries: EntryMap): { text: string; chapters: number; title: string } {
  const { title, chapters } = extractEpub(entries);
  const blocks = chapters.map((chapter) => {
    const body = chapter.text.trim();
    const firstLine = body.split("\n", 1)[0] ?? "";
    return /^#{1,4}\s/.test(firstLine) && collapse(firstLine.replace(/^#+\s*/, "")) === chapter.title ? body : `# ${chapter.title}\n\n${body}`;
  });
  return { text: `${blocks.join("\n\n")}\n`, chapters: chapters.length, title };
}

/* ------------------------------------------------------------------ */
/* High-level conversion (builds the real PDF with pdf-lib)            */
/* ------------------------------------------------------------------ */

export type OfficeKind = "pptx" | "odp" | "epub" | "auto";

/** Detect the office/ebook format from the filename extension. */
export function detectOfficeKind(fileName: string): OfficeKind {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".pptx")) return "pptx";
  if (lower.endsWith(".odp")) return "odp";
  if (lower.endsWith(".epub")) return "epub";
  return "auto";
}

function unzipEntries(bytes: Uint8Array): EntryMap {
  let entryCount = 0;
  let declaredBytes = 0;
  try {
    return unzipSync(bytes, {
      filter: (file) => {
        if (file.name.endsWith("/")) return false;
        entryCount += 1;
        declaredBytes += Math.max(0, file.originalSize || 0);
        assertOfficeArchiveBudget(entryCount, declaredBytes);
        return true;
      },
    });
  } catch (error) {
    if (error instanceof OfficeArchiveLimitError) throw error;
    throw new Error("This file isn't a valid ZIP-based document (PPTX, ODP and EPUB are ZIP archives). It may be damaged or password-protected.", {
      cause: error,
    });
  }
}

interface SlideInput {
  title: string;
  pages: number;
  structured: string;
  approximate: boolean;
}

function structuredFor(entries: EntryMap, kind: OfficeKind): SlideInput {
  if (kind === "pptx" || kind === "auto") {
    // An EPUB has META-INF/container.xml; ODP has mimetype openDocument.presentation.
    if (entries["META-INF/container.xml"]) {
      const epub = epubToStructuredText(entries);
      return { title: epub.title, pages: epub.chapters, structured: epub.text, approximate: true };
    }
    if (entries["mimetype"] && strFromU8(entries["mimetype"]).includes("opendocument.presentation")) {
      const odp = odpToStructuredText(entries);
      return { title: odp.title, pages: odp.slides, structured: odp.text, approximate: true };
    }
    const pptx = pptxToStructuredText(entries);
    return { title: pptx.title, pages: pptx.slides, structured: pptx.text, approximate: false };
  }
  if (kind === "odp") {
    const odp = odpToStructuredText(entries);
    return { title: odp.title, pages: odp.slides, structured: odp.text, approximate: true };
  }
  const epub = epubToStructuredText(entries);
  return { title: epub.title, pages: epub.chapters, structured: epub.text, approximate: true };
}

/**
 * Convert an office/ebook file to PDF using the text-PDF layout engine:
 * PPTX/ODP slides become headings + body lines (one section per slide),
 * EPUB chapters become headings + paragraphs in spine order. Returns the PDF
 * bytes plus an honest summary (slide/chapter count, dropped characters).
 */
export async function officeToPdf(bytes: Uint8Array, kind: OfficeKind, options: { fontSize?: number; pageSize?: "a4" | "letter" } = {}): Promise<{ pdf: Uint8Array; outcome: OfficeToPdfOutcome }> {
  const entries = unzipEntries(bytes);
  const input = structuredFor(entries, kind);
  const { buildTextPdf } = await import("./pdfConvert");
  const a4 = options.pageSize === "letter" ? { pageWidth: 612, pageHeight: 792 } : { pageWidth: 595.28, pageHeight: 841.89 };
  const built = await buildTextPdf(input.structured, { ...a4, margin: 48, fontSize: options.fontSize ?? 11, markdown: true, title: input.title });
  const pages = await countPdfPages(built.bytes);
  return {
    pdf: built.bytes,
    outcome: {
      pages,
      slides: input.pages,
      characters: input.structured.length,
      dropped: built.dropped,
      title: input.title,
      approximate: input.approximate,
    },
  };
}
