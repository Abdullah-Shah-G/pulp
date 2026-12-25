/**
 * Small pure helpers for the PDF metadata editor and rotate/crop/resize pages
 * tool. Everything works on pdf-lib documents and plain numbers so it can be
 * tested in Node without a browser.
 */

import { PDFName, PDFNumber, PDFString, degrees, type PDFDocument, type PDFPage } from "pdf-lib";
import { normaliseRotation } from "./pdf";

export type PaperId = "a4" | "letter" | "legal" | "a3" | "a5" | "match";

export interface PaperSize {
  id: PaperId;
  label: string;
  /** Portrait width × height in PDF points (1/72 inch). */
  width: number;
  height: number;
}

export const PAPER_SIZES: PaperSize[] = [
  { id: "a4", label: "A4", width: 595.28, height: 841.89 },
  { id: "letter", label: "US Letter", width: 612, height: 792 },
  { id: "legal", label: "US Legal", width: 612, height: 1008 },
  { id: "a3", label: "A3", width: 841.89, height: 1190.55 },
  { id: "a5", label: "A5", width: 419.53, height: 595.28 },
  { id: "match", label: "Keep original", width: 0, height: 0 },
];

export function getPaper(id: PaperId): PaperSize {
  return PAPER_SIZES.find((paper) => paper.id === id) ?? PAPER_SIZES[0]!;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/* ------------------------------------------------------------------ */
/* Document metadata                                                   */
/* ------------------------------------------------------------------ */

export interface PdfMetadata {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
  language: string;
  /** ISO strings from the PDF date fields, or empty when absent. */
  created: string;
  modified: string;
  pageCount: number;
  /** True when the file has an encrypted dictionary (pdf-lib opens these only without a password). */
  hasInfo: boolean;
}

export type PdfMetadataEdit = Partial<Pick<PdfMetadata, "title" | "author" | "subject" | "keywords" | "creator" | "producer" | "language">>;

function readText(value: unknown): string {
  if (value === undefined || value === null) return "";
  try {
    const text = String(value);
    return text === "undefined" ? "" : text;
  } catch {
    return "";
  }
}

function readDate(value: Date | undefined): string {
  if (!value || Number.isNaN(value.getTime())) return "";
  return value.toISOString();
}

/** Read the metadata pdf-lib exposes plus the document language from the catalog. */
export function readPdfMetadata(doc: PDFDocument): PdfMetadata {
  let language = "";
  try {
    const lang = doc.catalog.lookup(PDFName.of("Lang"));
    if (lang) language = readText(lang.toString()).replace(/^\(|\)$/g, "");
  } catch {
    language = "";
  }
  const hasInfo = (() => {
    try {
      const info = doc.context.trailerInfo.Info;
      return !!info && !(info instanceof PDFName);
    } catch {
      return false;
    }
  })();
  return {
    title: readText(doc.getTitle()),
    author: readText(doc.getAuthor()),
    subject: readText(doc.getSubject()),
    keywords: readText(doc.getKeywords()),
    creator: readText(doc.getCreator()),
    producer: readText(doc.getProducer()),
    language,
    created: readDate(doc.getCreationDate()),
    modified: readDate(doc.getModificationDate()),
    pageCount: doc.getPageCount(),
    hasInfo,
  };
}

/** Split a comma/semicolon/newline keyword string into trimmed, unique tokens. */
export function parseKeywordList(input: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of input.split(/[,;\n]+/)) {
    const token = part.trim();
    if (!token) continue;
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(token);
  }
  return out;
}

/**
 * Apply edited metadata to a loaded document. Empty strings remove fields where
 * pdf-lib allows it; `language` sets the catalog /Lang entry and is removed when
 * blank. Metadata fields are written as UTF-16 strings by pdf-lib when needed.
 */
export function applyPdfMetadata(doc: PDFDocument, edit: PdfMetadataEdit): void {
  const trim = (value: string | undefined) => (value ?? "").trim();
  if (edit.title !== undefined) doc.setTitle(trim(edit.title));
  if (edit.author !== undefined) doc.setAuthor(trim(edit.author));
  if (edit.subject !== undefined) doc.setSubject(trim(edit.subject));
  if (edit.keywords !== undefined) doc.setKeywords(parseKeywordList(edit.keywords));
  if (edit.creator !== undefined) doc.setCreator(trim(edit.creator));
  if (edit.producer !== undefined) doc.setProducer(trim(edit.producer));
  if (edit.language !== undefined) {
    const language = trim(edit.language);
    if (language) doc.catalog.set(PDFName.of("Lang"), PDFString.of(language));
    else doc.catalog.delete(PDFName.of("Lang"));
  }
}

