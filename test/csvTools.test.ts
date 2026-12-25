import { describe, expect, it } from "vitest";
import {
  dedupeRows,
  dropColumns,
  dropEmptyRows,
  filterRows,
  normaliseRows,
  orderColumns,
  parseCsvTable,
  replaceInCells,
  sortRows,
  tableToCsv,
  toTypedSheet,
  trimCells,
} from "../src/lib/csvTools";

describe("parseCsvTable", () => {
  it("parses a comma table with a header and dedupes duplicate header names", () => {
    const table = parseCsvTable("Name,Age,Name\nAda,36,Lovelace\nGrace,45,Hopper\n", { useHeader: true });
    expect(table.delimiter).toBe(",");
    expect(table.headers).toEqual(["Name", "Age", "Name (2)"]);
    expect(table.rows).toEqual([
      ["Ada", "36", "Lovelace"],
      ["Grace", "45", "Hopper"],
    ]);
    expect(table.notes).toEqual([]);
  });

  it("detects tab and semicolon delimiters and honours an explicit one", () => {
    const tsv = parseCsvTable("a\tb\tc\n1\t2\t3", { useHeader: true });
    expect(tsv.delimiter).toBe("\t");
    expect(tsv.headers).toEqual(["a", "b", "c"]);
    const semi = parseCsvTable("a;b\n1;2\n3;4", { useHeader: false });
    expect(semi.delimiter).toBe(";");
    expect(semi.headers).toEqual(["Column 1", "Column 2"]);
    expect(semi.rows).toHaveLength(3);
    const explicit = parseCsvTable("a|b", { useHeader: true, delimiter: "," });
    expect(explicit.headers).toEqual(["a|b"]);
  });

  it("handles quoted fields, embedded newlines, escaped quotes and blank text", () => {
    const table = parseCsvTable('Name,Note\n"Lovelace, Ada","Said ""hello""\nnext line"\n', { useHeader: true });
    expect(table.rows[0]).toEqual(["Lovelace, Ada", 'Said "hello"\nnext line']);
    const empty = parseCsvTable("", { useHeader: true });
    expect(empty.headers).toEqual([]);
    expect(empty.notes[0]).toMatch(/empty/i);
  });

  it("notes ragged rows and generates column names when there is no header", () => {
    const table = parseCsvTable("a,b,c\n1,2\n3,4,5,6", { useHeader: true });
    expect(table.notes[0]).toMatch(/different numbers of columns \(2, 4\)/i);
    const headerless = parseCsvTable("x,y\n1,2,3", { useHeader: false });
    expect(headerless.headers).toEqual(["Column 1", "Column 2", "Column 3"]);
    expect(headerless.rows[0]).toEqual(["x", "y"]);
  });
});

describe("row transformations", () => {
  it("trims cells, optionally collapsing inner spaces", () => {
    expect(trimCells([[" a ", "b   c"], ["  ", "d"]])).toEqual([["a", "b   c"], ["", "d"]]);
    expect(trimCells([[" a ", "b   c"]], true)).toEqual([["a", "b c"]]);
  });

  it("drops empty rows and blank-only rows", () => {
    expect(dropEmptyRows([["a", "1"], ["", " "], ["b", "2"], []])).toEqual([["a", "1"], ["b", "2"]]);
  });

  it("dedupes identical rows and reports how many were removed", () => {
    const result = dedupeRows([["a", "1"], ["b", "2"], ["a", "1"], ["a", "1"]]);
    expect(result.rows).toEqual([["a", "1"], ["b", "2"]]);
    expect(result.removed).toBe(2);
  });

  it("drops and reorders columns, padding missing cells", () => {
    const headers = ["A", "B", "C"];
    const rows = [["1", "2", "3"], ["4"]];
    expect(dropColumns(headers, rows, [1])).toEqual({ headers: ["A", "C"], rows: [["1", "3"], ["4", ""]] });
    expect(orderColumns(headers, rows, [2, 0, 2, 99])).toEqual({ headers: ["C", "A", "B"], rows: [["3", "1", "2"], ["", "4", ""]] });
    expect(normaliseRows(rows, 3)).toEqual([["1", "2", "3"], ["4", "", ""]]);
  });

  it("sorts numbers numerically, strings naturally, and keeps blanks last in both directions", () => {
    const rows = [["b", "10"], ["", "2"], ["a", "2"], ["c", "1"], ["a", ""]];
    expect(sortRows(rows, 1, "asc").map((row) => row[1])).toEqual(["1", "2", "2", "10", ""]);
    expect(sortRows(rows, 1, "desc").map((row) => row[1])).toEqual(["10", "2", "2", "1", ""]);
    expect(sortRows(rows, 0, "asc").map((row) => row[0])).toEqual(["a", "a", "b", "c", ""]);
  });
});

describe("filterRows and replaceInCells", () => {
  const rows = [["Ada", "London"], ["Grace", "New York"], ["Alan", "London"]];

  it("filters by any column or a chosen column case-insensitively", () => {
    expect(filterRows(rows, { contains: "", column: "any" })).toHaveLength(3);
    expect(filterRows(rows, { contains: "london", column: "any" })).toEqual([["Ada", "London"], ["Alan", "London"]]);
    expect(filterRows(rows, { contains: "a", column: 0 })).toEqual([["Ada", "London"], ["Grace", "New York"], ["Alan", "London"]]);
    expect(filterRows(rows, { contains: "york", column: 1 })).toEqual([["Grace", "New York"]]);
  });

  it("replaces text case-insensitively or exactly, in whole cells or substrings", () => {
    const insensitive = replaceInCells([["London", "london bridge"]], "london", "LON", { matchCase: false, wholeCell: false });
    expect(insensitive.rows).toEqual([["LON", "LON bridge"]]);
    expect(insensitive.replacements).toBe(2);
    const whole = replaceInCells([["London", "London bridge"]], "London", "Paris", { matchCase: true, wholeCell: true });
    expect(whole.rows).toEqual([["Paris", "London bridge"]]);
    expect(whole.replacements).toBe(1);
    const caseSensitive = replaceInCells([["aa", "AA"]], "aa", "b", { matchCase: true, wholeCell: false });
    expect(caseSensitive.rows).toEqual([["b", "AA"]]);
    expect(replaceInCells(rows, "", "x", { matchCase: false, wholeCell: false }).replacements).toBe(0);
  });
});

describe("export helpers", () => {
  it("writes CSV/TSV with quoting and header options and the chosen line ending", () => {
    expect(tableToCsv(["Name", "Note"], [["Ada", 'a,b "c"']], ",", true)).toBe('Name,Note\nAda,"a,b ""c"""\n');
    expect(tableToCsv(["A", "B"], [["1", "2"]], "\t", false, "\r\n")).toBe("1\t2\r\n");
  });

  it("builds typed sheets for XLSX with numbers and booleans coerced and blanks as null", () => {
    const sheet = toTypedSheet(["Qty", "Label", "Flag"], [["12", "Box", "true"], ["", "Empty", "false"]], true);
    expect(sheet[0]).toEqual(["Qty", "Label", "Flag"]);
    expect(sheet[1]).toEqual([12, "Box", true]);
    expect(sheet[2]).toEqual([null, "Empty", false]);
    expect(toTypedSheet(["A"], [["1"]], false)).toEqual([[1]]);
  });
});
