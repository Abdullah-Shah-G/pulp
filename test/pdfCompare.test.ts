import { describe, expect, it } from "vitest";
import {
  MAX_COMPARE_WORDS,
  comparePdfTexts,
  comparisonToText,
  diffWords,
  joinWords,
  normalisePageText,
  tokeniseWords,
  type WordOp,
} from "../src/lib/pdfCompare";

/** Reconstruct the "after" text from same + added runs. */
function afterText(ops: WordOp[]): string {
  return ops.filter((op) => op.kind !== "remove").map((op) => op.text).join(" ");
}

/** Reconstruct the "before" text from same + removed runs. */
function beforeText(ops: WordOp[]): string {
  return ops.filter((op) => op.kind !== "add").map((op) => op.text).join(" ");
}

function changed(ops: WordOp[]): Array<{ kind: string; text: string }> {
  return ops.filter((op) => op.kind !== "same").map((op) => ({ kind: op.kind, text: op.text }));
}

describe("word tokenisation and normalisation", () => {
  it("normalises line endings and trailing whitespace", () => {
    expect(normalisePageText("a  \r\nb\t\r\n\r\n")).toBe("a\nb");
    expect(normalisePageText("")).toBe("");
    expect(normalisePageText("\n\n")).toBe("");
  });

  it("splits text into plain word tokens", () => {
    expect(tokeniseWords("Hello brave\nnew  world")).toEqual(["Hello", "brave", "new", "world"]);
    expect(tokeniseWords("   ")).toEqual([]);
    expect(joinWords(["a", "b", "c"])).toBe("a b c");
  });
});

describe("diffWords", () => {
  it("reports a single unchanged run for identical text", () => {
    const ops = diffWords("The quick brown fox.\n", "The quick brown fox.\n");
    expect(ops).toEqual([{ kind: "same", text: "The quick brown fox.", words: 4 }]);
  });

  it("marks a replaced word as remove then add and keeps the rest", () => {
    const ops = diffWords("The quick brown fox", "The quick red fox");
    expect(afterText(ops)).toBe("The quick red fox");
    expect(beforeText(ops)).toBe("The quick brown fox");
    expect(changed(ops)).toEqual([
      { kind: "remove", text: "brown" },
      { kind: "add", text: "red" },
    ]);
    expect(ops[0]).toEqual({ kind: "same", text: "The quick", words: 2 });
    expect(ops[ops.length - 1]).toEqual({ kind: "same", text: "fox", words: 1 });
  });

  it("handles pure insertions, pure deletions and appended paragraphs", () => {
    const insert = diffWords("one three", "one two three");
    expect(changed(insert)).toEqual([{ kind: "add", text: "two" }]);
    expect(afterText(insert)).toBe("one two three");

    const remove = diffWords("one two three", "one three");
    expect(changed(remove)).toEqual([{ kind: "remove", text: "two" }]);
    expect(afterText(remove)).toBe("one three");

    const append = diffWords("first line", "first line\nsecond line");
    expect(afterText(append)).toBe("first line second line");
    expect(changed(append)).toEqual([{ kind: "add", text: "second line" }]);
    expect(append[0]!.kind).toBe("same");
  });

  it("ignores whitespace-only changes (line wraps and extra spaces)", () => {
    const ops = diffWords("alpha beta  \n", "alpha\nbeta");
    expect(changed(ops)).toEqual([]);
    expect(ops).toEqual([{ kind: "same", text: "alpha beta", words: 2 }]);
  });

  it("handles empty sides", () => {
    expect(diffWords("", "brand new text")).toEqual([{ kind: "add", text: "brand new text", words: 3 }]);
    expect(diffWords("old text", "")).toEqual([{ kind: "remove", text: "old text", words: 2 }]);
    expect(diffWords("", "")).toEqual([]);
  });

  it("groups a mixed cluster so retyped words come out as removals before additions", () => {
    const ops = diffWords("price is ten pounds today", "price is twelve pounds today");
    expect(afterText(ops)).toBe("price is twelve pounds today");
    expect(beforeText(ops)).toBe("price is ten pounds today");
    expect(changed(ops)).toEqual([
      { kind: "remove", text: "ten" },
      { kind: "add", text: "twelve" },
    ]);
  });

  it("merges adjacent removed and added runs into multi-word blocks", () => {
    const ops = diffWords("the old red fox", "the new green fox");
    expect(changed(ops)).toEqual([
      { kind: "remove", text: "old red" },
      { kind: "add", text: "new green" },
    ]);
    expect(afterText(ops)).toBe("the new green fox");
    expect(beforeText(ops)).toBe("the old red fox");
  });

  it("refuses pages above the word cap", () => {
    const huge = Array.from({ length: MAX_COMPARE_WORDS + 1 }, () => "w").join(" ");
    expect(() => diffWords(huge, "short")).toThrow(/too many to compare/i);
  });
});

