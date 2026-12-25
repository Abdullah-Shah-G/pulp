/**
 * Helpers for turning positioned PDF text fragments (as produced by pdf.js
 * `getTextContent()`) into readable lines and rough tables. Pure functions so
 * they can be unit-tested without a browser.
 */

export interface PositionedText {
  text: string;
  /** Left edge in PDF points (1/72 inch), x grows to the right. */
  x: number;
  /** Baseline in PDF points, y grows upward from the bottom of the page. */
  y: number;
  /** Advance width in PDF points. */
  width: number;
  /** Approximate glyph height in PDF points. */
  height: number;
}

/** Pull the fragments that carry text out of pdf.js's raw item list. */
export function toPositionedText(
  items: ReadonlyArray<{ str?: string; transform?: number[]; width?: number; height?: number }>,
): PositionedText[] {
  const output: PositionedText[] = [];
  for (const item of items) {
    if (typeof item.str !== "string" || item.str.trim().length === 0) continue;
    const transform = item.transform;
    if (!Array.isArray(transform) || transform.length < 6) continue;
    output.push({
      text: item.str,
      x: Number(transform[4]) || 0,
      y: Number(transform[5]) || 0,
      width: Math.max(0, Number(item.width) || 0),
      height: Math.abs(Number(item.height) || Math.abs(Number(transform[3])) || 10),
    });
  }
  return output;
}

interface Line {
  y: number;
  height: number;
  items: PositionedText[];
}

function median(values: number[]): number {
  if (values.length === 0) return 10;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 10;
}

/** Group fragments whose baselines sit within a couple of points of each other. */
export function groupLines(items: PositionedText[]): PositionedText[][] {
  if (items.length === 0) return [];
  const lineHeight = median(items.map((item) => item.height));
  const tolerance = Math.max(2, lineHeight * 0.35);
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Line[] = [];
  for (const item of sorted) {
    // Lines are ordered top-to-bottom; look at recent lines for a matching baseline.
    let target: Line | undefined;
    for (let index = lines.length - 1; index >= Math.max(0, lines.length - 4); index -= 1) {
      const candidate = lines[index]!;
      if (Math.abs(candidate.y - item.y) <= tolerance) {
        target = candidate;
        break;
      }
    }
    if (target) {
      target.items.push(item);
      target.height = Math.max(target.height, item.height);
    } else {
      lines.push({ y: item.y, height: item.height, items: [item] });
    }
  }
  return lines
    .sort((a, b) => b.y - a.y)
    .map((line) => line.items.sort((a, b) => a.x - b.x));
}

function charWidth(item: PositionedText): number {
  return item.text.length > 0 ? item.width / item.text.length : item.height * 0.5;
}

/** Join fragments on one line, inserting a space wherever there is a visible gap. */
export function joinLine(items: PositionedText[]): string {
  let output = "";
  let previousEnd: number | null = null;
  let previous: PositionedText | null = null;
  for (const item of items) {
    const text = item.text;
    if (previous && previousEnd !== null) {
      const gap = item.x - previousEnd;
      const spaceWidth = Math.min(charWidth(previous), charWidth(item));
      const needsSpace =
        gap > Math.max(1, spaceWidth * 0.45) &&
        !/\s$/.test(output) &&
        !/^\s/.test(text);
      if (needsSpace) output += " ";
    }
    output += text;
    previous = item;
    previousEnd = item.x + item.width;
  }
  return output.replace(/[ \t]+/g, " ").trim();
}

/** Rebuild readable plain text, one string per visual line, top to bottom. */
/* ------------------------------------------------------------------ */
/* Markdown / Word / HTML outlines from positioned text                */
/* ------------------------------------------------------------------ */

export interface OutlineMarkdownOptions {
  /** Largest glyph height treated as body text; lines taller than this become headings. */
  headingThreshold?: number;
  /** Insert "---" page separators between pages. */
  pageBreaks?: boolean;
}

interface OutlineLine {
  text: string;
  height: number;
  /** Average x position of the items (left edge for indentation decisions). */
  x: number;
  /** Right edge of the last item. */
  right: number;
  /** Items on this line, for table reconstruction. */
  items: PositionedText[];
  /** Baseline y (PDF points, grows upward). */
  y: number;
}

function outlineLines(items: PositionedText[]): OutlineLine[] {
  const groups = groupLines(items);
  return groups.map((group) => {
    const sorted = [...group].sort((a, b) => a.x - b.x);
    const text = joinLine(sorted);
    const height = Math.max(...sorted.map((item) => item.height), 1);
    const x = Math.min(...sorted.map((item) => item.x));
    const right = Math.max(...sorted.map((item) => item.x + item.width));
    const y = Math.max(...sorted.map((item) => item.y));
    return { text, height, x, right, items: sorted, y };
  });
}

