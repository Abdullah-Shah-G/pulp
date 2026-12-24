import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

const INK = rgb(0.09, 0.12, 0.11);
const MUTE = rgb(0.36, 0.4, 0.38);
const FLAME = rgb(1, 0.35, 0.21);
const RULE = rgb(0.78, 0.8, 0.78);

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current.length > 0 ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) > maxWidth && current.length > 0) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

function drawParagraph(
  page: PDFPage,
  text: string,
  font: PDFFont,
  size: number,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
): number {
  let cursor = y;
  for (const line of wrap(text, font, size, maxWidth)) {
    page.drawText(line, { x, y: cursor, size, font, color: INK });
    cursor -= lineHeight;
  }
  return cursor;
}

/** A one-page cover sheet, handy as a second file for trying Merge PDF. */
export async function createSampleCoverPdf(): Promise<File> {
  const doc = await PDFDocument.create();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595.28, 841.89]);
  page.drawRectangle({ x: 0, y: 0, width: 595.28, height: 841.89, color: INK });
  page.drawRectangle({ x: 48, y: 470, width: 120, height: 120, borderColor: FLAME, borderWidth: 26 });
  page.drawRectangle({ x: 88, y: 510, width: 40, height: 40, color: rgb(0.96, 0.95, 0.9) });
  page.drawText("Field notes", { x: 48, y: 390, size: 42, font: bold, color: rgb(0.96, 0.95, 0.9) });
  page.drawText("Cover sheet · merge me with the report", {
    x: 48,
    y: 356,
    size: 13,
    font: regular,
    color: rgb(0.69, 0.72, 0.69),
  });
  const bytes = await doc.save();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy], "allforone-cover-sheet.pdf", { type: "application/pdf", lastModified: Date.now() });
}

/**
 * Build a small, genuine PDF in the browser for visitors who want to try the
 * PDF tools without handing over a real document: four pages with headings,
 * prose, a ruled table and a landscape chart page.
 */
