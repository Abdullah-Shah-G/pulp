import { describe, expect, it } from "vitest";
import { BASES, formatIntegerBase, fromRoman, getBase, parseIntegerBase, scaleAspect, simplifyAspect, toRoman } from "../src/lib/bases";

describe("integer base conversion", () => {
  it("exposes binary, octal, decimal, hex, base 32 and base 36", () => {
    expect(BASES.map((base) => base.radix)).toEqual([2, 8, 10, 16, 32, 36]);
    expect(getBase("hex").prefix).toBe("0x");
    expect(getBase("missing" as never).id).toBe("dec");
  });

  it("parses integers with signs, grouping underscores, spaces and matching prefixes", () => {
    expect(parseIntegerBase("0b1010_1100", 2)).toEqual({ value: 172n, error: null, fractional: false });
    expect(parseIntegerBase("- 0x1F", 16).value).toBe(-31n);
    expect(parseIntegerBase("0o755", 8).value).toBe(493n);
    expect(parseIntegerBase("1 234 567", 10).value).toBe(1234567n);
    expect(parseIntegerBase("+42", 10).value).toBe(42n);
    expect(parseIntegerBase("ZZ", 36).value).toBe(1295n);
    expect(parseIntegerBase("   ", 10)).toEqual({ value: null, error: null, fractional: false });
  });

  it("supports huge values beyond Number.MAX_SAFE_INTEGER exactly", () => {
    const big = "111111111111111111111111111111111111111111111111111111111111111"; // 63 ones
    const parsed = parseIntegerBase(big, 2);
    expect(parsed.error).toBeNull();
    expect(parsed.value).toBe(2n ** 63n - 1n);
    expect(formatIntegerBase(parsed.value!, 16)).toBe("7fffffffffffffff");
    expect(formatIntegerBase(parsed.value!, 2)).toBe(big);
  });

  it("reports invalid digits, prefixed empties and fractional input honestly", () => {
    const badBinary = parseIntegerBase("102", 2);
    expect(badBinary.value).toBeNull();
    expect(badBinary.error).toMatch(/"2" isn't a valid digit in base 2/);
    expect(parseIntegerBase("0x", 16).error).toMatch(/no digits/i);
    const frac = parseIntegerBase("12.5", 10);
    expect(frac.value).toBeNull();
    expect(frac.fractional).toBe(true);
    expect(parseIntegerBase("1e3", 10).fractional).toBe(true);
    expect(parseIntegerBase("55", 99).error).toMatch(/between 2 and 36/i);
  });

  it("formats values in any base with optional uppercase, prefix and grouping", () => {
    expect(formatIntegerBase(255n, 16)).toBe("ff");
    expect(formatIntegerBase(255n, 16, { uppercase: true, prefix: true })).toBe("0xFF");
    expect(formatIntegerBase(255n, 2, { group: true, prefix: true })).toBe("0b1111 1111");
    expect(formatIntegerBase(1234567n, 10, { group: true })).toBe("1 234 567");
    expect(formatIntegerBase(0n, 8, { prefix: true })).toBe("0o0");
    expect(formatIntegerBase(-42n, 10)).toBe("-42");
    expect(formatIntegerBase(1295n, 36, { uppercase: true })).toBe("ZZ");
    expect(() => formatIntegerBase(10n, 37)).toThrow(/between 2 and 36/i);
  });
});

describe("Roman numerals", () => {
  it("converts numbers to standard Roman numerals including subtractive pairs", () => {
    expect(toRoman(1).roman).toBe("I");
    expect(toRoman(4).roman).toBe("IV");
    expect(toRoman(9).roman).toBe("IX");
    expect(toRoman(14).roman).toBe("XIV");
    expect(toRoman(40).roman).toBe("XL");
    expect(toRoman(90).roman).toBe("XC");
    expect(toRoman(400).roman).toBe("CD");
    expect(toRoman(1987).roman).toBe("MCMLXXXVII");
    expect(toRoman(2026).roman).toBe("MMXXVI");
    expect(toRoman(3999).roman).toBe("MMMCMXCIX");
    expect(toRoman(4000).roman).toBe("I\u0304V\u0304");
  });

  it("rejects non-integer, zero, negative and overly large values", () => {
    expect(toRoman(3.5).error).toMatch(/whole numbers/i);
    expect(toRoman(0).error).toMatch(/start at 1/i);
    expect(toRoman(-5).error).toMatch(/start at 1/i);
    expect(toRoman(4_000_000).error).toMatch(/too large/i);
  });

  it("parses canonical Roman numerals case-insensitively and with overlines", () => {
    expect(fromRoman("mcmxciv").value).toBe(1994);
    expect(fromRoman("MMXXVI").value).toBe(2026);
    expect(fromRoman("  XLII ").value).toBe(42);
    expect(fromRoman("I\u0304V\u0304").value).toBe(4000);
    expect(fromRoman("").value).toBeNull();
  });

  it("rejects non-canonical forms, stray letters and out-of-range numerals", () => {
    expect(fromRoman("IIII").error).toMatch(/standard form/i);
    expect(fromRoman("VV").error).toMatch(/standard form/i);
    expect(fromRoman("IC").error).toMatch(/standard form/i);
    expect(fromRoman("ABC").error).toMatch(/isn't a Roman numeral letter/i);
    expect(fromRoman("\u0304").error).toMatch(/must follow/i);
  });

  it("round-trips every value from 1 to 3,999", () => {
    for (let value = 1; value <= 3999; value += 1) {
      const roman = toRoman(value).roman;
      expect(fromRoman(roman).value, `${value} → ${roman}`).toBe(value);
    }
  });
});

describe("aspect ratios", () => {
  it("simplifies common ratios and labels them", () => {
    expect(simplifyAspect(1920, 1080).ratio).toMatchObject({ width: 16, height: 9, label: "16:9 widescreen" });
    expect(simplifyAspect(1200, 900).ratio).toMatchObject({ width: 4, height: 3 });
    expect(simplifyAspect(1080, 1350).ratio?.label).toBe("4:5 social portrait");
    expect(simplifyAspect(2520, 1080).ratio).toMatchObject({ width: 7, height: 3, label: "21:9 ultrawide", preset: "21:9" });
    expect(simplifyAspect(2560, 1024).ratio).toMatchObject({ width: 5, height: 2, label: "5:2", preset: null });
    expect(simplifyAspect(1000, 1000).ratio?.width).toBe(1);
  });

  it("handles decimals and unusual ratios with decimal value", () => {
    const result = simplifyAspect(1.5, 1);
    expect(result.ratio).toMatchObject({ width: 3, height: 2 });
    expect(result.ratio?.decimal).toBeCloseTo(1.5, 5);
    const odd = simplifyAspect(37, 23);
    expect(odd.ratio).toMatchObject({ width: 37, height: 23, label: "37:23" });
    expect(odd.ratio?.decimal).toBeCloseTo(37 / 23, 5);
  });

  it("reports errors for zero, negative and non-finite inputs", () => {
    expect(simplifyAspect(0, 100).error).toMatch(/greater than zero/i);
    expect(simplifyAspect(100, -1).error).toMatch(/greater than zero/i);
    expect(simplifyAspect(Number.NaN, 1).error).toBeTruthy();
  });

  it("scales dimensions from either width or height", () => {
    expect(scaleAspect(1920, 1080, 1280)).toEqual({ width: 1280, height: 720 });
    expect(scaleAspect(1920, 1080, undefined, 720)).toEqual({ width: 1280, height: 720 });
    expect(scaleAspect(0, 10, 5)).toBeNull();
    expect(scaleAspect(100, 50)).toBeNull();
  });
});
