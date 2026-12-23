import { describe, expect, it } from "vitest";
import {
  groupLines,
  itemsToLines,
  itemsToTable,
  joinLine,
  toPositionedText,
  type PositionedText,
} from "../src/lib/pdfText";

function item(text: string, x: number, y: number, width: number, height = 10): PositionedText {
  return { text, x, y, width, height };
}

describe("toPositionedText", () => {
  it("pulls usable fragments out of pdf.js items", () => {
    const result = toPositionedText([
      { str: "Hello", transform: [12, 0, 0, 12, 50, 700], width: 30, height: 12 },
      { str: "   ", transform: [12, 0, 0, 12, 0, 0], width: 5, height: 12 },
      { str: "No transform", width: 40 },
      { str: "Short", transform: [1, 2, 3, 4], width: 10 },
      { str: "No width", transform: [10, 0, 0, -10, 20, 30] },
    ]);
    expect(result).toEqual([
      { text: "Hello", x: 50, y: 700, width: 30, height: 12 },
      { text: "No width", x: 20, y: 30, width: 0, height: 10 },
    ]);
  });

  it("falls back to the transform for the glyph height", () => {
    const [fragment] = toPositionedText([{ str: "X", transform: [1, 0, 0, -14, 5, 6], width: 9 }]);
    expect(fragment).toMatchObject({ x: 5, y: 6, width: 9, height: 14 });
  });

  it("returns an empty list for no items", () => {
    expect(toPositionedText([])).toEqual([]);
  });
});

describe("groupLines", () => {
  it("groups fragments by baseline and orders them top-to-bottom, left-to-right", () => {
    const items = [
      item("world", 70, 700, 30),
      item("Hello", 40, 700.5, 28),
      item("second", 40, 680, 36),
      item("third", 40, 660, 25),
    ];
    const lines = groupLines(items);
    expect(lines).toHaveLength(3);
    expect(lines[0]!.map((entry) => entry.text)).toEqual(["Hello", "world"]);
    expect(lines[1]!.map((entry) => entry.text)).toEqual(["second"]);
    expect(lines[2]!.map((entry) => entry.text)).toEqual(["third"]);
  });

  it("keeps lines with tiny baseline jitter together and splits larger jumps", () => {
    const lines = groupLines([
      item("a", 0, 100, 6),
      item("b", 10, 101.5, 6),
      item("c", 20, 102.5, 6),
      item("d", 0, 90, 6),
    ]);
    expect(lines.map((line) => line.map((entry) => entry.text))).toEqual([["a", "b", "c"], ["d"]]);
  });

  it("handles an empty input", () => {
    expect(groupLines([])).toEqual([]);
  });
});

describe("joinLine", () => {
  it("joins adjacent fragments without adding spaces inside words", () => {
    // "Hel" + "lo" touch exactly: width 15 covers 3 chars at 5 pt each.
    expect(joinLine([item("Hel", 10, 0, 15), item("lo", 25, 0, 10)])).toBe("Hello");
  });

  it("adds a space across a visible gap", () => {
    expect(joinLine([item("Hello", 10, 0, 28), item("world", 50, 0, 30)])).toBe("Hello world");
  });

  it("does not double spaces that are already present", () => {
    expect(joinLine([item("Hello ", 10, 0, 32), item("world", 50, 0, 30)])).toBe("Hello world");
    expect(joinLine([item("Hello", 10, 0, 28), item(" world", 45, 0, 32)])).toBe("Hello world");
  });

  it("collapses whitespace runs and trims", () => {
    expect(joinLine([item("  spaced   out  ", 10, 0, 90)])).toBe("spaced out");
    expect(joinLine([])).toBe("");
  });
});

describe("itemsToLines", () => {
  it("rebuilds readable lines from scattered fragments", () => {
    const items = [
      item("Invoice", 40, 760, 40, 14),
      item("#1042", 90, 760, 34, 14),
      item("Bill to:", 40, 720, 34, 10),
      item("Ada Lovelace", 90, 720, 62, 10),
      item("Total", 40, 640, 28, 10),
      item("$42.00", 420, 640, 34, 10),
    ];
    expect(itemsToLines(items)).toEqual(["Invoice #1042", "Bill to: Ada Lovelace", "Total $42.00"]);
  });
});

