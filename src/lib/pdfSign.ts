/**
 * Visual PDF signing helpers: place a signature image (drawn, typed or
 * uploaded) on selected pages and flatten it straight into the page content.
 * This is a visual signature, not a certificate-based digital signature.
 */

import { degrees, type PDFDocument, type PDFPage } from "pdf-lib";
import { loadPdfDocument, normaliseRotation, savePdfDocument } from "./pdf";

export interface SignaturePlacement {
  /** Left edge as a percentage (0–100) of the displayed page width. */
  xPct: number;
  /** Top edge as a percentage (0–100) of the displayed page height. */
  yPct: number;
  /** Signature width as a percentage (0–100) of the displayed page width. */
  widthPct: number;
  /** 0–1 opacity. */
  opacity: number;
}

export interface SignatureBox {
  /** Percentages for CSS-style placement on the displayed page. */
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/**
 * Compute the signature's on-page box (percent of the displayed page) from its
 * aspect ratio, keeping it inside the page bounds.
 */
export function signatureBox(
  pageWidthPt: number,
  pageHeightPt: number,
  imageWidth: number,
  imageHeight: number,
  placement: SignaturePlacement,
): SignatureBox {
  const safePageW = Math.max(1, pageWidthPt);
  const safePageH = Math.max(1, pageHeightPt);
  const aspect = imageWidth > 0 && imageHeight > 0 ? imageWidth / imageHeight : 3;
  const maxWidthPct = 95;
  const requestedWidthPct = clamp(placement.widthPct, 3, maxWidthPct, 25);
  // Height in percent of page height so the image keeps its aspect ratio.
  let widthPct = requestedWidthPct;
  let heightPct = ((widthPct / 100) * safePageW) / aspect / safePageH * 100;
  const maxHeightPct = 60;
  if (heightPct > maxHeightPct) {
    heightPct = maxHeightPct;
    widthPct = (heightPct / 100) * aspect * safePageH / safePageW * 100;
  }
  const leftPct = clamp(placement.xPct, 0, Math.max(0, 100 - widthPct), 5);
  const topPct = clamp(placement.yPct, 0, Math.max(0, 100 - heightPct), 60);
  return { leftPct, topPct, widthPct, heightPct };
}

/** Map a CSS-style box on the displayed page to a PDF rectangle (bottom-left origin). */
export function boxToPdfRect(
  box: SignatureBox,
  pageWidthPt: number,
  pageHeightPt: number,
): { x: number; y: number; width: number; height: number } {
  return {
    x: (box.leftPct / 100) * pageWidthPt,
    y: ((100 - box.topPct - box.heightPct) / 100) * pageHeightPt,
    width: (box.widthPct / 100) * pageWidthPt,
    height: (box.heightPct / 100) * pageHeightPt,
  };
}

export interface SignOptions extends SignaturePlacement {
  /** 1-based page numbers to sign. */
  pages: number[];
  /** PNG or JPEG bytes for the signature image. */
  imageBytes: Uint8Array;
  /** Optional caption drawn under the signature (standard font safe text is the caller's job). */
  caption?: string;
}

export interface SignResult {
  bytes: Uint8Array;
  signedPages: number[];
  notices: string[];
}

/**
 * Draw the signature image on each selected page and save the document.
 * Pages are handled in display orientation (an existing /Rotate is respected)
 * so the signature reads upright on rotated pages too.
 */
export async function signPdf(bytes: Uint8Array, options: SignOptions): Promise<SignResult> {
  if (options.pages.length === 0) throw new Error("Select at least one page to sign.");
  if (options.imageBytes.length === 0) throw new Error("Draw, type or upload a signature first.");
  const doc: PDFDocument = await loadPdfDocument(bytes);
  const total = doc.getPageCount();
  const pages = [...new Set(options.pages)].filter((page) => page >= 1 && page <= total).sort((a, b) => a - b);
  if (pages.length === 0) throw new Error("None of the selected pages exist in this PDF.");
  const isPng = options.imageBytes[0] === 0x89 && options.imageBytes[1] === 0x50;
  let image;
  try {
    image = isPng ? await doc.embedPng(options.imageBytes) : await doc.embedJpg(options.imageBytes);
  } catch (caught) {
    throw new Error("That signature image couldn't be read. Use a PNG or JPEG image.", { cause: caught });
  }
  const notices: string[] = [];
  const opacity = clamp(options.opacity, 0.1, 1, 1);

  for (const pageNumber of pages) {
    const page: PDFPage = doc.getPage(pageNumber - 1);
    const media = page.getMediaBox();
    const rotation = normaliseRotation(page.getRotation().angle);
    const swapped = rotation === 90 || rotation === 270;
    const displayWidth = swapped ? media.height : media.width;
    const displayHeight = swapped ? media.width : media.height;
    const box = signatureBox(displayWidth, displayHeight, image.width, image.height, options);
    // Place in displayed space, then convert to the page's unrotated coordinates.
    const left = (box.leftPct / 100) * displayWidth;
    const top = (box.topPct / 100) * displayHeight;
    const w = (box.widthPct / 100) * displayWidth;
    const h = (box.heightPct / 100) * displayHeight;

    // Displayed-space rectangle with a bottom-left origin in PDF points:
    // u0 = left, v0 = distance from the displayed bottom edge to the box bottom.
    const u0 = left;
    const v0 = displayHeight - top - h;
    // For clockwise /Rotate the displayed top-left (u0, v0 + h) is the image's
    // anchor corner. pdf-lib rotates the image counter-clockwise around its
    // bottom-left corner by -rotation, so solve for the bottom-left anchor that
    // lands that rotated rectangle exactly on the displayed box.
    let drawX = u0;
    let drawY = v0;
    if (rotation === 90) {
      // Rotated footprint: x ∈ [ax, ax + h], y ∈ [ay, ay + w]; need ax = v0, ay = u0.
      drawX = v0;
      drawY = u0;
    } else if (rotation === 180) {
      // Rotated footprint: x ∈ [ax - w, ax], y ∈ [ay - h, ay]; need ax = u0 + w, ay = v0 + h.
      drawX = u0 + w;
      drawY = v0 + h;
    } else if (rotation === 270) {
      // Rotated footprint: x ∈ [ax - h, ax], y ∈ [ay - w, ay]; need ax = u0 + h, ay = v0 + w.
      drawX = u0 + h;
      drawY = v0 + w;
    }
    page.drawImage(image, {
      x: drawX,
      y: drawY,
      width: w,
      height: h,
      opacity,
      rotate: degrees(-rotation),
    });
  }

  const out = await savePdfDocument(doc);
  if (doc.getForm().getFields().length > 0) {
    notices.push("This PDF has interactive form fields; the signature is drawn on top of the page and fields are untouched.");
  }
  notices.push("This is a visual signature flattened into the page content — not a certificate-based digital signature.");
  return { bytes: out, signedPages: pages, notices };
}
