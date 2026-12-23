import { describe, expect, it } from "vitest";
import {
  columnWidths,
  isTextSheetName,
  parseTextSheet,
  readWorkbook,
  spreadsheetExtension,
  typedRows,
} from "../src/lib/sheetIO";

const encode = (text: string) => new TextEncoder().encode(text);

describe("spreadsheet names", () => {
  it("recognises spreadsheet extensions case-insensitively", () => {
    expect(spreadsheetExtension("Report.XLSX")).toBe("xlsx");
    expect(spreadsheetExtension("data.csv")).toBe("csv");
    expect(spreadsheetExtension("data.tsv")).toBe("tsv");
    expect(spreadsheetExtension("notes.txt")).toBe("txt");
    expect(spreadsheetExtension("data.json")).toBe("json");
    expect(spreadsheetExtension("data.xls")).toBe("");
    expect(spreadsheetExtension("data.ods")).toBe("");
  });

  it("treats csv, tsv, txt and tab files as delimited text", () => {
    expect(isTextSheetName("a.csv")).toBe(true);
    expect(isTextSheetName("a.TSV")).toBe(true);
    expect(isTextSheetName("a.tab")).toBe(true);
    expect(isTextSheetName("a.txt")).toBe(true);
    expect(isTextSheetName("a.json")).toBe(false);
    expect(isTextSheetName("a.xlsx")).toBe(false);
  });
});

describe("parseTextSheet", () => {
  it("parses CSV and detects the delimiter", () => {
    const result = parseTextSheet(encode("name,score\nAda,10\nGrace,12\n"), "scores.csv");
    expect(result.delimiter).toBe(",");
    expect(result.rows).toEqual([
      ["name", "score"],
      ["Ada", "10"],
      ["Grace", "12"],
    ]);
  });

  it("uses tabs for .tsv files even when commas are present", () => {
    const result = parseTextSheet(encode("name\tnote\nAda\t\"a, b\"\n"), "data.tsv");
    expect(result.delimiter).toBe("\t");
    expect(result.rows).toEqual([
      ["name", "note"],
      ["Ada", "a, b"],
    ]);
  });

  it("honours an explicit delimiter and drops trailing empty columns", () => {
    const result = parseTextSheet(encode("a;b;\n1;2;\n"), "data.txt", ";");
    expect(result.delimiter).toBe(";");
    expect(result.rows).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("handles a UTF-8 BOM and quoted newlines", () => {
    const text = "\uFEFFh1,h2\n\"line one\nline two\",ok\n";
    const result = parseTextSheet(encode(text), "bom.csv");
    expect(result.rows).toEqual([
      ["h1", "h2"],
      ["line one\nline two", "ok"],
    ]);
  });
});

describe("readWorkbook for text files", () => {
  it("wraps a parsed CSV in a one-sheet workbook named after the file", async () => {
    const workbook = await readWorkbook("Sales 2024.csv", encode("a,b\n1,2\n"));
    expect(workbook.kind).toBe("text");
    expect(workbook.sheets).toHaveLength(1);
    expect(workbook.sheets[0]!.name).toBe("Sales 2024");
    expect(workbook.sheets[0]!.rows).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("rejects unsupported spreadsheet formats with a clear message", async () => {
    await expect(readWorkbook("old.xls", new Uint8Array([1, 2, 3]))).rejects.toThrow(/Only \.xlsx, \.csv and \.tsv/);
    await expect(readWorkbook("data.ods", new Uint8Array([1, 2, 3]))).rejects.toThrow(/Re-save/);
  });
});

describe("columnWidths", () => {
  it("measures the widest cell plus padding and clamps to the range", () => {
    const widths = columnWidths([
      ["Name", "Description"],
      ["Ada", "x".repeat(80)],
      ["Grace", "short"],
    ]);
    expect(widths).toEqual([8, 46]); // min 8, max 46
  });

  it("uses the longest line inside multi-line cells and defaults", () => {
    expect(columnWidths([["one\nlonger line", "ab"]])).toEqual([13, 8]);
    expect(columnWidths([], 6, 20)).toEqual([]);
    expect(columnWidths([["1234567890"]], 6, 20)).toEqual([12]);
  });

  it("respects custom bounds", () => {
    expect(columnWidths([["a", "b"]], 3, 10)).toEqual([3, 3]);
    expect(columnWidths([["a very long cell value here"]], 3, 10)).toEqual([10]);
  });
});

describe("typedRows", () => {
  it("coerces cells when asked and turns blanks into null", () => {
    expect(typedRows([["1", "TRUE", "hello", ""]], true)).toEqual([[1, true, "hello", null]]);
    expect(typedRows([["1", "TRUE", "hello", ""]], false)).toEqual([["1", "TRUE", "hello", null]]);
  });
});
