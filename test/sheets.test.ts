import { describe, expect, it } from "vitest";
import {
  coerceCell,
  columnName,
  detectDelimiter,
  formatCell,
  formatDateCell,
  jsonToSheet,
  makeUniqueHeaders,
  parseDelimited,
  rowsToJson,
  rowsToTypedRows,
  sheetToStrings,
  toCsv,
  trimSheet,
} from "../src/lib/sheets";

describe("detectDelimiter", () => {
  it("recognises commas, semicolons and tabs", () => {
    expect(detectDelimiter("a,b,c\n1,2,3")).toBe(",");
    expect(detectDelimiter("a;b;c\n1;2;3")).toBe(";");
    expect(detectDelimiter("a\tb\tc\n1\t2\t3")).toBe("\t");
  });

  it("ignores delimiters inside quotes and prefers tab on a tie", () => {
    expect(detectDelimiter('"a,b,c";"d,e,f"\n1;2')).toBe(";");
    expect(detectDelimiter('name\ttitle\nAda\t"Engineer, lead"')).toBe("\t");
  });

  it("defaults to comma when there is nothing to go on", () => {
    expect(detectDelimiter("")).toBe(",");
    expect(detectDelimiter("single column\nvalues")).toBe(",");
  });
});

describe("parseDelimited", () => {
  it("parses simple CSV including CRLF and a trailing newline", () => {
    expect(parseDelimited("a,b\r\n1,2\r\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(parseDelimited("a,b\n1,2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("handles quoted fields, escaped quotes and embedded newlines", () => {
    const csv = 'name,note\n"Ada","said ""hello"""\n"multi\nline",plain';
    expect(parseDelimited(csv)).toEqual([
      ["name", "note"],
      ["Ada", 'said "hello"'],
      ["multi\nline", "plain"],
    ]);
  });

  it("strips a UTF-8 BOM and drops trailing blank rows", () => {
    expect(parseDelimited("\uFEFFa,b\n1,2\n\n,,\n\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(parseDelimited("\uFEFFa,b\n1,2\n,\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    // Blank rows in the middle are kept.
    expect(parseDelimited("a\n\nb")).toEqual([["a"], [""], ["b"]]);
  });

  it("supports an explicit delimiter", () => {
    expect(parseDelimited("a;b,c;d", ";")).toEqual([["a", "b,c", "d"]]);
    expect(parseDelimited("a\tb\tc", "\t")).toEqual([["a", "b", "c"]]);
  });

  it("keeps empty cells and preserves leading zeros as text", () => {
    expect(parseDelimited("a,,c\n,2,")).toEqual([
      ["a", "", "c"],
      ["", "2", ""],
    ]);
    expect(parseDelimited("id\n007")).toEqual([["id"], ["007"]]);
  });

  it("rejects an unterminated quote", () => {
    expect(() => parseDelimited('a,"never closed\n1,2')).toThrow(/never closed/i);
  });

  it("treats a lone quote inside an unquoted field as a literal", () => {
    expect(parseDelimited('a"b,c')).toEqual([['a"b', "c"]]);
  });
});

describe("cell formatting", () => {
  it("formats dates as date-only when midnight UTC, otherwise ISO", () => {
    expect(formatDateCell(new Date(Date.UTC(2024, 1, 29)))).toBe("2024-02-29");
    expect(formatDateCell(new Date(Date.UTC(2024, 1, 29, 13, 45, 0)))).toBe("2024-02-29T13:45:00.000Z");
    expect(formatDateCell(new Date("not a date"))).toBe("");
  });

  it("formats all cell value types", () => {
    expect(formatCell(null)).toBe("");
    expect(formatCell(undefined)).toBe("");
    expect(formatCell(true)).toBe("TRUE");
    expect(formatCell(false)).toBe("FALSE");
    expect(formatCell(12.5)).toBe("12.5");
    expect(formatCell(Number.NaN)).toBe("");
    expect(formatCell("text")).toBe("text");
    expect(formatCell(new Date(Date.UTC(2024, 0, 1)))).toBe("2024-01-01");
  });

  it("converts a sheet to strings", () => {
    expect(sheetToStrings([[1, true, null, new Date(Date.UTC(2024, 0, 2))]])).toEqual([["1", "TRUE", "", "2024-01-02"]]);
  });
});

describe("toCsv", () => {
  it("writes CRLF rows and quotes only when needed", () => {
    expect(toCsv([["name", "note"], ["Ada", "hello, world"], ["Bob", 'say "hi"']])).toBe(
      'name,note\r\nAda,"hello, world"\r\nBob,"say ""hi"""\r\n',
    );
  });

  it("quotes leading/trailing whitespace and embedded newlines", () => {
    expect(toCsv([[" padded ", "line\nbreak", ""]])).toBe('" padded ","line\nbreak",\r\n');
  });

  it("uses the requested delimiter", () => {
    expect(toCsv([["a", "b;c"]], ";")).toBe("a;\"b;c\"\r\n");
    expect(toCsv([["a", "b\tc"]], "\t")).toBe("a\t\"b\tc\"\r\n");
  });

  it("round-trips through parseDelimited", () => {
    const rows = [
      ["name", "note"],
      ["Ada", 'said "hello", twice'],
      ["multi", "line\nbreak"],
      ["x", null],
    ];
    const expected = [
      ["name", "note"],
      ["Ada", 'said "hello", twice'],
      ["multi", "line\nbreak"],
      ["x", ""],
    ];
    expect(parseDelimited(toCsv(rows))).toEqual(expected);
  });
});

describe("trimSheet", () => {
  it("drops trailing empty rows and columns and pads rows to equal width", () => {
    expect(
      trimSheet([
        ["a", "b", "", null],
        ["1", null, "", ""],
        [null, "", "", ""],
        ["", "", null, ""],
      ]),
    ).toEqual([
      ["a", "b"],
      ["1", null],
    ]);
  });

  it("keeps interior empty rows and columns", () => {
    expect(trimSheet([[null, "x", null], [null, null, null], ["y", "", "z"]])).toEqual([
      [null, "x", null],
      [null, null, null],
      ["y", "", "z"],
    ]);
  });

  it("does not mutate its input and handles an all-empty sheet", () => {
    const input = [
      ["a", "b"],
      ["", ""],
    ];
    expect(trimSheet(input)).toEqual([["a", "b"]]);
    expect(input).toEqual([
      ["a", "b"],
      ["", ""],
    ]);
    expect(trimSheet([[null, ""], ["", null]])).toEqual([]);
  });
});

describe("type coercion", () => {
  it("turns numbers and booleans into typed values", () => {
    expect(coerceCell("42")).toBe(42);
    expect(coerceCell("-3.5")).toBe(-3.5);
    expect(coerceCell("0")).toBe(0);
    expect(coerceCell("0.25")).toBe(0.25);
    expect(coerceCell("true")).toBe(true);
    expect(coerceCell("FALSE")).toBe(false);
    expect(coerceCell("")).toBeNull();
  });

  it("leaves IDs, text and padded values alone", () => {
    expect(coerceCell("007")).toBe("007"); // leading zeros mean it could be an ID
    expect(coerceCell("12345678901234567890")).toBe("12345678901234567890");
    expect(coerceCell("001234567890123456")).toBe("001234567890123456");
    expect(coerceCell("1,000")).toBe("1,000");
    expect(coerceCell(" 42 ")).toBe(" 42 ");
    expect(coerceCell("1e5")).toBe("1e5");
    expect(coerceCell("hello")).toBe("hello");
    expect(coerceCell("-")).toBe("-");
  });

  it("maps rows through coercion", () => {
    expect(rowsToTypedRows([["id", "paid", "amount"], ["007", "TRUE", "19.99"]])).toEqual([
      ["id", "paid", "amount"],
      ["007", true, 19.99],
    ]);
  });
});

describe("headers and JSON", () => {
  it("makes unique, non-empty header names", () => {
    expect(makeUniqueHeaders(["Name", "", "Name", " name ", "Name"])).toEqual(["Name", "Column 2", "Name_2", "name", "Name_3"]);
  });

  it("converts rows to objects when a header row is present", () => {
    const rows = [
      ["item", "qty", "qty"],
      ["Camera", 2, 3],
      ["Socks", 5, 6],
      ["", null, null],
    ];
    const json = JSON.parse(rowsToJson(rows, true));
    expect(json).toEqual([
      { item: "Camera", qty: 2, qty_2: 3 },
      { item: "Socks", qty: 5, qty_2: 6 },
    ]);
  });

  it("fills missing cells with null and skips completely empty data rows", () => {
    const json = JSON.parse(rowsToJson([["a", "b", "c"], ["x"], ["", "", ""], [null, "y", null]], true));
    expect(json).toEqual([
      { a: "x", b: null, c: null },
      { a: null, b: "y", c: null },
    ]);
  });

  it("converts rows to arrays without a header", () => {
    expect(JSON.parse(rowsToJson([["a", "b"], [1, 2]], false))).toEqual([
      ["a", "b"],
      [1, 2],
    ]);
  });

  it("rejects an empty sheet", () => {
    expect(() => rowsToJson([], true)).toThrow(/no rows/i);
    expect(() => rowsToJson([["", null]], true)).toThrow(/no rows/i);
  });

  it("parses arrays of objects into a header plus rows", () => {
    const sheet = jsonToSheet('[{"name":"Ada","age":36},{"age":40,"name":"Grace","city":"NYC"}]');
    expect(sheet.header).toBe(true);
    expect(sheet.rows).toEqual([
      ["name", "age", "city"],
      ["Ada", 36, null],
      ["Grace", 40, "NYC"],
    ]);
  });

  it("parses a single object as a one-row sheet", () => {
    const sheet = jsonToSheet('{"a":1,"b":"two"}');
    expect(sheet.header).toBe(true);
    expect(sheet.rows).toEqual([
      ["a", "b"],
      [1, "two"],
    ]);
  });

  it("passes arrays of arrays through and pads ragged rows", () => {
    const sheet = jsonToSheet("[[1,2],[3],[4,5,6]]");
    expect(sheet.header).toBe(false);
    expect(sheet.rows).toEqual([
      [1, 2, null],
      [3, null, null],
      [4, 5, 6],
    ]);
  });

  it("stringifies nested values and wraps plain arrays", () => {
    const sheet = jsonToSheet('[{"a":{"x":1}},{"a":[1,2]}]');
    expect(sheet.rows[1]![0]).toBe('{"x":1}');
    expect(sheet.rows[2]![0]).toBe("[1,2]");
    expect(jsonToSheet("[1,true,null]").rows).toEqual([[1], [true], [null]]);
  });

  it("rejects empty arrays, scalars and invalid JSON", () => {
    expect(() => jsonToSheet("[]")).toThrow(/empty/i);
    expect(() => jsonToSheet("42")).toThrow(/must be an array/i);
    expect(() => jsonToSheet('"text"')).toThrow(/must be an array/i);
    expect(() => jsonToSheet("{bad")).toThrow(/isn't valid JSON/i);
  });
});

describe("columnName", () => {
  it("maps zero-based indices to spreadsheet column letters", () => {
    expect(columnName(0)).toBe("A");
    expect(columnName(25)).toBe("Z");
    expect(columnName(26)).toBe("AA");
    expect(columnName(27)).toBe("AB");
    expect(columnName(51)).toBe("AZ");
    expect(columnName(52)).toBe("BA");
    expect(columnName(701)).toBe("ZZ");
    expect(columnName(702)).toBe("AAA");
  });
});
