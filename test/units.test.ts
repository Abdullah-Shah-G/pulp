import { describe, expect, it } from "vitest";
import {
  UNIT_CATEGORIES,
  convertToAll,
  convertUnits,
  formatUnitValue,
  getUnitCategory,
  parseUnitInput,
} from "../src/lib/units";

function convert(value: number, category: Parameters<typeof convertUnits>[1], from: string, to: string): number {
  return convertUnits(value, category, from, to);
}

describe("categories", () => {
  it("has unique ids inside every category", () => {
    for (const category of UNIT_CATEGORIES) {
      const ids = category.units.map((unit) => unit.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(category.units.length).toBeGreaterThan(1);
    }
  });

  it("looks up categories by id", () => {
    expect(getUnitCategory("length").label).toBe("Length");
    expect(getUnitCategory("temperature").offsetScale).toBe(true);
  });
});

describe("length, mass, area, speed, time, data", () => {
  it("converts lengths", () => {
    expect(convert(1, "length", "m", "cm")).toBeCloseTo(100, 10);
    expect(convert(1, "length", "in", "cm")).toBeCloseTo(2.54, 10);
    expect(convert(1, "length", "m", "ft")).toBeCloseTo(3.280839895, 8);
    expect(convert(1, "length", "mi", "km")).toBeCloseTo(1.609344, 10);
    expect(convert(1, "length", "nmi", "m")).toBe(1852);
  });

  it("converts mass", () => {
    expect(convert(1, "mass", "kg", "g")).toBeCloseTo(1000, 10);
    expect(convert(1, "mass", "lb", "oz")).toBeCloseTo(16, 8);
    expect(convert(1, "mass", "st", "lb")).toBeCloseTo(14, 8);
    expect(convert(1, "mass", "t", "kg")).toBe(1000);
  });

  it("distinguishes decimal and binary data units", () => {
    expect(convert(1, "data", "MB", "B")).toBe(1e6);
    expect(convert(1, "data", "MiB", "B")).toBe(1048576);
    expect(convert(1, "data", "KiB", "B")).toBe(1024);
    expect(convert(8, "data", "bit", "B")).toBe(1);
    expect(convert(1, "data", "GB", "GiB")).toBeCloseTo(0.9313225746, 8);
  });

  it("converts area", () => {
    expect(convert(1, "area", "ha", "m2")).toBe(10000);
    expect(convert(1, "area", "ac", "m2")).toBeCloseTo(4046.8564224, 6);
    expect(convert(1, "area", "m2", "cm2")).toBe(10000);
    expect(convert(1, "area", "mi2", "ac")).toBeCloseTo(640, 8);
    expect(convert(1, "area", "ft2", "in2")).toBeCloseTo(144, 8);
  });

  it("converts speed", () => {
    expect(convert(100, "speed", "kmh", "mph")).toBeCloseTo(62.13711922, 6);
    expect(convert(1, "speed", "kn", "kmh")).toBeCloseTo(1.852, 8);
    expect(convert(1, "speed", "ms", "kmh")).toBeCloseTo(3.6, 10);
    expect(convert(1, "speed", "fts", "ms")).toBeCloseTo(0.3048, 10);
  });

  it("converts time", () => {
    expect(convert(1, "time", "h", "min")).toBe(60);
    expect(convert(1, "time", "d", "s")).toBe(86400);
    expect(convert(1, "time", "wk", "d")).toBe(7);
    expect(convert(1, "time", "yr", "d")).toBeCloseTo(365.2425, 6);
    expect(convert(1500, "time", "ms", "s")).toBeCloseTo(1.5, 10);
  });
});

describe("temperature", () => {
  it("uses offsets rather than plain multiplication", () => {
    expect(convert(0, "temperature", "c", "f")).toBeCloseTo(32, 10);
    expect(convert(100, "temperature", "c", "f")).toBeCloseTo(212, 10);
    expect(convert(-40, "temperature", "c", "f")).toBeCloseTo(-40, 10);
    expect(convert(32, "temperature", "f", "c")).toBeCloseTo(0, 10);
    expect(convert(0, "temperature", "c", "k")).toBeCloseTo(273.15, 10);
    expect(convert(273.15, "temperature", "k", "c")).toBeCloseTo(0, 10);
    expect(convert(0, "temperature", "k", "f")).toBeCloseTo(-459.67, 8);
    expect(convert(25, "temperature", "c", "c")).toBe(25);
  });
});

describe("helpers", () => {
  it("converts to every unit in a category", () => {
    const result = convertToAll(1, "length", "m");
    expect(result).toHaveLength(getUnitCategory("length").units.length);
    expect(result.find((item) => item.unit.id === "cm")?.value).toBeCloseTo(100, 10);
    expect(result.find((item) => item.unit.id === "m")?.value).toBe(1);
  });

  it("rejects unknown units and non-finite input", () => {
    expect(() => convert(1, "length", "m", "bogus")).toThrow(/unknown unit/i);
    expect(Number.isNaN(convert(Number.NaN, "length", "m", "cm"))).toBe(true);
  });

  it("formats results without float noise", () => {
    expect(formatUnitValue(0)).toBe("0");
    expect(formatUnitValue(1000)).toBe("1000");
    expect(formatUnitValue(3.280839895013123)).toBe("3.280839895");
    expect(formatUnitValue(0.1 + 0.2)).toBe("0.3");
    expect(formatUnitValue(1e-12)).toBe("1e-12");
    expect(formatUnitValue(1.5e16)).toBe("1.5e16");
    expect(formatUnitValue(Number.NaN)).toBe("—");
    expect(formatUnitValue(Infinity)).toBe("—");
  });

  it("parses typed numbers with commas and commas-and-spaces", () => {
    expect(parseUnitInput("1,000")).toBe(1000);
    expect(parseUnitInput(" 12.5 ")).toBe(12.5);
    expect(parseUnitInput("-7")).toBe(-7);
    expect(parseUnitInput("")).toBeNaN();
    expect(parseUnitInput("abc")).toBeNaN();
    expect(parseUnitInput("1 000")).toBe(1000);
  });
});
