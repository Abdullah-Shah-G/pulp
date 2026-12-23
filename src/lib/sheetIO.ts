import { decodeText, fileExtension, safeStem } from "./files";
import {
  detectDelimiter,
  formatCell,
  parseDelimited,
  rowsToTypedRows,
  sheetToStrings,
  trimSheet,
  type Delimiter,
  type SheetRow,
} from "./sheets";

/**
 * Browser-side spreadsheet I/O. The XLSX reader/writer are imported lazily so
 * they only load inside the document tools that need them, never in the app
 * shell. Everything here works on plain `string | number | boolean | null`
 * cell rows after parsing.
 */

export interface LoadedSheet {
  name: string;
  rows: SheetRow[];
}

export interface LoadedWorkbook {
  kind: "xlsx" | "text";
  sheets: LoadedSheet[];
}

export type SpreadsheetExtension = "xlsx" | "csv" | "tsv" | "txt" | "json" | "";

export function spreadsheetExtension(name: string): SpreadsheetExtension {
  const ext = fileExtension(name);
  if (ext === "xlsx" || ext === "csv" || ext === "tsv" || ext === "txt" || ext === "json") return ext;
  return "";
}

export function isTextSheetName(name: string): boolean {
  const ext = fileExtension(name);
  return ext === "csv" || ext === "tsv" || ext === "txt" || ext === "tab";
}

/** Parse delimited text (CSV/TSV) into trimmed rows of string cells. */
export function parseTextSheet(
  bytes: Uint8Array,
  name: string,
  delimiter?: Delimiter,
): { rows: SheetRow[]; delimiter: Delimiter } {
  const text = decodeText(bytes);
  const ext = fileExtension(name);
  const chosen = delimiter ?? (ext === "tsv" || ext === "tab" ? "\t" : detectDelimiter(text));
  const parsed = parseDelimited(text, chosen);
  const rows = trimSheet(parsed);
  return { rows, delimiter: chosen };
}

/** Read an .xlsx or delimited-text file into one or more sheets. */
export async function readWorkbook(name: string, bytes: Uint8Array): Promise<LoadedWorkbook> {
  if (isTextSheetName(name)) {
    const { rows } = parseTextSheet(bytes, name);
    return { kind: "text", sheets: [{ name: safeStem(name, "sheet"), rows }] };
  }
  if (fileExtension(name) !== "xlsx") {
    throw new Error("Only .xlsx, .csv and .tsv spreadsheets are supported. Re-save .xls or .ods as .xlsx first.");
  }
  const { default: readXlsxFile } = await import("read-excel-file/browser");
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const workbook = await readXlsxFile(new Blob([copy]));
  const sheets = workbook.map((sheet, index) => ({
    name: sheet.sheet || `Sheet ${index + 1}`,
    rows: trimSheet(sheetToStrings(sheet.data)),
  }));
  if (sheets.length === 0) throw new Error("That workbook has no sheets.");
  return { kind: "xlsx", sheets };
}

/** Excel forbids these characters in sheet names and caps them at 31 chars. */
function safeSheetName(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[[\\/?*:]/g, "-").replace(/]/g, "-").trim().slice(0, 31);
  return cleaned.length > 0 ? cleaned : fallback;
}

/** Best-effort column widths (in character units) from the cell contents. */
export function columnWidths(rows: SheetRow[], minimum = 8, maximum = 46): number[] {
  const widths: number[] = [];
  const sample = rows.slice(0, 200);
  for (const row of sample) {
    row.forEach((cell, index) => {
      const text = formatCell(cell);
      const longestLine = text.split(/\r?\n/).reduce((max, line) => Math.max(max, line.length), 0);
      widths[index] = Math.max(widths[index] ?? 0, longestLine + 2);
    });
  }
  return widths.map((width) => Math.max(minimum, Math.min(maximum, width)));
}

export interface WriteWorkbookOptions {
  /** Bold + tint the first row of every sheet (used for header rows). */
  headerRow?: boolean;
}

interface WriterCellStyle {
  fontWeight?: "bold";
  backgroundColor?: string;
  bottomBorderStyle?: "thin";
  bottomBorderColor?: string;
}

type WriterCell =
  | ({ value: string; type: StringConstructor } & WriterCellStyle)
  | ({ value: number; type: NumberConstructor } & WriterCellStyle)
  | ({ value: boolean; type: BooleanConstructor } & WriterCellStyle);

function styledCell(cell: string | number | boolean | null, header: boolean): WriterCell | null {
  if (cell === null) return null;
  const style: WriterCellStyle = header
    ? {
        fontWeight: "bold",
        backgroundColor: "#EEEBE1",
        bottomBorderStyle: "thin",
        bottomBorderColor: "#8F9B93",
      }
    : {};
  if (typeof cell === "number") return { value: cell, type: Number, ...style };
  if (typeof cell === "boolean") return { value: cell, type: Boolean, ...style };
  return { value: cell, type: String, ...style };
}

function toWriterRows(rows: SheetRow[], headerRow: boolean): Array<Array<WriterCell | null>> {
  return rows.map((row, rowIndex) =>
    row.map((cell) => styledCell(cell, headerRow && rowIndex === 0)),
  );
}

/** Build an .xlsx blob from one or more sheets. The writer loads on demand. */
export async function writeWorkbook(
  sheets: Array<{ name: string; rows: SheetRow[] }>,
  options: WriteWorkbookOptions = {},
): Promise<Blob> {
  if (sheets.length === 0) throw new Error("There are no sheets to write.");
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const headerRow = options.headerRow ?? true;
  const usedNames = new Set<string>();
  const prepared = sheets.map((sheet, index) => {
    let name = safeSheetName(sheet.name, `Sheet ${index + 1}`);
    let counter = 2;
    while (usedNames.has(name.toLowerCase())) {
      const suffix = ` (${counter})`;
      name = `${name.slice(0, 31 - suffix.length)}${suffix}`;
      counter += 1;
    }
    usedNames.add(name.toLowerCase());
    const rows = sheet.rows.length > 0 ? sheet.rows : [[null]];
    return {
      sheet: name,
      data: toWriterRows(rows, headerRow),
      columns: columnWidths(rows).map((width) => ({ width })),
      stickyRowsCount: headerRow ? 1 : 0,
    };
  });

  const result =
    prepared.length === 1
      ? writeXlsxFile(prepared[0]!.data, {
          sheet: prepared[0]!.sheet,
          columns: prepared[0]!.columns,
          stickyRowsCount: prepared[0]!.stickyRowsCount,
        })
      : writeXlsxFile(prepared);
  return result.toBlob();
}

/** Convenience for tools that want to type coercion a CSV-style table before writing. */
export function typedRows(rows: ReadonlyArray<ReadonlyArray<string>>, coerce: boolean): SheetRow[] {
  return coerce ? rowsToTypedRows(rows) : rows.map((row) => row.map((cell) => (cell === "" ? null : cell)));
}
