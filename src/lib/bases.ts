/**
 * Pure number-base, Roman numeral and aspect-ratio helpers for the unit &
 * base converters. No DOM, no BigInt-free limits: integers use BigInt so
 * large binary/hex values stay exact.
 */

export type BaseId = "bin" | "oct" | "dec" | "hex" | "b32" | "b36";

export interface BaseDef {
  id: BaseId;
  label: string;
  radix: number;
  prefix: string;
}

export const BASES: BaseDef[] = [
  { id: "bin", label: "Binary (base 2)", radix: 2, prefix: "0b" },
  { id: "oct", label: "Octal (base 8)", radix: 8, prefix: "0o" },
  { id: "dec", label: "Decimal (base 10)", radix: 10, prefix: "" },
  { id: "hex", label: "Hexadecimal (base 16)", radix: 16, prefix: "0x" },
  { id: "b32", label: "Base 32", radix: 32, prefix: "" },
  { id: "b36", label: "Base 36", radix: 36, prefix: "" },
];

export function getBase(id: BaseId): BaseDef {
  return BASES.find((base) => base.id === id) ?? BASES[2]!;
}

export interface ParsedInteger {
  /** Exact signed integer value, or null when the input isn't a whole number in that base. */
  value: bigint | null;
  error: string | null;
  /** True when the input had a fractional part or exponent. */
  fractional: boolean;
}

/**
 * Parse an integer in the given base. Accepts an optional sign, underscores
 * inside digits (grouping), surrounding whitespace, and the matching 0b/0o/0x
 * prefix. Fractional or non-integer input returns a friendly error plus
 * `fractional: true` so the UI can fall back to floating-point conversion.
 */
export function parseIntegerBase(raw: string, radix: number): ParsedInteger {
  const input = raw.trim().replace(/[\s_]+/g, "");
  if (input.length === 0) return { value: null, error: null, fractional: false };
  if (radix < 2 || radix > 36 || !Number.isInteger(radix)) return { value: null, error: "Base must be between 2 and 36.", fractional: false };
  let text = input;
  let sign = 1n;
  if (text.startsWith("+") || text.startsWith("-")) {
    sign = text.startsWith("-") ? -1n : 1n;
    text = text.slice(1);
  }
  const lower = text.toLowerCase();
  if ((radix === 2 && lower.startsWith("0b")) || (radix === 8 && lower.startsWith("0o")) || (radix === 16 && lower.startsWith("0x")) || (radix === 10 && lower.startsWith("0d"))) {
    text = text.slice(2);
  }
  if (text.length === 0) return { value: null, error: "There are no digits after the sign or prefix.", fractional: false };
  // Fractional input gets its own flag so the UI can show a different note from an invalid-digit error.
  if (text.includes(".") || (/e[+-]?\d+$/i.test(text) && radix === 10)) {
    return { value: null, error: "Use a whole number for exact base conversion, or switch to decimal for fractions.", fractional: true };
  }
  const digits = "0123456789abcdefghijklmnopqrstuvwxyz".slice(0, radix);
  for (const character of text.toLowerCase()) {
    if (!digits.includes(character)) {
      return { value: null, error: `"${character}" isn't a valid digit in base ${radix}.`, fractional: false };
    }
  }
  // Accumulate in the actual radix so any base 2..36 stays exact, including
  // values far beyond Number.MAX_SAFE_INTEGER.
  let acc = 0n;
  for (const character of text.toLowerCase()) acc = acc * BigInt(radix) + BigInt(digits.indexOf(character));
  return { value: sign * acc, error: null, fractional: false };
}

/** Format a signed BigInt in a base 2..36 with upper-case hex and optional grouping. */
export function formatIntegerBase(value: bigint, radix: number, options: { uppercase?: boolean; group?: boolean; prefix?: boolean } = {}): string {
  if (radix < 2 || radix > 36 || !Number.isInteger(radix)) throw new Error("Base must be between 2 and 36.");
  const negative = value < 0n;
  let abs = negative ? -value : value;
  const digits = "0123456789abcdefghijklmnopqrstuvwxyz";
  let out = "";
  if (abs === 0n) out = "0";
  while (abs > 0n) {
    out = digits[Number(abs % BigInt(radix))]! + out;
    abs /= BigInt(radix);
  }
  if (options.uppercase) out = out.toUpperCase();
  if (options.group) {
    const size = radix === 2 ? 4 : radix === 10 ? 3 : radix === 16 ? 4 : 0;
    if (size > 0 && out.length > size) {
      const parts: string[] = [];
      for (let end = out.length; end > 0; end -= size) parts.unshift(out.slice(Math.max(0, end - size), end));
      out = parts.join(" ");
    }
  }
  if (options.prefix) {
    const prefix = radix === 2 ? "0b" : radix === 8 ? "0o" : radix === 16 ? "0x" : "";
    out = `${prefix}${out}`;
  }
  return negative ? `-${out}` : out;
}