export async function createSamplePdf(): Promise<File> {
  const doc = await PDFDocument.create();
  doc.setTitle("All For One Tool sample field report");
  doc.setAuthor("All For One Tool");
  doc.setSubject("Sample PDF for trying All For One Tool's PDF tools");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  // ---- Page 1: cover + prose -------------------------------------------
  const page1 = doc.addPage([595.28, 841.89]);
  page1.drawRectangle({ x: 0, y: 799, width: 595.28, height: 43, color: INK });
  page1.drawText("ALL FOR ONE TOOL PRESS  /  SAMPLE DOCUMENT", { x: 48, y: 815, size: 10, font: bold, color: rgb(0.96, 0.95, 0.9) });
  page1.drawText("Quarterly Field Report", { x: 48, y: 700, size: 34, font: bold, color: INK });
  page1.drawRectangle({ x: 48, y: 676, width: 64, height: 4, color: FLAME });
  page1.drawText("Spring season  ·  Prepared for the trail crew  ·  4 pages", {
    x: 48,
    y: 646,
    size: 11,
    font: regular,
    color: MUTE,
  });

  let y = drawParagraph(
    page1,
    "This sample document was generated inside your browser so you can try All For One Tool's PDF tools without uploading a real file. It contains scrolling text, a table and a landscape chart page, which makes it useful for splitting, merging, stamping and converting.",
    regular,
    12,
    48,
    604,
    499.28,
    19,
  );
  y -= 14;
  y = drawParagraph(
    page1,
    "Sales held steady across all four regions this quarter. The north team sold the most units, while the east team brought in the highest revenue thanks to two large camp stove orders. Stock levels for the rain shell remain tight heading into summer.",
    regular,
    12,
    48,
    y,
    499.28,
    19,
  );
  y -= 18;
  page1.drawText("Highlights", { x: 48, y, size: 15, font: bold, color: INK });
  y -= 24;
  for (const line of [
    "Trail cameras sold out twice and were restocked within a week.",
    "Wool socks stayed the most popular item under $30.",
    "Two new stockists joined the west region pilot.",
    "The south region kiosk moves to a larger pitch next month.",
  ]) {
    page1.drawCircle({ x: 54, y: y + 4, size: 2.2, color: FLAME });
    y = drawParagraph(page1, line, regular, 11.5, 66, y, 470, 18) - 6;
  }
  y -= 16;
  page1.drawText("Prepared by the field operations team", {
    x: 48,
    y,
    size: 10.5,
    font: regular,
    color: MUTE,
  });
  page1.drawText("Page 1", { x: 515, y: 36, size: 9.5, font: regular, color: MUTE });

  // ---- Page 2: table ---------------------------------------------------
  const page2 = doc.addPage([595.28, 841.89]);
  page2.drawText("Sales by region", { x: 48, y: 760, size: 22, font: bold, color: INK });
  page2.drawText("Units sold and revenue for the spring window, in US dollars.", {
    x: 48,
    y: 738,
    size: 11,
    font: regular,
    color: MUTE,
  });

  const columns = [48, 250, 360, 470, 547.28]; // right edge of the last column
  const rows: string[][] = [
    ["Item", "Region", "Units", "Revenue"],
    ["Trail camera", "North", "14", "2380"],
    ["Field notebook", "North", "52", "780"],
    ["Wool socks", "South", "31", "620"],
    ["Camp stove", "East", "9", "1845"],
    ["Water filter", "West", "23", "1265"],
    ["Rain shell", "East", "17", "2975"],
    ["Headlamp", "South", "40", "1120"],
    ["Map set", "West", "12", "264"],
  ];
  let tableY = 704;
  const rowHeight = 30;
  rows.forEach((row, rowIndex) => {
    const isHeader = rowIndex === 0;
    if (isHeader) {
      page2.drawRectangle({ x: 48, y: tableY - 8, width: 499.28, height: rowHeight, color: rgb(0.93, 0.92, 0.88) });
    }
    row.forEach((cell, columnIndex) => {
      const x = columns[columnIndex]! + 8;
      const size = 10.5;
      const textWidth = (isHeader ? bold : regular).widthOfTextAtSize(cell, size);
      // Numbers are right-aligned like a real spreadsheet column.
      const drawX = columnIndex >= 2 && !isHeader ? columns[columnIndex + 1]! - 8 - textWidth : x;
      page2.drawText(cell, {
        x: drawX,
        y: tableY,
        size,
        font: isHeader ? bold : regular,
        color: INK,
      });
    });
    page2.drawLine({
      start: { x: 48, y: tableY - 8 },
      end: { x: 547.28, y: tableY - 8 },
      thickness: 0.75,
      color: RULE,
    });
    tableY -= rowHeight;
  });
  page2.drawText("Table 1 — Regional sales, spring season. Figures are unaudited.", {
    x: 48,
    y: tableY - 10,
    size: 10,
    font: regular,
    color: MUTE,
  });

  // ---- Page 3: landscape chart ----------------------------------------
  const page3 = doc.addPage([841.89, 595.28]);
  page3.drawText("Appendix A — Revenue chart", { x: 48, y: 520, size: 22, font: bold, color: INK });
  const bars: Array<[string, number]> = [
    ["North", 3160],
    ["South", 1740],
    ["East", 4820],
    ["West", 1529],
  ];
  const chartBottom = 140;
  const maxBarHeight = 280;
  bars.forEach(([label, value], index) => {
    const x = 80 + index * 180;
    const height = (value / 5000) * maxBarHeight;
    page3.drawRectangle({
      x,
      y: chartBottom,
      width: 90,
      height,
      color: index === 2 ? FLAME : rgb(0.16, 0.22, 0.2),
    });
    page3.drawText(`$${value.toLocaleString("en-US")}`, { x, y: chartBottom + height + 8, size: 11, font: bold, color: INK });
    page3.drawText(label, { x, y: chartBottom - 20, size: 11, font: regular, color: INK });
  });
  page3.drawLine({
    start: { x: 60, y: chartBottom },
    end: { x: 790, y: chartBottom },
    thickness: 1,
    color: INK,
  });
  page3.drawText("Revenue by region — the East region leads on revenue despite fewer units.", {
    x: 48,
    y: 64,
    size: 10.5,
    font: regular,
    color: MUTE,
  });

  // ---- Page 4: notes ---------------------------------------------------
  const page4 = doc.addPage([595.28, 841.89]);
  page4.drawText("Notes & next steps", { x: 48, y: 760, size: 22, font: bold, color: INK });
  let notesY = drawParagraph(
    page4,
    "Restock the trail camera before the summer holiday weekend and ask the supplier about a bulk price for the rain shell. The west region pilot ends in August; results will be reviewed together with the south kiosk move.",
    regular,
    12,
    48,
    694,
    499.28,
    19,
  );
  notesY -= 18;
  drawParagraph(
    page4,
    "This is the last page of the sample document. Try watermarking every page, adding page numbers, or splitting the file into single pages.",
    regular,
    12,
    48,
    notesY,
    499.28,
    19,
  );
  page4.drawText("Page 4", { x: 515, y: 36, size: 9.5, font: regular, color: MUTE });

  const bytes = await doc.save();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy], "allforone-sample-report.pdf", { type: "application/pdf", lastModified: Date.now() });
}