function looksLikeListItem(text: string): { ordered: boolean; marker: string } | null {
  if (/^\s*[-*•·▪◦]\s+/.test(text)) return { ordered: false, marker: "" };
  const ordered = /^\s*(\d{1,3})[.)]\s+/.exec(text);
  if (ordered) return { ordered: true, marker: ordered[1]! };
  return null;
}

function markdownTableFromItems(items: PositionedText[]): string[] | null {
  const table = itemsToTable(items);
  if (table.rows.length < 2 || table.columnCount < 2) return null;
  const clean = (cell: string | null | undefined): string => String(cell ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
  const rows = table.rows.filter((row) => row.some((cell) => cell.trim().length > 0));
  if (rows.length < 2) return null;
  const columnCount = Math.max(...rows.map((row) => row.length));
  const cellAt = (row: string[], index: number) => clean(row[index] ?? "");
  const header = `| ${Array.from({ length: columnCount }, (_, index) => cellAt(rows[0]!, index)).join(" | ")} |`;
  const divider = `| ${Array.from({ length: columnCount }, () => "---").join(" | ")} |`;
  const body = rows.slice(1).map((row) => `| ${Array.from({ length: columnCount }, (_, index) => cellAt(row, index)).join(" | ")} |`);
  return [header, divider, ...body];
}

function headingLevel(height: number, bodyHeight: number): number {
  const ratio = height / bodyHeight;
  if (ratio >= 2.1) return 1;
  if (ratio >= 1.65) return 2;
  if (ratio >= 1.28) return 3;
  return 4;
}

/** Convert one page's positioned text into Markdown using font size for headings and x-gaps for tables. */
export function pageToMarkdown(items: PositionedText[], options: OutlineMarkdownOptions = {}): string {
  const lines = outlineLines(items).filter((line) => line.text.length > 0);
  if (lines.length === 0) return "";
  const heights = lines.map((line) => line.height).sort((a, b) => a - b);
  const median = heights[Math.floor(heights.length / 2)] ?? 10;
  const bodyHeight = Math.max(options.headingThreshold ?? 0, median * 1.06);
  const out: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    // Table detection: consecutive multi-cell lines with similar vertical spacing between fragments.
    if (line.items.length >= 2) {
      const cluster: OutlineLine[] = [line];
      let next = index + 1;
      while (next < lines.length) {
        const candidate = lines[next]!;
        if (candidate.items.length < 2) break;
        const previous = cluster[cluster.length - 1]!;
        const verticalGap = previous.y - candidate.y;
        if (verticalGap <= 0 || verticalGap > Math.max(previous.height, candidate.height) * 2.6) break;
        const sameShape = Math.abs(candidate.items.length - previous.items.length) <= 1;
        const sameBands = Math.abs(candidate.x - line.x) < 30 && Math.abs(candidate.right - line.right) < 50;
        if (!sameShape || !sameBands) break;
        cluster.push(candidate);
        next += 1;
      }
      if (cluster.length >= 2) {
        const tableMarkdown = markdownTableFromItems(cluster.flatMap((entry) => entry.items));
        if (tableMarkdown) {
          out.push(tableMarkdown.join("\n"));
          index = next;
          continue;
        }
      }
    }
    if (line.height > bodyHeight * 1.22) {
      const level = headingLevel(line.height, bodyHeight);
      out.push(`${"#".repeat(level)} ${line.text.replace(/\s+/g, " ").trim()}`);
      index += 1;
      continue;
    }
    const bullet = looksLikeListItem(line.text);
    if (bullet) {
      const content = line.text.replace(/^\s*(?:[-*•·▪◦]|\d{1,3}[.)])\s+/, "").trim();
      out.push(bullet.ordered ? `1. ${content}` : `- ${content}`);
      index += 1;
      continue;
    }
    // Join consecutive body lines into a paragraph unless the previous line was a heading/list/table.
    const paragraph: string[] = [line.text.trim()];
    let cursor = index + 1;
    while (cursor < lines.length) {
      const probe = lines[cursor]!;
      if (probe.height > bodyHeight * 1.22 || looksLikeListItem(probe.text)) break;
      if (probe.items.length >= 2 && lines[cursor + 1]?.items.length >= 2) break;
      paragraph.push(probe.text.trim());
      cursor += 1;
    }
    out.push(paragraph.join(" ").replace(/\s+/g, " "));
    index = cursor;
  }
  return out.join("\n\n");
}

/** Convert every page to a Markdown document with heading levels, lists, tables and page breaks. */
export function pdfTextToMarkdown(pages: PositionedText[][], options: OutlineMarkdownOptions = {}): string {
  const parts: string[] = [];
  pages.forEach((items, pageIndex) => {
    const markdown = pageToMarkdown(items, options);
    if (markdown.length > 0) parts.push(markdown);
    if (options.pageBreaks !== false && pageIndex < pages.length - 1 && markdown.length > 0) parts.push("---");
  });
  return `${parts.join("\n\n").replace(/\n{3,}/g, "\n\n").trim()}\n`;
}