/** Read-only list of non-standard Info entries that All For One leaves untouched. */
export function extraInfoEntries(doc: PDFDocument): string[] {
  try {
    const ref = doc.context.trailerInfo.Info;
    if (!ref) return [];
    const info = doc.context.lookup(ref);
    if (!info || !("entries" in info)) return [];
    const known = new Set(["/Title", "/Author", "/Subject", "/Keywords", "/Creator", "/Producer", "/CreationDate", "/ModDate"]);
    return (info as { entries(): Array<[PDFName, unknown]> })
      .entries()
      .map(([key]) => key.asString())
      .filter((key) => !known.has(key));
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------------ */
/* Rotate / crop / resize pages                                        */
/* ------------------------------------------------------------------ */

export interface PageRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ScaleMode = "fit" | "stretch" | "none";

/**
 * Turn a percent crop (0–100 of the displayed page, measured from the
 * top-left) into a PDF rectangle in the page's own unrotated coordinates.
 * Works for 0/90/180/270 rotations.
 */
export function cropRectFromPercent(
  page: Pick<PDFPage, "getRotation" | "getMediaBox">,
  leftPct: number,
  topPct: number,
  rightPct: number,
  bottomPct: number,
): PageRect {
  const media = page.getMediaBox();
  const rotation = normaliseRotation(page.getRotation().angle);
  const displayWidth = rotation === 90 || rotation === 270 ? media.height : media.width;
  const displayHeight = rotation === 90 || rotation === 270 ? media.width : media.height;
  const l = (clamp(leftPct, 0, 95) / 100) * displayWidth;
  const r = (clamp(rightPct, 0, 95) / 100) * displayWidth;
  const t = (clamp(topPct, 0, 95) / 100) * displayHeight;
  const b = (clamp(bottomPct, 0, 95) / 100) * displayHeight;
  const u0 = l;
  const u1 = Math.max(u0 + 1, displayWidth - r);
  const v0 = b;
  const v1 = Math.max(v0 + 1, displayHeight - t);
  const keepW = u1 - u0;
  const keepH = v1 - v0;

  // Map the kept rectangle's corners from display space back to unrotated page space.
  const toPdf = (u: number, v: number): [number, number] => {
    if (rotation === 90) return [media.x + media.width - v, media.y + u];
    if (rotation === 180) return [media.x + media.width - u, media.y + media.height - v];
    if (rotation === 270) return [media.x + v, media.y + media.height - u];
    return [media.x + u, media.y + v];
  };
  const a = toPdf(u0, v0);
  const c = toPdf(u0 + keepW, v0);
  const d = toPdf(u0, v0 + keepH);
  const e = toPdf(u0 + keepW, v0 + keepH);
  const xs = [a[0], c[0], d[0], e[0]];
  const ys = [a[1], c[1], d[1], e[1]];
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(1, Math.max(...xs) - x), height: Math.max(1, Math.max(...ys) - y) };
}

/** Keep only the given region by setting the page's CropBox. Nothing is re-encoded. */
export function setPageCrop(page: PDFPage, rect: PageRect): void {
  page.setCropBox(rect.x, rect.y, rect.width, rect.height);
}

/** Clear any crop box so the whole media box is visible again. */
export function clearPageCrop(page: PDFPage): void {
  page.node.delete(PDFName.of("CropBox"));
}

export interface ResizePageOptions {
  paper: PaperId;
  /** Orientation of the output page; "auto" follows the source page's displayed shape. */
  orientation?: "auto" | "portrait" | "landscape";
  /** fit = letterbox and keep proportions; stretch = fill the new page exactly. */
  scale?: Exclude<ScaleMode, "none">;
  rotate?: 0 | 90 | 180 | 270;
  /** Also apply a percent crop (measured on the displayed page) before resizing. */
  crop?: { left: number; top: number; right: number; bottom: number } | null;
}

/** Remove the page boxes that would otherwise describe stale regions after a resize. */
function clearExtraBoxes(page: PDFPage): void {
  for (const key of ["CropBox", "BleedBox", "TrimBox", "ArtBox"]) page.node.delete(PDFName.of(key));
}

/**
 * Rotate, crop and/or resize one page.
 * - Rotation is added losslessly via /Rotate.
 * - A crop is baked into the page by trimming the MediaBox around the kept
 *   region and shifting the content, so later resizing works on the crop.
 * - Resizing scales the content stream and centres it (fit) or stretches it
 *   into the new MediaBox. Annotations are not scaled or moved.
 */
export function transformPdfPage(page: PDFPage, options: ResizePageOptions): void {
  const addTurn = normaliseRotation(options.rotate ?? 0);
  if (addTurn !== 0) {
    const current = normaliseRotation(page.getRotation().angle);
    page.setRotation(degrees((current + addTurn) % 360));
  }

  const paper = getPaper(options.paper);
  const wantsResize = options.paper !== "match" && paper.width > 0;
  // Rotate-only keeps the page boxes (including any existing CropBox) untouched.
  if (!options.crop && !wantsResize) return;

  // Normalise the page so its MediaBox starts at (0,0); all maths below assumes it.
  // Existing CropBox/BleedBox/TrimBox/ArtBox are dropped: the new crop or paper
  // size defines the visible page from here on.
  const originalMedia = page.getMediaBox();
  if (originalMedia.x !== 0 || originalMedia.y !== 0) {
    page.translateContent(-originalMedia.x, -originalMedia.y);
    page.setMediaBox(0, 0, originalMedia.width, originalMedia.height);
  }
  clearExtraBoxes(page);

  // Apply the crop in PDF space and bake it into the MediaBox.
  if (options.crop) {
    const rect = cropRectFromPercent(page, options.crop.left, options.crop.top, options.crop.right, options.crop.bottom);
    page.translateContent(-rect.x, -rect.y);
    page.setMediaBox(0, 0, rect.width, rect.height);
    clearExtraBoxes(page);
  }

  if (!wantsResize) return;

  const rotation = normaliseRotation(page.getRotation().angle);
  const swapped = rotation === 90 || rotation === 270;
  const mediaWidth = page.getWidth();
  const mediaHeight = page.getHeight();
  const currentWidth = swapped ? mediaHeight : mediaWidth;
  const currentHeight = swapped ? mediaWidth : mediaHeight;

  let targetWidth = paper.width;
  let targetHeight = paper.height;
  const wanted = options.orientation ?? "auto";
  const landscape = wanted === "landscape" || (wanted === "auto" && currentWidth > currentHeight);
  if (landscape) [targetWidth, targetHeight] = [paper.height, paper.width];

  const mode = options.scale ?? "fit";
  const fitScale = Math.min(targetWidth / currentWidth, targetHeight / currentHeight);
  const sx = mode === "fit" ? fitScale : targetWidth / currentWidth;
  const sy = mode === "fit" ? fitScale : targetHeight / currentHeight;

  // Centre the scaled content in displayed (post-rotation) space.
  const offsetU = (targetWidth - currentWidth * sx) / 2;
  const offsetV = (targetHeight - currentHeight * sy) / 2;

  // Convert the display-space scale + translate into the page's unrotated PDF
  // coordinate space. With d = (u, v) the clockwise display mapping is:
  //   R=0   d=(x, y)
  //   R=90  d=(y, w - x)
  //   R=180 d=(w - x, h - y)
  //   R=270 d=(h - y, w - x)
  // and d' = S*d + offset; inverting that gives p' = a*p + t below.
  let ax: number;
  let ay: number;
  let tx: number;
  let ty: number;
  if (rotation === 0) {
    ax = sx;
    ay = sy;
    tx = offsetU;
    ty = offsetV;
  } else if (rotation === 180) {
    ax = sx;
    ay = sy;
    tx = -offsetU;
    ty = -offsetV;
  } else if (rotation === 90) {
    ax = sy;
    ay = sx;
    tx = -offsetV;
    ty = offsetU;
  } else {
    ax = sy;
    ay = sx;
    tx = -offsetV;
    ty = -offsetU;
  }

  page.scaleContent(ax, ay);
  page.translateContent(tx, ty);
  const newMediaWidth = swapped ? targetHeight : targetWidth;
  const newMediaHeight = swapped ? targetWidth : targetHeight;
  page.setMediaBox(0, 0, newMediaWidth, newMediaHeight);
  clearExtraBoxes(page);
}

/** Convert points to millimetres for display. */
export function pointsToMm(points: number): number {
  return (points / 72) * 25.4;
}

/** Convert millimetres to points. */
export function mmToPoints(mm: number): number {
  return (mm / 25.4) * 72;
}

/** Set the page's /UserUnit (1 = 72 pt per inch) — only used by viewers for huge pages. */
export function setUserUnit(page: PDFPage, unit: number): void {
  if (!Number.isFinite(unit) || unit === 1) page.node.delete(PDFName.of("UserUnit"));
  else page.node.set(PDFName.of("UserUnit"), PDFNumber.of(unit));
}
