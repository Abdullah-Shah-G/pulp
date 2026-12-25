import { describe, expect, it } from "vitest";
import {
  DEFAULT_FLAGS,
  REGEX_MAX_INPUT,
  REGEX_MAX_MATCHES,
  REGEX_PRESETS,
  backtrackingHint,
  compileRegex,
  findMatches,
  flagString,
  highlightSegments,
  presetFlags,
  replaceMatches,
} from "../src/lib/regex";

describe("flags and compilation", () => {
  it("builds a JS flag string in canonical order and omits disabled flags", () => {
    expect(flagString(DEFAULT_FLAGS)).toBe("g");
    expect(flagString({ global: false, ignoreCase: true, multiline: true, dotAll: true, unicode: true })).toBe("ims u".replace(" ", ""));
    expect(flagString({ ...DEFAULT_FLAGS, unicode: true, dotAll: true })).toBe("gsu");
  });

  it("returns friendly errors for malformed patterns and no regex for an empty pattern", () => {
    expect(compileRegex("", DEFAULT_FLAGS)).toEqual({ regex: null, error: null });
    expect(compileRegex("(abc", DEFAULT_FLAGS).regex).toBeNull();
    expect(compileRegex("(abc", DEFAULT_FLAGS).error).toBeTruthy();
    const ok = compileRegex("a+b", DEFAULT_FLAGS);
    expect(ok.error).toBeNull();
    expect(ok.regex?.source).toBe("a+b");
    expect(ok.regex?.flags).toBe("g");
  });
});

describe("findMatches", () => {
  it("finds all matches with positions and capture groups", () => {
    const outcome = findMatches("(\\d{4})-(\\d{2})-(\\d{2})", DEFAULT_FLAGS, "Dates: 2026-12-25 and 2025-01-09.");
    expect(outcome.error).toBeNull();
    expect(outcome.matches).toHaveLength(2);
    expect(outcome.matches[0]).toEqual({ index: 7, value: "2026-12-25", groups: ["2026", "12", "25"] });
    expect(outcome.matches[1]!.value).toBe("2025-01-09");
    expect(outcome.matches[1]!.index).toBe(22);
  });

  it("handles optional groups and named groups as positional captures", () => {
    const outcome = findMatches("(a)?b", DEFAULT_FLAGS, "b ab b");
    expect(outcome.matches.map((match) => match.groups)).toEqual([[undefined], ["a"], [undefined]]);
    const named = findMatches("(?<year>\\d{4})", DEFAULT_FLAGS, "in 2026 and 2025");
    expect(named.matches.map((match) => match.groups[0])).toEqual(["2026", "2025"]);
  });

  it("respects ignoreCase and multiline flags", () => {
    const cases = findMatches("^ab", { ...DEFAULT_FLAGS, ignoreCase: true, multiline: true }, "AB\nab\nAb");
    expect(cases.matches).toHaveLength(3);
    const single = findMatches("^ab", { ...DEFAULT_FLAGS, multiline: false }, "AB\nab\nAb");
    expect(single.matches).toHaveLength(0);
  });

  it("advances past zero-length matches without looping forever", () => {
    const outcome = findMatches("a*", DEFAULT_FLAGS, "baaac");
    const values = outcome.matches.map((match) => match.value);
    expect(values.length).toBeGreaterThan(0);
    expect(values.length).toBeLessThan(20);
    expect(values).toContain("aaa");
    const anchors = findMatches("\\b", DEFAULT_FLAGS, "one two");
    expect(anchors.matches.length).toBe(4);
  });

  it("caps matches and reports truncation", () => {
    const text = Array.from({ length: 30 }, (_, i) => `w${i}`).join(" ");
    const outcome = findMatches("w\\d+", DEFAULT_FLAGS, text, 5);
    expect(outcome.matches).toHaveLength(5);
    expect(outcome.truncated).toBe(true);
    const exact = findMatches("w\\d+", DEFAULT_FLAGS, text, 30);
    expect(exact.matches).toHaveLength(30);
    expect(exact.truncated).toBe(false);
    expect(findMatches("x", DEFAULT_FLAGS, "x".repeat(REGEX_MAX_MATCHES + 20)).truncated).toBe(true);
  });

  it("only scans the first REGEX_MAX_INPUT characters of huge text", () => {
    const huge = "a".repeat(REGEX_MAX_INPUT) + "needle";
    const outcome = findMatches("needle", DEFAULT_FLAGS, huge);
    expect(outcome.matches).toHaveLength(0);
  });

  it("returns the compile error instead of throwing", () => {
    const outcome = findMatches("[", DEFAULT_FLAGS, "text");
    expect(outcome.matches).toEqual([]);
    expect(outcome.error).toBeTruthy();
  });
});

