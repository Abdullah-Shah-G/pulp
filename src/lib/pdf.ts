import {
  EncryptedPDFError,
  PDFDocument,
  StandardFonts,
  degrees,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";

export const PDF_MIME = "application/pdf";

export const STANDARD_FONTS = {
  sans: StandardFonts.Helvetica,
  sansBold: StandardFonts.HelveticaBold,
  serif: StandardFonts.TimesRoman,
  serifBold: StandardFonts.TimesRomanBold,
  mono: StandardFonts.Courier,
  monoBold: StandardFonts.CourierBold,
} as const;

export type PdfFontKey = keyof typeof STANDARD_FONTS;

/** Turn a thrown value into a sentence that makes sense to a person. */
export function pdfErrorMessage(error: unknown): string {
  if (error instanceof EncryptedPDFError) {
    return "This PDF is password-protected. Remove the password first, then try again.";
  }
  const raw = error instanceof Error ? error.message : String(error ?? "");
  const lower = raw.toLowerCase();
  if (lower.includes("encrypt") || lower.includes("password")) {
    return "This PDF is password-protected. Remove the password first, then try again.";
  }
  if (lower.includes("no pdf header") || lower.includes("failed to parse") || lower.includes("invalid pdf")) {
    return "That file doesn't look like a valid PDF — it may be damaged or not a PDF at all.";
  }
  if (lower.includes("out of memory") || lower.includes("allocation")) {
    return "This PDF is too large for the browser's memory. Try splitting it into smaller files first.";
  }
  return raw.trim().length > 0 ? `Couldn't process this PDF: ${raw}` : "Couldn't process this PDF.";
}

/** Load a PDF with pdf-lib and translate library errors into friendly ones. */
export async function loadPdfDocument(bytes: Uint8Array): Promise<PDFDocument> {
  if (bytes.length === 0) throw new Error("That file is empty.");
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    throw new Error(pdfErrorMessage(error), { cause: error });
  }
}

/** Serialise a document, translating errors into friendly ones. */
export async function savePdfDocument(doc: PDFDocument): Promise<Uint8Array> {
  try {
    return await doc.save();
  } catch (error) {
    throw new Error(pdfErrorMessage(error), { cause: error });
  }
}

/** Count pages without keeping the document around. */
export async function pdfPageCount(bytes: Uint8Array): Promise<number> {
  const doc = await loadPdfDocument(bytes);
  return doc.getPageCount();
}

export interface SanitizedText {
  text: string;
  /** Characters the standard font cannot draw (removed from `text`). */
  dropped: string;
}

/**
 * pdf-lib's standard fonts are WinAnsi-encoded, so they can't draw emoji, CJK
 * or other non-Latin characters. Strip those (and line breaks, which drawText
 * rejects) and report what was left out so the tool can be honest about it.
 */
export function sanitizeForStandardFont(font: PDFFont, text: string): SanitizedText {
  const allowed = new Set(font.getCharacterSet());
  let output = "";
  const dropped = new Set<string>();
  for (const character of text.replace(/[\r\n\t]+/g, " ")) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (codePoint >= 32 && allowed.has(codePoint)) {
      output += character;
    } else if (!/\s/.test(character)) {
      dropped.add(character);
    }
  }
  return { text: output.trim(), dropped: [...dropped].join("") };
}

/** "#ff5a36" → pdf-lib RGB. Falls back to black for malformed input. */
export function hexToRgb(hex: string): ReturnType<typeof rgb> {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return rgb(0, 0, 0);
  const value = Number.parseInt(match[1]!, 16);
  return rgb(((value >> 16) & 0xff) / 255, ((value >> 8) & 0xff) / 255, (value & 0xff) / 255);
}

/** Normalise any multiple of 90° into 0, 90, 180 or 270. */
export function normaliseRotation(angle: number): 0 | 90 | 180 | 270 {
  const wrapped = ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
  return wrapped as 0 | 90 | 180 | 270;
}

export interface VisualPage {
  /** Width as the page is displayed (after /Rotate is applied). */
  width: number;
  /** Height as the page is displayed. */
  height: number;
  rotation: 0 | 90 | 180 | 270;
}

/** Page size in display orientation, taking the page's /Rotate into account. */
export function visualPage(page: PDFPage): VisualPage {
  const { width, height } = page.getSize();
  const rotation = normaliseRotation(page.getRotation().angle);
  return rotation === 90 || rotation === 270
    ? { width: height, height: width, rotation }
    : { width, height, rotation };
}

/**
 * Convert a point in display space (u from the left, v from the bottom, after
 * the page's /Rotate is applied) into the page's unrotated PDF coordinates.
 */
export function visualToPdfPoint(
  page: PDFPage,
  u: number,
  v: number,
): { x: number; y: number } {
  const size = page.getSize();
  const rotation = normaliseRotation(page.getRotation().angle);
  if (rotation === 90) return { x: size.width - v, y: u };
  if (rotation === 180) return { x: size.width - u, y: v };
  if (rotation === 270) return { x: v, y: size.height - u };
  return { x: u, y: v };
}

export interface VisualTextOptions {
  /** Horizontal anchor in display space: left edge, centre, or right edge. */
  anchor: "left" | "center" | "right";
  /** u position of the anchor, measured from the display's left edge. */
  u: number;
  /** v position of the text baseline, measured from the display's bottom edge. */
  v: number;
  /** Extra counter-clockwise rotation in display space (0 = upright). */
  angle?: number;
  size: number;
  color?: ReturnType<typeof rgb>;
  opacity?: number;
}

/**
 * Draw text upright on a page regardless of its /Rotate, anchored in display
 * coordinates. Used for watermarks and page numbers so rotated pages still
 * read the right way up.
 */
export function drawVisualText(page: PDFPage, font: PDFFont, text: string, options: VisualTextOptions): void {
  const { rotation } = visualPage(page);
  const width = font.widthOfTextAtSize(text, options.size);
  const anchorOffset = options.anchor === "center" ? width / 2 : options.anchor === "right" ? width : 0;
  const angle = ((options.angle ?? 0) * Math.PI) / 180;
  // Start of the baseline so that the text's midpoint / edge lands on (u, v).
  const u = options.u - Math.cos(angle) * anchorOffset;
  const v = options.v - Math.sin(angle) * anchorOffset;
  const point = visualToPdfPoint(page, u, v);
  page.drawText(text, {
    x: point.x,
    y: point.y,
    size: options.size,
    font,
    color: options.color ?? rgb(0, 0, 0),
    opacity: options.opacity ?? 1,
    rotate: degrees((rotation + (options.angle ?? 0)) % 360),
  });
}
