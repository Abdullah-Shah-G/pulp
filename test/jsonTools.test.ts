import { describe, expect, it } from "vitest";
import {
  JsonFormatError,
  formatJson,
  jsonStats,
  jsonTypeLabel,
  parseJson,
  sortJsonValue,
} from "../src/lib/jsonTools";

describe("formatJson", () => {
  it("pretty-prints with 2 spaces by default and minifies", () => {
    const result = formatJson('{"b":1,"a":[1,2]}');
    expect(result.formatted).toBe('{\n  "b": 1,\n  "a": [\n    1,\n    2\n  ]\n}');
    expect(result.minified).toBe('{"b":1,"a":[1,2]}');
    expect(result.typeLabel).toBe("Object · 2 keys");
  });

  it("supports 4-space and tab indentation", () => {
    expect(formatJson('{"a":1}', { indent: 4 }).formatted).toBe('{\n    "a": 1\n}');
    expect(formatJson('{"a":1}', { indent: "tab" }).formatted).toBe('{\n\t"a": 1\n}');
  });

  it("sorts keys recursively while keeping array order", () => {
    const result = formatJson('{"b":{"z":1,"a":2},"a":[{"d":1,"c":2}]}', { sortKeys: true });
    expect(result.minified).toBe('{"a":[{"c":2,"d":1}],"b":{"a":2,"z":1}}');
  });

  it("formats top-level primitives and arrays", () => {
    expect(formatJson("42").formatted).toBe("42");
    expect(formatJson('"hi"').typeLabel).toBe("String");
    expect(formatJson("true").typeLabel).toBe("Boolean");
    expect(formatJson("null").typeLabel).toBe("null");
    expect(formatJson("[1,2,3]").typeLabel).toBe("Array · 3 items");
  });
});

describe("JSON errors", () => {
  it("reports line and column for a trailing comma", () => {
    let caught: unknown;
    try {
      parseJson('{\n  "a": 1,\n}');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(JsonFormatError);
    const error = caught as JsonFormatError;
    expect(error.line).toBe(3);
    expect(error.column).toBeGreaterThanOrEqual(1);
    expect(error.message).toContain("line 3");
    expect(error.caret.endsWith("^")).toBe(true);
    expect(error.context).toContain("}");
  });

  it("rejects empty input with a clear message", () => {
    expect(() => parseJson("   ")).toThrow(/empty/i);
  });

  it("reports unexpected end of input at the end of the text", () => {
    let caught: unknown;
    try {
      parseJson('{"a": [1, 2');
    } catch (error) {
      caught = error;
    }
    const error = caught as JsonFormatError;
    expect(error).toBeInstanceOf(JsonFormatError);
    expect(error.line).toBe(1);
    expect(error.column).toBe(12);
  });

  it("points into a long minified line with a trimmed context", () => {
    const long = `{"${"a".repeat(120)}": 1, "bad": }`;
    let caught: unknown;
    try {
      parseJson(long);
    } catch (error) {
      caught = error;
    }
    const error = caught as JsonFormatError;
    expect(error.context.length).toBeLessThanOrEqual(115);
    expect(error.context.startsWith("…")).toBe(true);
  });
});

describe("jsonStats and sortJsonValue", () => {
  it("counts values and nesting depth", () => {
    const stats = jsonStats({ a: [1, "two", true, null], b: { c: { d: 1 } } });
    expect(stats.keys).toBe(4);
    expect(stats.objects).toBe(3);
    expect(stats.arrays).toBe(1);
    expect(stats.strings).toBe(1);
    expect(stats.numbers).toBe(2);
    expect(stats.booleans).toBe(1);
    expect(stats.nulls).toBe(1);
    expect(stats.depth).toBe(4);
  });

  it("labels values", () => {
    expect(jsonTypeLabel([])).toBe("Array · 0 items");
    expect(jsonTypeLabel({ a: 1 })).toBe("Object · 1 key");
    expect(jsonTypeLabel(3)).toBe("Number");
  });

  it("sorts nested keys without mutating the input order", () => {
    const source = { b: 1, a: { d: 2, c: 3 } };
    const sorted = sortJsonValue(source) as Record<string, unknown>;
    expect(Object.keys(sorted)).toEqual(["a", "b"]);
    expect(Object.keys(sorted.a as Record<string, unknown>)).toEqual(["c", "d"]);
    expect(Object.keys(source)).toEqual(["b", "a"]);
  });
});
