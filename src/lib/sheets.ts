/**
 * Pure spreadsheet helpers shared by the document tools: delimited-text
 * parsing/writing, JSON conversion and light type coercion. No XLSX code here
 * so everything in this module runs in plain Node for unit tests.
 */

export type SheetCell = string | number | boolean | null;
export type SheetRow = SheetCell[];
export type Delimiter = "," | ";" | "\t";

const DELIMITERS: Delimiter[] = [",", ";", "\t"];

/** Guess whether a text table is comma-, semicolon- or tab-separated. */
export function detectDelimiter(text: string): Delimiter {
  let best: Delimiter = ",";
  let bestScore = -1;
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/).filter((line) => line.trim().length > 0).slice(0, 8);
  for (const delimiter of DELIMITERS) {
    let score = 0;
    for (const line of lines) {
      let quoted = false;
      for (const character of line) {
        if (character === '"') quoted = !quoted;
        else if (character === delimiter && !quoted) score += 1;
      }
    }
    // Tab wins ties because it is almost never used accidentally in prose.
    if (score > bestScore || (score === bestScore && delimiter === "\t" && score > 0)) {
      best = delimiter;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Parse CSV/TSV text into rows of strings. Handles quoted fields, escaped
 * quotes ("") and newlines inside quotes. A final trailing newline does not
 * create an extra empty row. Throws on an unterminated quote.
 */
export function parseDelimited(text: string, delimiter?: Delimiter): string[][] {
  const source = text.replace(/^\uFEFF/, "");
  const delim = delimiter ?? detectDelimiter(source);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let index = 0;

  const endField = () => {
    row.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };

  while (index < source.length) {
    const character = source[index]!;
    if (inQuotes) {
      if (character === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        index += 1;
        continue;
      }
      field += character;
      index += 1;
      continue;
    }
    if (character === '"' && field.length === 0) {
      inQuotes = true;
      index += 1;
      continue;
    }
    if (character === delim) {
      endField();
      index += 1;
      continue;
    }
    if (character === "\r" || character === "\n") {
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      endRow();
      index += 1;
      continue;
    }
    field += character;
    index += 1;
  }

  if (inQuotes) {
    throw new Error("A quoted value is never closed — check the quotation marks in the file.");
  }
  if (field.length > 0 || row.length > 0) endRow();

  // Drop trailing rows that contain nothing at all (e.g. blank lines at the end).
  while (rows.length > 0 && rows[rows.length - 1]!.every((cell) => cell.trim() === "")) {
    rows.pop();
  }
  return rows;
}

/** Date → "YYYY-MM-DD" (or full ISO when it carries a time of day). */
export function formatDateCell(date: Date): string {
  if (Number.isNaN(date.getTime())) return "";
  const iso = date.toISOString();
  return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso;
}

/** Display/copy text for any cell value. */
export function formatCell(value: SheetCell | Date | undefined): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return formatDateCell(value);
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  return value;
}

function csvEscape(value: SheetCell, delimiter: string): string {
  const text = formatCell(value);
  const needsQuotes =
    text.includes('"') || text.includes(delimiter) || /[\r\n]/.test(text) || /^\s|\s$/.test(text);
  return needsQuotes ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Serialise rows to CSV (or TSV) with RFC-4180-style quoting. */
export function toCsv(rows: ReadonlyArray<ReadonlyArray<SheetCell>>, delimiter: Delimiter = ","): string {
  return rows.map((row) => row.map((cell) => csvEscape(cell, delimiter)).join(delimiter) + "\r\n").join("");
}

/** Remove trailing all-empty rows and trailing all-empty columns. */
export function trimSheet(rows: ReadonlyArray<ReadonlyArray<SheetCell>>): SheetRow[] {
  const copy: SheetRow[] = rows.map((row) => [...row]);
  while (copy.length > 0 && copy[copy.length - 1]!.every((cell) => cell === null || cell === "")) copy.pop();
  let width = copy.reduce((max, row) => Math.max(max, row.length), 0);
  while (width > 0 && copy.every((row) => { const cell = row[width - 1]; return cell === null || cell === undefined || cell === ""; })) {
    width -= 1;
  }
  return copy.map((row) => {
    const next = row.slice(0, width);
    while (next.length < width) next.push(null);
    return next;
  });
}

/** Convert a sheet (which may include Date cells from XLSX) to plain strings. */
export function sheetToStrings(rows: ReadonlyArray<ReadonlyArray<SheetCell | Date>>): string[][] {
  return rows.map((row) => row.map((cell) => formatCell(cell)));
}

/** Turn "1" into a number and "TRUE" into a boolean while leaving IDs and text alone. */
export function coerceCell(text: string): SheetCell {
  if (text === "") return null;
  if (text !== text.trim()) return text;
  if (/^(true|false)$/i.test(text)) return text.toLowerCase() === "true";
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text)) {
    const digits = text.replace(/^-/, "").replace(".", "");
    // Long ID-like numbers would lose precision as a float, so keep them as text.
    if (digits.replace(/^0+(?=\d)/, "").length <= 15) {
      const value = Number(text);
      if (Number.isFinite(value)) return value;
    }
  }
  return text;
}