describe("highlightSegments", () => {
  it("splits text into plain and matched segments with match indices", () => {
    const matches = findMatches("\\d+", DEFAULT_FLAGS, "a12 b345 c").matches;
    const segments = highlightSegments("a12 b345 c", matches);
    expect(segments).toEqual([
      { text: "a", matchIndex: null },
      { text: "12", matchIndex: 0 },
      { text: " b", matchIndex: null },
      { text: "345", matchIndex: 1 },
      { text: " c", matchIndex: null },
    ]);
    expect(segments.filter((s) => s.matchIndex !== null).map((s) => s.text).join("")).toBe("12345");
  });

  it("handles matches at the edges, zero-length matches and empty text", () => {
    expect(highlightSegments("abc", findMatches("abc", DEFAULT_FLAGS, "abc").matches)).toEqual([{ text: "abc", matchIndex: 0 }]);
    expect(highlightSegments("", [])).toEqual([]);
    const anchors = findMatches("^", DEFAULT_FLAGS, "abc").matches;
    expect(highlightSegments("abc", anchors)).toEqual([{ text: "abc", matchIndex: null }]);
    expect(highlightSegments("abc", findMatches("$", DEFAULT_FLAGS, "abc").matches)).toEqual([{ text: "abc", matchIndex: null }]);
  });
});

describe("replaceMatches", () => {
  const flags = DEFAULT_FLAGS;

  it("replaces every match and counts replacements, expanding $&, $1 and $$", () => {
    const out = replaceMatches("(\\d+)", flags, "a1 b22 c333", "[$1]");
    expect(out.result).toBe("a[1] b[22] c[333]");
    expect(out.count).toBe(3);
    expect(out.error).toBeNull();
    expect(replaceMatches("\\d+", flags, "a1 b22", "$$$&").result).toBe("a$1 b$22");
    expect(replaceMatches("\\d+", flags, "a1", "$0-$&").result).toBe("a1-1");
  });

  it("handles non-participating groups and missing references as empty strings", () => {
    expect(replaceMatches("(a)?(b)", flags, "b ab", "$2:$1").result).toBe("b: b:a");
    expect(replaceMatches("x", flags, "x", "$9").result).toBe("");
  });

  it("supports lookarounds, multiline and case-insensitive replacement", () => {
    expect(replaceMatches("(?<=@)\\w+", flags, "a@foo b@bar", "user").result).toBe("a@user b@user");
    expect(replaceMatches("^", { ...flags, multiline: true }, "a\nb\nc", "# ").result).toBe("# a\n# b\n# c");
    expect(replaceMatches("hello", { ...flags, ignoreCase: true }, "Hello HELLO", "hi").result).toBe("hi hi");
  });

  it("reports compile errors with the original text unchanged", () => {
    const out = replaceMatches("(unclosed", flags, "some text", "x");
    expect(out.result).toBe("some text");
    expect(out.count).toBe(0);
    expect(out.error).toBeTruthy();
  });

  it("treats an empty pattern as no-op", () => {
    const out = replaceMatches("", flags, "abc", "x");
    expect(out.result).toBe("abc");
    expect(out.count).toBe(0);
    expect(out.error).toBeNull();
  });
});

describe("backtrackingHint", () => {
  it("flags nested quantifiers and repeated alternations but not simple patterns", () => {
    expect(backtrackingHint("(a+)+b")).toMatch(/nested quantifier/i);
    expect(backtrackingHint("(?:[a-z]+)*")).toMatch(/nested quantifier/i);
    expect(backtrackingHint("(cat|dog)+")).toMatch(/alternation/i);
    expect(backtrackingHint("[a-z]+@[a-z]+\\.[a-z]{2,}")).toBeNull();
    expect(backtrackingHint("(\\d{4})-(\\d{2})")).toBeNull();
  });
});

describe("presets", () => {
  it("every preset compiles and finds at least one match in its own sample", () => {
    for (const preset of REGEX_PRESETS) {
      const flags = presetFlags(preset);
      const compiled = compileRegex(preset.pattern, flags);
      expect(compiled.error, preset.id).toBeNull();
      const outcome = findMatches(preset.pattern, flags, preset.sample);
      expect(outcome.matches.length, preset.id).toBeGreaterThan(0);
    }
  });

  it("ISO date preset captures year, month and day", () => {
    const preset = REGEX_PRESETS.find((entry) => entry.id === "date")!;
    const outcome = findMatches(preset.pattern, presetFlags(preset), preset.sample);
    expect(outcome.matches[0]!.groups).toEqual(["2026", "12", "25"]);
  });

  it("duplicate-words preset is case-insensitive and ignores unique words", () => {
    const preset = REGEX_PRESETS.find((entry) => entry.id === "duplicate-words")!;
    const outcome = findMatches(preset.pattern, presetFlags(preset), "Alpha alpha is not beta beta");
    expect(outcome.matches.map((match) => match.value)).toEqual(["Alpha alpha", "beta beta"]);
  });
});
