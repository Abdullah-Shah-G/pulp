import { describe, expect, it } from "vitest";
import {
  CHARSET_POOLS,
  AMBIGUOUS_CHARACTERS,
  cryptoRandomInt,
  generatePassword,
  passwordEntropy,
  passwordPoolInfo,
  selectedCharsets,
  strengthLabel,
  type PasswordOptions,
} from "../src/lib/passwords";

const baseOptions: PasswordOptions = {
  length: 16,
  lowercase: true,
  uppercase: true,
  digits: true,
  symbols: true,
  avoidAmbiguous: false,
  requireEach: true,
};

describe("character sets", () => {
  it("includes only the selected pools", () => {
    const sets = selectedCharsets({ ...baseOptions, symbols: false, uppercase: false });
    expect(sets).toEqual([CHARSET_POOLS.lowercase, CHARSET_POOLS.digits]);
  });

  it("removes look-alike characters when asked", () => {
    const sets = selectedCharsets({ ...baseOptions, symbols: false, avoidAmbiguous: true });
    const joined = sets.join("");
    for (const character of AMBIGUOUS_CHARACTERS) {
      expect(joined).not.toContain(character);
    }
    expect(sets[0]).not.toContain("l");
    expect(sets[2]).not.toContain("0");
  });

  it("returns no sets when nothing is selected", () => {
    expect(
      selectedCharsets({ lowercase: false, uppercase: false, digits: false, symbols: false, avoidAmbiguous: false }),
    ).toEqual([]);
  });
});

describe("entropy and strength", () => {
  it("computes length × log2(alphabet)", () => {
    expect(passwordEntropy(10, 10)).toBeCloseTo(33.2192809, 5);
    expect(passwordEntropy(0, 62)).toBe(0);
    expect(passwordEntropy(10, 1)).toBe(0);
  });

  it("reports pool size and total entropy", () => {
    const info = passwordPoolInfo({ ...baseOptions, length: 20, symbols: false, avoidAmbiguous: false });
    expect(info.setCount).toBe(3);
    expect(info.alphabetSize).toBe(62);
    expect(info.entropyBits).toBeCloseTo(20 * Math.log2(62), 8);
  });

  it("maps bits to strength labels", () => {
    expect(strengthLabel(20).label).toBe("Weak");
    expect(strengthLabel(40).label).toBe("Fair");
    expect(strengthLabel(60).label).toBe("Good");
    expect(strengthLabel(80).label).toBe("Strong");
    expect(strengthLabel(128).label).toBe("Very strong");
  });
});

describe("generatePassword", () => {
  it("returns the requested length using only selected characters", () => {
    const options = { ...baseOptions, symbols: false, avoidAmbiguous: true };
    const allowed = selectedCharsets(options).join("");
    for (let run = 0; run < 20; run += 1) {
      const password = generatePassword(options);
      expect(password).toHaveLength(options.length);
      for (const character of password) expect(allowed).toContain(character);
    }
  });

  it("guarantees one character from every selected set", () => {
    const password = generatePassword(baseOptions, () => 0);
    expect(password).toHaveLength(16);
    expect([...password].some((c) => CHARSET_POOLS.lowercase.includes(c))).toBe(true);
    expect([...password].some((c) => CHARSET_POOLS.uppercase.includes(c))).toBe(true);
    expect([...password].some((c) => CHARSET_POOLS.digits.includes(c))).toBe(true);
    expect([...password].some((c) => CHARSET_POOLS.symbols.includes(c))).toBe(true);
  });

  it("is deterministic given a fake randomness source", () => {
    let seed = 7;
    const fakeRandom = (max: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % max;
    };
    const first = generatePassword(baseOptions, fakeRandom);
    seed = 7;
    expect(generatePassword(baseOptions, fakeRandom)).toBe(first);
    expect(first).toHaveLength(16);
  });

  it("shuffles the guaranteed characters instead of leaving them at the front", () => {
    const password = generatePassword(baseOptions, () => 0);
    // The four guaranteed picks with randomInt() = 0 are a, A, 0, ! — the
    // Fisher–Yates step moves them out of their fixed positions.
    expect(password.startsWith("aA0!")).toBe(false);
    expect(password).toHaveLength(16);
    expect([...password].some((c) => CHARSET_POOLS.symbols.includes(c))).toBe(true);
  });

  it("skips the per-type guarantee when requireEach is false", () => {
    let calls = 0;
    const fake = (max: number) => {
      calls += 1;
      return calls % max;
    };
    const password = generatePassword({ ...baseOptions, symbols: false, requireEach: false }, fake);
    expect(password).toHaveLength(16);
    expect([...password].every((c) => selectedCharsets(baseOptions).join("").includes(c))).toBe(true);
  });

  it("rejects impossible options", () => {
    expect(() => generatePassword({ ...baseOptions, lowercase: false, uppercase: false, digits: false, symbols: false })).toThrow(
      /at least one character type/i,
    );
    expect(() => generatePassword({ ...baseOptions, length: 3 })).toThrow(/shorter than/i);
    expect(() => generatePassword({ ...baseOptions, length: 0 })).toThrow(/between 1 and 1024/i);
    expect(() => generatePassword({ ...baseOptions, length: 2000 })).toThrow(/between 1 and 1024/i);
  });

  it("produces random-looking output across calls", () => {
    const seen = new Set<string>();
    for (let run = 0; run < 10; run += 1) seen.add(generatePassword(baseOptions));
    expect(seen.size).toBe(10);
  });
});

describe("cryptoRandomInt", () => {
  it("stays within range and covers a small range", () => {
    const seen = new Set<number>();
    for (let run = 0; run < 200; run += 1) {
      const value = cryptoRandomInt(6);
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(6);
      seen.add(value);
    }
    expect(seen.size).toBeGreaterThan(1);
    expect(cryptoRandomInt(1)).toBe(0);
  });

  it("rejects bad bounds", () => {
    expect(() => cryptoRandomInt(0)).toThrow(RangeError);
    expect(() => cryptoRandomInt(2.5)).toThrow(RangeError);
  });
});