/* ------------------------------------------------------------------ */
/* DOCX writer (minimal OOXML) and PPTX writer (image slides) helpers  */
/* ------------------------------------------------------------------ */

export interface OutlineBlock {
  kind: "heading" | "paragraph" | "listItem";
  text: string;
  /** Heading level 1–4 when kind is heading. */
  level?: number;
  ordered?: boolean;
}

/** Turn positioned text lines into simple blocks for DOCX/HTML output. */
export function itemsToBlocks(items: PositionedText[]): OutlineBlock[] {
  const lines = outlineLines(items).filter((line) => line.text.length > 0);
  if (lines.length === 0) return [];
  const heights = lines.map((line) => line.height).sort((a, b) => a - b);
  const median = heights[Math.floor(heights.length / 2)] ?? 10;
  const bodyHeight = median * 1.06;
  const blocks: OutlineBlock[] = [];
  for (const line of lines) {
    const text = line.text.replace(/\s+/g, " ").trim();
    if (line.height > bodyHeight * 1.22) {
      blocks.push({ kind: "heading", text, level: headingLevel(line.height, bodyHeight) });
      continue;
    }
    const bullet = /^\s*[-*•·▪◦]\s+/.exec(line.text);
    const ordered = /^\s*\d{1,3}[.)]\s+/.exec(line.text);
    if (bullet || ordered) {
      blocks.push({ kind: "listItem", text: line.text.replace(/^\s*(?:[-*•·▪◦]|\d{1,3}[.)])\s+/, "").trim(), ordered: Boolean(ordered) });
      continue;
    }
    const previous = blocks[blocks.length - 1];
    if (previous && previous.kind === "paragraph" && Math.abs(line.x - (lines[0]?.x ?? line.x)) < 20) {
      // Merge wrapped lines into the previous paragraph when the spacing suggests a wrap.
      previous.text = `${previous.text} ${text}`;
    } else {
      blocks.push({ kind: "paragraph", text });
    }
  }
  return blocks;
}

export function itemsToLines(items: PositionedText[]): string[] {
  return groupLines(items)
    .map(joinLine)
    .filter((line) => line.length > 0);
}

export interface TableExtraction {
  rows: string[][];
  columnCount: number;
}

interface Cell {
  row: number;
  x: number;
  right: number;
  text: string;
}

interface Column {
  minX: number;
  maxRight: number;
}

function intervalGap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  return Math.max(0, bStart - aEnd, aStart - bEnd);
}

/**
 * How well a cell fits a column: horizontal overlap first, then how closely
 * either edge lines up with the column's left (text) or right (numbers) edge.
 */
function columnCost(cell: Cell, column: Column): number {
  const gap = intervalGap(cell.x, cell.right, column.minX, column.maxRight);
  const align = Math.min(Math.abs(cell.x - column.minX), Math.abs(cell.right - column.maxRight));
  return gap * 1000 + align;
}

/** Collapse the closest neighbouring cells until the row has `count` cells. */
function mergeCellsDown(cells: Cell[], count: number): Cell[] {
  const merged = cells.map((cell) => ({ ...cell }));
  while (merged.length > count) {
    let bestIndex = 1;
    let smallest = Infinity;
    for (let index = 1; index < merged.length; index += 1) {
      const gap = merged[index]!.x - merged[index - 1]!.right;
      if (gap < smallest) {
        smallest = gap;
        bestIndex = index;
      }
    }
    const previous = merged[bestIndex - 1]!;
    const next = merged[bestIndex]!;
    previous.text = `${previous.text}${next.x - previous.right > 0.5 ? " " : ""}${next.text}`;
    previous.right = Math.max(previous.right, next.right);
    merged.splice(bestIndex, 1);
  }
  return merged;
}

/**
 * Match the cells of a row with missing columns to the best-fitting, strictly
 * increasing set of columns (so left-to-right order is preserved).
 */
function assignToColumns(cells: Cell[], columns: Column[]): Array<{ cell: Cell; column: number }> {
  const rows = cells.length;
  const cols = columns.length;
  const best: number[][] = Array.from({ length: rows + 1 }, () => Array.from({ length: cols + 1 }, () => Infinity));
  const use: boolean[][] = Array.from({ length: rows + 1 }, () => Array.from({ length: cols + 1 }, () => false));
  for (let column = 0; column <= cols; column += 1) best[0]![column] = 0;
  for (let row = 1; row <= rows; row += 1) {
    for (let column = 1; column <= cols; column += 1) {
      const skip = best[row]![column - 1]!;
      const take = best[row - 1]![column - 1]! + columnCost(cells[row - 1]!, columns[column - 1]!);
      if (take <= skip) {
        best[row]![column] = take;
        use[row]![column] = true;
      } else {
        best[row]![column] = skip;
      }
    }
  }
  const assigned: Array<{ cell: Cell; column: number }> = [];
  let row = rows;
  let column = cols;
  while (row > 0 && column > 0) {
    if (use[row]![column]) {
      assigned.push({ cell: cells[row - 1]!, column: column - 1 });
      row -= 1;
      column -= 1;
    } else {
      column -= 1;
    }
  }
  return assigned.reverse();
}