/** Convert a non-negative integer to a Roman numeral (1..3,999,999). */
export function toRoman(value: number): { roman: string; error: string | null } {
  if (!Number.isInteger(value)) return { roman: "", error: "Roman numerals only represent whole numbers." };
  if (value < 1) return { roman: "", error: "Roman numerals start at 1 — zero and negatives have no standard form." };
  if (value > 3_999_999) return { roman: "", error: "That's too large for standard Roman numerals (max 3,999,999)." };
  // Large values use a combining overline after the base letter (e.g. I + U+0304).
  const M = "M\u0304";
  const C = "C\u0304";
  const D = "D\u0304";
  const L = "L\u0304";
  const X = "X\u0304";
  const V = "V\u0304";
  const I = "I\u0304";
  const table: Array<[number, string]> = [
    [1_000_000, M], [900_000, `${C}${M}`], [500_000, D], [400_000, `${C}${D}`], [100_000, C],
    [90_000, `${X}${C}`], [50_000, L], [40_000, `${X}${L}`], [10_000, X],
    [9_000, `${I}${X}`], [5_000, V], [4_000, `${I}${V}`], [1_000, "M"],
    [900, "CM"], [500, "D"], [400, "CD"], [100, "C"],
    [90, "XC"], [50, "L"], [40, "XL"], [10, "X"],
    [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
  ];
  let remaining = value;
  let roman = "";
  for (const [amount, symbol] of table) {
    while (remaining >= amount) {
      roman += symbol;
      remaining -= amount;
    }
  }
  return { roman, error: null };
}

/** Parse a standard Roman numeral (case-insensitive, allowing overlines for large values). */
export function fromRoman(raw: string): { value: number | null; error: string | null } {
  const input = raw.trim().toUpperCase();
  if (input.length === 0) return { value: null, error: null };
  const values: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  // Overline combining mark after a letter multiplies that letter by 1000.
  let total = 0;
  const tokens: Array<{ value: number; char: string }> = [];
  const rawChars = [...input];
  for (let index = 0; index < rawChars.length; index += 1) {
    const char = rawChars[index]!;
    const base = values[char];
    const overline = rawChars[index + 1] === "\u0304";
    if (overline) index += 1;
    if (base === undefined) {
      if (char === "\u0304") return { value: null, error: "A combining overline must follow a Roman letter (I, V, X, L, C, D or M)." };
      return { value: null, error: `"${char}" isn't a Roman numeral letter (I, V, X, L, C, D, M).` };
    }
    tokens.push({ value: base * (overline ? 1000 : 1), char });
  }
  for (let index = 0; index < tokens.length; index += 1) {
    const current = tokens[index]!.value;
    const next = tokens[index + 1]?.value ?? 0;
    total += current < next ? -current : current;
  }
  // Validate round-trip for standard numerals below 4,000, so "IIII" or "VV" are rejected.
  if (total < 4000) {
    const canonical = toRoman(total).roman;
    if (canonical !== tokens.map((token) => token.char).join("")) {
      return { value: null, error: `That isn't the standard form — ${total} is written as ${canonical || "?"}.` };
    }
  }
  if (total < 1 || total > 3_999_999) return { value: null, error: "Roman numerals must be between 1 and 3,999,999." };
  return { value: total, error: null };
}

export interface AspectRatio {
  /** Reduced width : height. */
  width: number;
  height: number;
  /** A readable label such as "16:9 widescreen" when the ratio matches a common preset, else "W:H". */
  label: string;
  /** Reduced ratio of a matching common preset (e.g. "21:9"), or null. */
  preset: string | null;
  decimal: number;
}

const COMMON_RATIOS: Array<{ w: number; h: number; label: string }> = [
  { w: 1, h: 1, label: "1:1 square" },
  { w: 4, h: 3, label: "4:3 classic" },
  { w: 3, h: 2, label: "3:2 photo" },
  { w: 16, h: 9, label: "16:9 widescreen" },
  { w: 16, h: 10, label: "16:10 laptop" },
  { w: 21, h: 9, label: "21:9 ultrawide" },
  { w: 9, h: 16, label: "9:16 vertical video" },
  { w: 4, h: 5, label: "4:5 social portrait" },
  { w: 2, h: 3, label: "2:3 portrait photo" },
  { w: 3, h: 4, label: "3:4 portrait" },
  { w: 5, h: 4, label: "5:4" },
  { w: 7, h: 5, label: "7:5" },
];

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y > 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

/** Simplify a width × height pair into a reduced aspect ratio with decimal and common label. */
export function simplifyAspect(widthRaw: number, heightRaw: number): { ratio: AspectRatio | null; error: string | null } {
  if (!Number.isFinite(widthRaw) || !Number.isFinite(heightRaw)) return { ratio: null, error: "Type a width and height to simplify the ratio." };
  if (widthRaw <= 0 || heightRaw <= 0) return { ratio: null, error: "Width and height must both be greater than zero." };
  // Scale fractional inputs to integers using their decimal precision.
  const decimals = Math.max(countDecimals(widthRaw), countDecimals(heightRaw));
  const factor = 10 ** Math.min(6, decimals);
  const w = Math.round(widthRaw * factor);
  const h = Math.round(heightRaw * factor);
  const divisor = gcd(w, h);
  const rw = w / divisor;
  const rh = h / divisor;
  const decimal = widthRaw / heightRaw;
  const match = COMMON_RATIOS.find((entry) => Math.abs(entry.w / entry.h - decimal) < 0.0005);
  return {
    ratio: { width: rw, height: rh, decimal, label: match?.label ?? `${rw}:${rh}`, preset: match ? `${match.w}:${match.h}` : null },
    error: null,
  };
}

function countDecimals(value: number): number {
  const text = value.toString();
  if (text.includes("e-")) return Number(text.split("e-")[1]) + 4;
  const dot = text.indexOf(".");
  return dot < 0 ? 0 : text.length - dot - 1;
}

/** Scale a dimension to a new width (or height) keeping the ratio. */
export function scaleAspect(width: number, height: number, newWidth?: number, newHeight?: number): { width: number; height: number } | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  if (newWidth !== undefined && Number.isFinite(newWidth) && newWidth > 0) {
    return { width: newWidth, height: (newWidth * height) / width };
  }
  if (newHeight !== undefined && Number.isFinite(newHeight) && newHeight > 0) {
    return { width: (newHeight * width) / height, height: newHeight };
  }
  return null;
}
