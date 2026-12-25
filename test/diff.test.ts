import { describe, expect, it } from "vitest";
import {
  diffLines,
  diffStats,
  MAX_DIFF_LINES,
  sideBySideRows,
  splitDiffLines,
  toUnifiedPatch,
} from "../src/lib/diff";

describe("splitDiffLines", () => {
  it("normalises line endings and ignores one trailing newline", () => {
    expect(splitDiffLines("")).toEqual([]);
    expect(splitDiffLines("a\nb\n")).toEqual(["a", "b"]);
    expect(splitDiffLines("a\r\nb\r\n\r\n")).toEqual(["a", "b", ""]);
    expect(splitDiffLines("one")).toEqual(["one"]);
  });
});

describe("diffLines", () => {
  it("returns only same lines for identical text", () => {
    const lines = diffLines("alpha\nbeta\n", "alpha\nbeta\n");
    expect(lines.map((line) => line.kind)).toEqual(["same", "same"]);
    expect(diffStats(lines)).toEqual({ added: 0, removed: 0, unchanged: 2 });
  });

  it("marks added and removed lines with both line numbers", () => {
    const lines = diffLines("alpha\nbeta\ngamma\n", "alpha\nbeta changed\ngamma\ndelta\n");
    expect(lines.map((line) => [line.kind, line.text, line.oldLine, line.newLine])).toEqual([
      ["same", "alpha", 1, 1],
      ["remove", "beta", 2, null],
      ["add", "beta changed", null, 2],
      ["same", "gamma", 3, 3],
      ["add", "delta", null, 4],
    ]);
    expect(diffStats(lines)).toEqual({ added: 2, removed: 1, unchanged: 2 });
  });

  it("keeps unchanged lines numbered correctly after a middle insertion", () => {
    const lines = diffLines("a\nb\nc\nd\ne\n", "a\nb\nx\ny\nc\nd\ne\n");
    const sameAfter = lines.filter((line) => line.kind === "same" && line.oldLine !== null && line.oldLine >= 3);
    expect(sameAfter.map((line) => [line.oldLine, line.newLine])).toEqual([
      [3, 5],
      [4, 6],
      [5, 7],
    ]);
    expect(lines.filter((line) => line.kind === "add").map((line) => line.newLine)).toEqual([3, 4]);
  });

  it("handles pure additions and pure removals", () => {
    const added = diffLines("", "first\nsecond\n");
    expect(added.map((line) => [line.kind, line.oldLine, line.newLine])).toEqual([
      ["add", null, 1],
      ["add", null, 2],
    ]);
    const removed = diffLines("only\n", "");
    expect(removed.map((line) => [line.kind, line.oldLine, line.newLine])).toEqual([["remove", 1, null]]);
  });

  it("refuses inputs above the line cap", () => {
    const big = Array.from({ length: MAX_DIFF_LINES + 1 }, (_, index) => `line ${index}`).join("\n");
    expect(() => diffLines(big, "short")).toThrow(/2,000 lines/);
  });
});

describe("sideBySideRows", () => {
  it("pairs removed and added runs and keeps unchanged lines on both sides", () => {
    const rows = sideBySideRows(diffLines("a\nb\nc\n", "a\nB\nc\nd\n"));
    expect(rows.map((row) => [row.left?.text ?? null, row.right?.text ?? null])).toEqual([
      ["a", "a"],
      ["b", "B"],
      ["c", "c"],
      [null, "d"],
    ]);
  });

  it("leaves the right column empty for a removed-only line", () => {
    const rows = sideBySideRows(diffLines("keep\ngone\n", "keep\n"));
    expect(rows).toHaveLength(2);
    expect(rows[1]?.left?.kind).toBe("remove");
    expect(rows[1]?.right).toBeNull();
  });
});

describe("toUnifiedPatch", () => {
  it("returns an empty string for identical texts", () => {
    expect(toUnifiedPatch("same\ntext\n", "same\ntext\n", "a.txt", "b.txt")).toBe("");
  });

  it("writes a unified hunk with file headers and context", () => {
    const before = Array.from({ length: 10 }, (_, index) => `line ${index + 1}`).join("\n") + "\n";
    const after = before.replace("line 5", "line five");
    const patch = toUnifiedPatch(before, after, "a/original.txt", "b/changed.txt", 2);
    expect(patch).toBe(
      [
        "--- a/original.txt",
        "+++ b/changed.txt",
        "@@ -3,5 +3,5 @@",
        " line 3",
        " line 4",
        "-line 5",
        "+line five",
        " line 6",
        " line 7",
        "",
      ].join("\n"),
    );
  });

  it("splits distant changes into separate hunks and handles an empty original", () => {
    const before = Array.from({ length: 20 }, (_, index) => `l${index + 1}`).join("\n");
    const after = before.replace("l2", "two").replace("l19", "nineteen");
    const patch = toUnifiedPatch(before, after, "a.txt", "b.txt", 1);
    expect(patch.match(/^@@ /gm)).toHaveLength(2);
    expect(patch).toContain("@@ -1,3 +1,3 @@");
    expect(patch).toContain("@@ -18,3 +18,3 @@");

    const added = toUnifiedPatch("", "one\ntwo\n", "old.txt", "new.txt");
    expect(added).toBe(["--- old.txt", "+++ new.txt", "@@ -0,0 +1,2 @@", "+one", "+two", ""].join("\n"));
  });
});