/** CSV text rows → typed cells for XLSX output. */
export function rowsToTypedRows(rows: ReadonlyArray<ReadonlyArray<string>>): SheetRow[] {
  return rows.map((row) => row.map((cell) => coerceCell(cell)));
}

/** Make header names unique and non-empty so JSON keys never collide. */
export function makeUniqueHeaders(headers: ReadonlyArray<string>): string[] {
  const used = new Set<string>();
  return headers.map((raw, index) => {
    const base = raw.trim().length > 0 ? raw.trim() : `Column ${index + 1}`;
    let name = base;
    let counter = 2;
    while (used.has(name)) {
      name = `${base}_${counter}`;
      counter += 1;
    }
    used.add(name);
    return name;
  });
}

/**
 * Rows → pretty JSON. With `useHeader`, the first row supplies object keys and
 * the rest become objects; otherwise the JSON is an array of arrays.
 */
export function rowsToJson(rows: ReadonlyArray<ReadonlyArray<SheetCell>>, useHeader: boolean): string {
  const trimmed = trimSheet(rows);
  if (trimmed.length === 0) throw new Error("There are no rows to convert.");
  let result: unknown;
  if (useHeader) {
    const headers = makeUniqueHeaders(trimmed[0]!.map((cell) => formatCell(cell)));
    const objects: Array<Record<string, SheetCell>> = [];
    for (const row of trimmed.slice(1)) {
      const entry: Record<string, SheetCell> = {};
      let hasValue = false;
      headers.forEach((header, index) => {
        const cell = row[index] ?? null;
        if (cell !== null && cell !== "") hasValue = true;
        entry[header] = cell;
      });
      if (hasValue) objects.push(entry);
    }
    result = objects;
  } else {
    result = trimmed;
  }
  return `${JSON.stringify(result, null, 2)}\n`;
}

function normaliseJsonValue(value: unknown): SheetCell {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  return JSON.stringify(value);
}

export interface JsonSheet {
  rows: SheetRow[];
  /** True when the first row holds generated keys rather than original data. */
  header: boolean;
}

/** Parse JSON text into rows: arrays of objects become a header + rows, arrays of arrays pass through. */
export function jsonToSheet(text: string): JsonSheet {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`That isn't valid JSON: ${error instanceof Error ? error.message : "parse error"}`, {
      cause: error,
    });
  }
  const source = typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? [parsed] : parsed;
  if (!Array.isArray(source)) {
    throw new Error("JSON must be an array of objects, an array of arrays, or one object.");
  }
  if (source.length === 0) throw new Error("The JSON array is empty — there is nothing to convert.");

  const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

  if (source.every(isPlainObject)) {
    const headers: string[] = [];
    for (const entry of source) {
      for (const key of Object.keys(entry)) if (!headers.includes(key)) headers.push(key);
    }
    const rows: SheetRow[] = [headers];
    for (const entry of source) {
      rows.push(headers.map((key) => normaliseJsonValue(entry[key])));
    }
    return { rows, header: true };
  }

  if (source.some((entry) => Array.isArray(entry))) {
    const rows = source.map((entry) => (Array.isArray(entry) ? entry.map(normaliseJsonValue) : [normaliseJsonValue(entry)]));
    const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
    for (const row of rows) while (row.length < width) row.push(null);
    return { rows, header: false };
  }

  return { rows: source.map((entry) => [normaliseJsonValue(entry)]), header: false };
}

/** Column number (0-based) → spreadsheet letters: 0 → A, 25 → Z, 26 → AA. */
export function columnName(index: number): string {
  let value = index + 1;
  let name = "";
  while (value > 0) {
    const remainder = (value - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
}
