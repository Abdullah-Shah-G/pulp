/**
 * Pure helpers for the CSV viewer & cleaner: a small query/filter helper and
 * the ordered row transformations (trim, dedupe, drop columns, sort, find and
 * replace) used by the browser tool. No DOM, fully unit-tested.
 */

import { coerceCell, detectDelimiter, formatCell, parseDelimited, toCsv, type Delimiter, type SheetRow } from "./sheets";

export interface CsvTableOptions {
  /** Header row to use; when false, the first row is just data and columns are named Column A, B, ... */
  useHeader: boolean;
  /** Delimiter for parsing when not auto-detected. */
  delimiter?: Delimiter;
  /** Coerce numeric/boolean cells to typed values when sorting and exporting to XLSX. */
  coerce?: boolean;
}

export interface CsvTable {
  /** Header labels (unique for export, original text for display). */
  headers: string[];
  /** Data rows as string cells (may be shorter/longer than headers). */
  rows: string[][];
  delimiter: Delimiter;
  /** Non-fatal parsing notes (e.g. inconsistent column counts). */
  notes: string[];
}

function uniqueHeaders(raw: string[]): string[] {
  const used = new Map<string, number>();
  return raw.map((value, index) => {
    const base = value.trim() || `Column ${index + 1}`;
    const count = (used.get(base.toLowerCase()) ?? 0) + 1;
    used.set(base.toLowerCase(), count);
    return count === 1 ? base : `${base} (${count})`;
  });
}

/** Parse CSV/TSV text into a header row and string data rows. */
export function parseCsvTable(text: string, options: CsvTableOptions): CsvTable {
  const delimiter = options.delimiter ?? detectDelimiter(text);
  const parsed = parseDelimited(text, delimiter);
  const notes: string[] = [];
  if (parsed.length === 0) {
    return { headers: [], rows: [], delimiter, notes: ["That text is empty."] };
  }
  let headers: string[];
  let rows: string[][];
  if (options.useHeader) {
    headers = uniqueHeaders(parsed[0]!);
    rows = parsed.slice(1).map((row) => row.slice());
  } else {
    const width = parsed.reduce((max, row) => Math.max(max, row.length), 0);
    headers = Array.from({ length: width }, (_, index) => `Column ${index + 1}`);
    rows = parsed.map((row) => row.slice());
  }
  const widths = new Set(rows.map((row) => row.length));
  if (widths.size > 1) {
    notes.push(
      `Rows have different numbers of columns (${[...widths].sort((a, b) => a - b).join(", ")}). Missing cells are treated as empty when exporting.`,
    );
  }
  return { headers, rows, delimiter, notes };
}

/** Pad every row to the header width with empty cells and drop extra cells. */
export function normaliseRows(rows: ReadonlyArray<ReadonlyArray<string>>, width: number): string[][] {
  return rows.map((row) => Array.from({ length: width }, (_, index) => row[index] ?? ""));
}

/** Drop leading/trailing spaces in every cell (optionally collapse inner runs of spaces). */
export function trimCells(rows: ReadonlyArray<ReadonlyArray<string>>, collapseSpaces = false): string[][] {
  return rows.map((row) =>
    row.map((cell) => {
      const trimmed = cell.trim();
      return collapseSpaces ? trimmed.replace(/[ \t]+/g, " ") : trimmed;
    }),
  );
}

/** Remove blank rows (rows where every cell is empty after trimming). */
export function dropEmptyRows(rows: ReadonlyArray<ReadonlyArray<string>>): string[][] {
  return rows.filter((row) => row.some((cell) => cell.trim().length > 0)).map((row) => row.slice());
}

/** Remove rows that are exact duplicates of an earlier row. */
export function dedupeRows(rows: ReadonlyArray<ReadonlyArray<string>>): { rows: string[][]; removed: number } {
  const seen = new Set<string>();
  const out: string[][] = [];
  let removed = 0;
  for (const row of rows) {
    const key = JSON.stringify(row);
    if (seen.has(key)) {
      removed += 1;
      continue;
    }
    seen.add(key);
    out.push(row.slice());
  }
  return { rows: out, removed };
}

/** Remove columns by index; returns the remaining headers and rows. */
export function dropColumns(headers: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>, dropIndices: Iterable<number>): { headers: string[]; rows: string[][] } {
  const drop = new Set(dropIndices);
  const keep = headers.map((_, index) => index).filter((index) => !drop.has(index));
  return {
    headers: keep.map((index) => headers[index]!),
    rows: rows.map((row) => keep.map((index) => row[index] ?? "")),
  };
}