describe("comparePdfTexts", () => {
  it("reports identical documents with no changed pages", () => {
    const result = comparePdfTexts(["Page one text", "Page two text"], ["Page one text", "Page two text"]);
    expect(result.identical).toBe(true);
    expect(result.changedPages).toBe(0);
    expect(result.added).toBe(0);
    expect(result.removed).toBe(0);
    expect(result.oldPages).toBe(2);
    expect(result.newPages).toBe(2);
    expect(result.pages).toHaveLength(2);
    expect(result.pages.every((page) => !page.changed && page.onlyIn === null)).toBe(true);
  });

  it("marks changed pages and counts word additions and removals", () => {
    const result = comparePdfTexts(
      ["Quarterly report\nUnits: ten", "Stable appendix"],
      ["Quarterly report\nUnits: twelve", "Stable appendix"],
    );
    expect(result.identical).toBe(false);
    expect(result.changedPages).toBe(1);
    expect(result.added).toBe(1);
    expect(result.removed).toBe(1);
    expect(result.pages[0]!.changed).toBe(true);
    expect(result.pages[0]!.oldWords).toBe(4);
    expect(result.pages[0]!.newWords).toBe(4);
    expect(result.pages[1]!.changed).toBe(false);
  });

  it("handles pages only in the first or second document", () => {
    const result = comparePdfTexts(["Only here"], ["Only here", "Fresh page"]);
    expect(result.pages).toHaveLength(2);
    expect(result.pages[1]!.onlyIn).toBe("new");
    expect(result.pages[1]!.changed).toBe(true);
    expect(result.added).toBe(2);
    expect(result.pages[1]!.oldWords).toBe(0);
    expect(result.pages[1]!.newWords).toBe(2);

    const removedPage = comparePdfTexts(["Keep", "Gone"], ["Keep"]);
    expect(removedPage.pages[1]!.onlyIn).toBe("old");
    expect(removedPage.removed).toBe(1);
    expect(removedPage.pages[1]!.newWords).toBe(0);
  });

  it("treats empty documents and blank pages sensibly", () => {
    const result = comparePdfTexts([], []);
    expect(result.pages).toHaveLength(0);
    expect(result.identical).toBe(true);
    const blank = comparePdfTexts([""], ["Something"]);
    expect(blank.pages[0]!.changed).toBe(true);
    expect(blank.pages[0]!.oldWords).toBe(0);
  });

  it("renders a readable text report", () => {
    const same = comparisonToText(comparePdfTexts(["Same"], ["Same"]));
    expect(same).toContain("PDF comparison — 1 page(s) vs 1 page(s)");
    expect(same).toContain("identical text");
    const diff = comparisonToText(comparePdfTexts(["one ten three"], ["one twelve three", "extra page"]));
    expect(diff).toContain("2 changed page(s)");
    expect(diff).toContain("Page 1: +1 / -1");
    expect(diff).toContain("- ten");
    expect(diff).toContain("+ twelve");
    expect(diff).toContain("Page 2 (only in second PDF)");
    expect(diff).toContain("+ extra page");
  });
});