describe("itemsToTable", () => {
  it("rebuilds a simple ruled table into rows and columns", () => {
    const items: PositionedText[] = [];
    const table = [
      ["Item", "Qty", "Price"],
      ["Trail camera", "2", "340.00"],
      ["Wool socks", "5", "45.50"],
      ["Camp stove", "1", "129.00"],
    ];
    // Three columns at x = 40, 240, 400; baselines 700, 680, 660, 640.
    table.forEach((row, rowIndex) => {
      const y = 700 - rowIndex * 20;
      const x = [40, 240, 400];
      row.forEach((cell, columnIndex) => {
        items.push(item(cell, x[columnIndex]!, y, cell.length * 5.2, 10));
      });
    });
    const result = itemsToTable(items);
    expect(result.rows).toEqual(table);
    expect(result.columnCount).toBe(3);
  });

  it("merges fragments of one cell that sit close together", () => {
    const result = itemsToTable([
      item("New", 40, 700, 16, 10),
      item("York", 61, 700, 22, 10),
      item("USA", 200, 700, 18, 10),
    ]);
    expect(result.rows).toEqual([["New York", "USA"]]);
    expect(result.columnCount).toBe(2);
  });

  it("lines up columns even when cell widths vary", () => {
    const result = itemsToTable([
      item("Name", 40, 700, 24, 10),
      item("Note", 180, 700, 22, 10),
      item("Alexandria Montgomery", 40, 680, 120, 10),
      item("ok", 182, 680, 10, 10),
      item("Sam", 40, 660, 16, 10),
      item("long note that starts here", 180, 660, 130, 10),
    ]);
    expect(result.rows).toEqual([
      ["Name", "Note"],
      ["Alexandria Montgomery", "ok"],
      ["Sam", "long note that starts here"],
    ]);
    expect(result.columnCount).toBe(2);
  });

  it("keeps right-aligned numbers under their headers and ignores prose when sizing columns", () => {
    const items: PositionedText[] = [
      item("Sales by region", 48, 760, 162.6, 22),
      item("Units sold and revenue for the spring window, in US dollars.", 48, 738, 291, 11),
      // Header row: left-aligned labels at x = 56 / 258 / 368 / 478.
      item("Item", 56, 704, 21.6, 10.5),
      item("Region", 258, 704, 35.6, 10.5),
      item("Units", 368, 704, 26.3, 10.5),
      item("Revenue", 478, 704, 43.8, 10.5),
      // Data rows: numbers are right-aligned to x = 462 / 539.3, far from the headers' starts.
      item("Trail camera", 56, 674, 58.3, 10.5),
      item("North", 258, 674, 25.7, 10.5),
      item("14", 450.3, 674, 11.7, 10.5),
      item("2380", 515.9, 674, 23.4, 10.5),
      item("Wool socks", 56, 644, 53.7, 10.5),
      item("South", 258, 644, 27.4, 10.5),
      item("31", 450.3, 644, 11.7, 10.5),
      item("620", 521.8, 644, 17.5, 10.5),
      item("Table 1 — Regional sales, spring season. Figures are unaudited.", 48, 614, 287.9, 10),
    ];
    const result = itemsToTable(items);
    expect(result.columnCount).toBe(4);
    expect(result.rows).toEqual([
      ["Sales by region", "", "", ""],
      ["Units sold and revenue for the spring window, in US dollars.", "", "", ""],
      ["Item", "Region", "Units", "Revenue"],
      ["Trail camera", "North", "14", "2380"],
      ["Wool socks", "South", "31", "620"],
      ["Table 1 — Regional sales, spring season. Figures are unaudited.", "", "", ""],
    ]);
  });

  it("slots rows with missing middle cells into the right columns", () => {
    const result = itemsToTable([
      item("Name", 40, 700, 24, 10),
      item("City", 180, 700, 20, 10),
      item("Amount", 360, 700, 36, 10),
      item("Ada", 40, 680, 16, 10),
      item("42", 384, 680, 12, 10),
      item("Grace", 40, 660, 28, 10),
      item("London", 180, 660, 34, 10),
      item("180", 378, 660, 18, 10),
    ]);
    expect(result.rows).toEqual([
      ["Name", "City", "Amount"],
      ["Ada", "", "42"],
      ["Grace", "London", "180"],
    ]);
    expect(result.columnCount).toBe(3);
  });

  it("returns empty rows for no input", () => {
    expect(itemsToTable([])).toEqual({ rows: [], columnCount: 0 });
  });
});
