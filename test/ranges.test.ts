import { describe, expect, it } from "vitest";
import { formatPageList, parseRangeList, splitRangeGroups } from "../src/lib/ranges";

describe("parseRangeList", () => {
  it("parses single pages and ranges", () => {
    expect(parseRangeList("1", 5)).toEqual([1]);
    expect(parseRangeList("1-3", 5)).toEqual([1, 2, 3]);
    expect(parseRangeList("1-2, 4, 5", 5)).toEqual([1, 2, 4, 5]);
    expect(parseRangeList("3-3", 5)).toEqual([3]);
  });

  it("supports open ranges, keywords and whitespace separators", () => {
    expect(parseRangeList("3-", 5)).toEqual([3, 4, 5]);
    expect(parseRangeList("-2", 5)).toEqual([1, 2]);
    expect(parseRangeList("all", 3)).toEqual([1, 2, 3]);
    expect(parseRangeList("odd", 6)).toEqual([1, 3, 5]);
    expect(parseRangeList("even", 6)).toEqual([2, 4, 6]);
    expect(parseRangeList("last", 6)).toEqual([6]);
    expect(parseRangeList("1 3  5", 6)).toEqual([1, 3, 5]);
    expect(parseRangeList("2, 2", 3)).toEqual([2, 2]);
    expect(parseRangeList("2-3, 1", 3)).toEqual([2, 3, 1]);
  });

  it("returns duplicated pages when asked", () => {
    expect(parseRangeList("2, 2", 4)).toEqual([2, 2]);
  });

  it("rejects bad input with helpful messages", () => {
    expect(() => parseRangeList("", 5)).toThrow(/enter a page range/i);
    expect(() => parseRangeList("all", 0)).toThrow(/no pages/i);
    expect(() => parseRangeList("0", 5)).toThrow(/outside this document/i);
    expect(() => parseRangeList("6", 5)).toThrow(/outside this document/i);
    expect(() => parseRangeList("4-2", 5)).toThrow(/runs backwards/i);
    expect(() => parseRangeList("2-9", 5)).toThrow(/outside this document/i);
    expect(() => parseRangeList("abc", 5)).toThrow(/isn't a page number or range/i);
    expect(() => parseRangeList("1-a", 5)).toThrow(/isn't a page number or range/i);
  });
});

describe("splitRangeGroups and formatPageList", () => {
  it("splits on new lines and semicolons, ignoring blanks", () => {
    expect(splitRangeGroups("1-2\n\n 3 ; 4-5;")).toEqual(["1-2", "3", "4-5"]);
    expect(splitRangeGroups("   ")).toEqual([]);
  });

  it("compacts page lists into ranges", () => {
    expect(formatPageList([3, 1, 2, 5, 7, 8, 2])).toBe("1-3, 5, 7-8");
    expect(formatPageList([4])).toBe("4");
    expect(formatPageList([])).toBe("");
  });
});