/**
 * Heuristic table reconstruction: fragments on the same baseline become a row,
 * wide horizontal gaps start a new cell, and full rows vote on the column
 * layout. Incomplete rows are slotted into the best fit, which keeps right-
 * aligned numbers under their left-aligned headers and ignores prose lines
 * when measuring columns. Merged cells and multi-line cells still come out
 * approximately, so this is a careful beta.
 */
export function itemsToTable(items: PositionedText[]): TableExtraction {
  const lines = groupLines(items);
  if (lines.length === 0) return { rows: [], columnCount: 0 };

  const cellsByRow: Cell[][] = [];
  lines.forEach((line, rowIndex) => {
    const cells: Cell[] = [];
    for (const item of line) {
      const last = cells[cells.length - 1];
      if (last) {
        const gap = item.x - last.right;
        const threshold = Math.max(6, Math.min(item.height, line[0]!.height) * 0.9);
        if (gap < threshold) {
          last.text = `${last.text}${gap > Math.max(1, charWidth(item) * 0.4) ? " " : ""}${item.text}`;
          last.right = Math.max(last.right, item.x + item.width);
          continue;
        }
      }
      const cell: Cell = {
        row: rowIndex,
        x: item.x,
        right: item.x + Math.max(item.width, charWidth(item) * item.text.length),
        text: item.text,
      };
      cells.push(cell);
    }
    cellsByRow.push(cells);
  });

  const multiCellRows = cellsByRow.filter((cells) => cells.length >= 2);
  if (multiCellRows.length === 0) {
    const rows = cellsByRow
      .map((cells) => cells.map((cell) => cell.text.replace(/\s+/g, " ").trim()).join(" "))
      .filter((line) => line.length > 0)
      .map((line) => [line]);
    return { rows, columnCount: rows.length > 0 ? 1 : 0 };
  }

  // The most common cell count wins; on a tie prefer the wider layout.
  const counts = new Map<number, number>();
  for (const row of multiCellRows) counts.set(row.length, (counts.get(row.length) ?? 0) + 1);
  let columnCount = 2;
  let bestFrequency = -1;
  for (const [count, frequency] of counts) {
    if (frequency > bestFrequency || (frequency === bestFrequency && count > columnCount)) {
      columnCount = count;
      bestFrequency = frequency;
    }
  }

  // Column extents come from complete rows only, so a full-width title cannot
  // swallow every column to its right.
  const fullRows = multiCellRows.filter((row) => row.length === columnCount);
  const columns: Column[] = Array.from({ length: columnCount }, (_, index) => {
    let minX = Infinity;
    let maxRight = -Infinity;
    for (const row of fullRows) {
      const cell = row[index]!;
      minX = Math.min(minX, cell.x);
      maxRight = Math.max(maxRight, cell.right);
    }
    return { minX, maxRight };
  });

  const grid: string[][] = lines.map(() => Array.from({ length: columnCount }, () => ""));
  const put = (rowIndex: number, columnIndex: number, text: string) => {
    const current = grid[rowIndex]![columnIndex]!;
    grid[rowIndex]![columnIndex] = current.length > 0 ? `${current} ${text}` : text;
  };
  cellsByRow.forEach((cells, rowIndex) => {
    if (cells.length === 0) return;
    const fitted = cells.length > columnCount ? mergeCellsDown(cells, columnCount) : cells;
    if (fitted.length === columnCount) {
      fitted.forEach((cell, index) => put(rowIndex, index, cell.text));
      return;
    }
    for (const { cell, column } of assignToColumns(fitted, columns)) {
      put(rowIndex, column, cell.text);
    }
  });

  const rows = grid
    .map((row) => row.map((value) => value.replace(/\s+/g, " ").trim()))
    .filter((row) => row.some((value) => value.length > 0));
  // Drop columns that ended up completely empty.
  const usedColumns: number[] = [];
  for (let column = 0; column < columnCount; column += 1) {
    if (rows.some((row) => (row[column] ?? "").length > 0)) usedColumns.push(column);
  }
  const trimmed = rows.map((row) => usedColumns.map((column) => row[column] ?? ""));
  return { rows: trimmed, columnCount: usedColumns.length };
}
