import { describe, expect, it } from "vitest";
import {
  changeCase,
  collapseSpaces,
  dedupeLines,
  formatDuration,
  loremIpsum,
  removeBlankLines,
  reverseLines,
  slugify,
  sortLines,
  splitWords,
  textStats,
  toLines,
  trimLines,
} from "../src/lib/textTools";

describe("changeCase", () => {
  it("handles simple and mixed case", () => {
    expect(changeCase("hello world", "upper")).toBe("HELLO WORLD");
    expect(changeCase("HELLO WORLD", "lower")).toBe("hello world");
    expect(changeCase("hello WORLD", "title")).toBe("Hello World");
    expect(changeCase("hello world. this is a test! another", "sentence")).toBe(
      "Hello world. This is a test! Another",
    );
  });

  it("keeps punctuation and line breaks for title and sentence case", () => {
    expect(changeCase("don't stop\nnext line", "sentence")).toBe("Don't stop\nNext line");
    expect(changeCase("two-word phrase", "title")).toBe("Two-Word Phrase");
  });

  it("splits words on separators and camel-case boundaries", () => {
    expect(splitWords("helloWorld foo-bar_baz")).toEqual(["hello", "World", "foo", "bar", "baz"]);
    expect(splitWords("XMLHttpRequest")).toEqual(["XML", "Http", "Request"]);
  });

  it("builds identifier cases", () => {
    expect(changeCase("Hello, world! Again", "camel")).toBe("helloWorldAgain");
    expect(changeCase("hello world", "pascal")).toBe("HelloWorld");
    expect(changeCase("Hello World", "snake")).toBe("hello_world");
    expect(changeCase("Hello World", "kebab")).toBe("hello-world");
    expect(changeCase("hello world", "constant")).toBe("HELLO_WORLD");
  });
});

describe("slugify", () => {
  it("strips accents and collapses separators", () => {
    expect(slugify("Café & Co — Menu")).toBe("cafe-co-menu");
    expect(slugify("  Hello, World!!  ")).toBe("hello-world");
    expect(slugify("already-a-slug")).toBe("already-a-slug");
  });

  it("supports a custom separator and keeps non-Latin letters", () => {
    expect(slugify("Hello World", "_")).toBe("hello_world");
    expect(slugify("東京 2024")).toBe("東京-2024");
  });
});

describe("line helpers", () => {
  it("normalises line endings and drops one trailing newline", () => {
    expect(toLines("a\r\nb\r\n")).toEqual(["a", "b"]);
    expect(toLines("")).toEqual([]);
  });

  it("sorts naturally and case-insensitively by default", () => {
    expect(sortLines("10 items\n2 items\nBanana\napple")).toBe("2 items\n10 items\napple\nBanana");
    expect(sortLines("b\na\nc", { descending: true })).toBe("c\nb\na");
    expect(sortLines("b\nA\nc", { ignoreCase: false })).toBe("A\nb\nc");
    expect(sortLines("10\n2", { numeric: false })).toBe("10\n2");
  });

  it("removes duplicates keeping the first occurrence", () => {
    expect(dedupeLines("One\ntwo\nONE\n three ")).toBe("One\ntwo\nthree");
    expect(dedupeLines("a\nA", { ignoreCase: false })).toBe("a\nA");
  });

  it("reverses, trims and removes blank lines", () => {
    expect(reverseLines("a\nb\nc")).toBe("c\nb\na");
    expect(trimLines("  a  \n b ")).toBe("a\nb");
    expect(removeBlankLines("a\n\n  \nb")).toBe("a\nb");
  });

  it("collapses runs of spaces and excessive blank lines", () => {
    expect(collapseSpaces("  a   b \n\n\n\nc\td  ")).toBe("a b\n\nc d");
  });
});

describe("textStats and duration", () => {
  it("counts words, characters, sentences and lines", () => {
    const stats = textStats("Hello world. Second sentence!");
    expect(stats.words).toBe(4);
    expect(stats.characters).toBe(29);
    expect(stats.charactersNoSpaces).toBe(26);
    expect(stats.sentences).toBe(2);
    expect(stats.paragraphs).toBe(1);
    expect(stats.lines).toBe(1);
    expect(stats.readingSeconds).toBe(1);
  });

  it("handles empty text", () => {
    expect(textStats("")).toEqual({
      characters: 0,
      charactersNoSpaces: 0,
      words: 0,
      sentences: 0,
      paragraphs: 0,
      lines: 0,
      readingSeconds: 0,
      speakingSeconds: 0,
    });
  });

  it("formats durations compactly", () => {
    expect(formatDuration(9)).toBe("9 sec");
    expect(formatDuration(60)).toBe("1 min");
    expect(formatDuration(125)).toBe("2 min 5 sec");
  });
});

describe("loremIpsum", () => {
  it("starts with the classic phrase and respects the word count", () => {
    const text = loremIpsum(80);
    expect(text.startsWith("Lorem ipsum dolor sit amet")).toBe(true);
    expect(text.trim().split(/\s+/)).toHaveLength(80);
    expect(text.split("\n\n").length).toBeGreaterThan(1);
  });

  it("handles zero and clamps huge requests", () => {
    expect(loremIpsum(0)).toBe("");
    expect(loremIpsum(-5)).toBe("");
    expect(loremIpsum(5000).trim().split(/\s+/)).toHaveLength(5000);
  });

  it("is deterministic", () => {
    expect(loremIpsum(25)).toBe(loremIpsum(25));
  });
});