/** Reorder columns by index list (must include every remaining column once). */
export function orderColumns(headers: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>, order: number[]): { headers: string[]; rows: string[][] } {
  const valid = order.filter((index) => index >= 0 && index < headers.length);
  const seen = new Set<number>();
  const unique: number[] = [];
  for (const index of valid) {
    if (seen.has(index)) continue;
    seen.add(index);
    unique.push(index);
  }
  for (let index = 0; index < headers.length; index += 1) {
    if (!seen.has(index)) unique.push(index);
  }
  return {
    headers: unique.map((index) => headers[index]!),
    rows: rows.map((row) => unique.map((index) => row[index] ?? "")),
  };
}

export type SortDirection = "asc" | "desc";

function compareCells(a: string, b: string): number {
  const ca = coerceCell(a);
  const cb = coerceCell(b);
  if (typeof ca === "number" && typeof cb === "number") return ca - cb;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

/** Sort rows by one column; empty cells always sort last regardless of direction. */
export function sortRows(rows: ReadonlyArray<ReadonlyArray<string>>, column: number, direction: SortDirection): string[][] {
  const sign = direction === "desc" ? -1 : 1;
  return rows
    .map((row, index) => ({ row: row.slice(), index }))
    .sort((left, right) => {
      const a = left.row[column] ?? "";
      const b = right.row[column] ?? "";
      const aEmpty = a.trim() === "";
      const bEmpty = b.trim() === "";
      if (aEmpty && bEmpty) return left.index - right.index;
      if (aEmpty) return 1;
      if (bEmpty) return -1;
      const compared = compareCells(a, b) * sign;
      return compared !== 0 ? compared : left.index - right.index;
    })
    .map((entry) => entry.row);
}

export interface FilterOptions {
  /** Only rows where any cell (case-insensitive) contains this text. Empty shows all rows. */
  contains: string;
  /** Column index to filter on, or "any" to search every cell. */
  column: number | "any";
}

export function filterRows(rows: ReadonlyArray<ReadonlyArray<string>>, options: FilterOptions): string[][] {
  const needle = options.contains.trim().toLowerCase();
  if (!needle) return rows.map((row) => row.slice());
  return rows
    .filter((row) => {
      if (options.column === "any") return row.some((cell) => cell.toLowerCase().includes(needle));
      return (row[options.column] ?? "").toLowerCase().includes(needle);
    })
    .map((row) => row.slice());
}

/** Find and replace text in every cell. */
export function replaceInCells(
  rows: ReadonlyArray<ReadonlyArray<string>>,
  find: string,
  replacement: string,
  options: { matchCase: boolean; wholeCell: boolean },
): { rows: string[][]; replacements: number } {
  if (find.length === 0) return { rows: rows.map((row) => row.slice()), replacements: 0 };
  let count = 0;
  const needle = options.matchCase ? find : find.toLowerCase();
  const out = rows.map((row) =>
    row.map((cell) => {
      if (options.wholeCell) {
        const hit = (options.matchCase ? cell : cell.toLowerCase()) === needle;
        if (hit) {
          count += 1;
          return replacement;
        }
        return cell;
      }
      const haystack = options.matchCase ? cell : cell.toLowerCase();
      if (!haystack.includes(needle)) return cell;
      let result = "";
      let from = 0;
      while (true) {
        const at = haystack.indexOf(needle, from);
        if (at < 0) break;
        result += cell.slice(from, at) + replacement;
        from = at + needle.length;
        count += 1;
      }
      return result + cell.slice(from);
    }),
  );
  return { rows: out, replacements: count };
}

/** Serialise a table back to CSV/TSV text with the chosen delimiter and optional header. */
export function tableToCsv(headers: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>, delimiter: Delimiter, includeHeader: boolean, lineEnding: "\r\n" | "\n" = "\n"): string {
  const matrix: string[][] = [];
  if (includeHeader) matrix.push(headers.map((header) => formatCell(header)));
  for (const row of rows) matrix.push(row.map((cell) => formatCell(cell)));
  const text = toCsv(matrix, delimiter);
  // toCsv already emits CRLF row endings; normalise to the requested ending.
  return lineEnding === "\r\n" ? text : text.replace(/\r\n/g, "\n");
}

/** Convert the cleaned table to a typed SheetRow matrix for XLSX export. */
export function toTypedSheet(headers: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>, includeHeader: boolean): SheetRow[] {
  const out: SheetRow[] = [];
  if (includeHeader) out.push(headers.map((header) => header));
  for (const row of rows) out.push(row.map((cell) => (cell.trim() === "" ? null : coerceCell(cell))));
  return out;
}
