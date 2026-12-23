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
