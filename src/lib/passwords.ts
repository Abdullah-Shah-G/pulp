/** Cryptographically random password generation and entropy estimates. */

export interface CharsetOptions {
  lowercase: boolean;
  uppercase: boolean;
  digits: boolean;
  symbols: boolean;
  avoidAmbiguous: boolean;
}

export interface PasswordOptions extends CharsetOptions {
  length: number;
  /** Guarantee at least one character from every selected set. */
  requireEach?: boolean;
}

export const CHARSET_POOLS = {
  lowercase: "abcdefghijklmnopqrstuvwxyz",
  uppercase: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  digits: "0123456789",
  symbols: "!@#$%^&*()-_=+[]{};:,.?/",
} as const;

/** Characters that are easy to confuse when reading a password aloud or by hand. */
export const AMBIGUOUS_CHARACTERS = "il1Lo0O";

export type CharsetKey = keyof typeof CHARSET_POOLS;

/** Selected character sets after removing ambiguous characters, in a stable order. */
export function selectedCharsets(options: CharsetOptions): string[] {
  const sets: string[] = [];
  for (const key of ["lowercase", "uppercase", "digits", "symbols"] as const) {
    if (!options[key]) continue;
    let pool: string = CHARSET_POOLS[key];
    if (options.avoidAmbiguous) {
      pool = [...pool].filter((character) => !AMBIGUOUS_CHARACTERS.includes(character)).join("");
    }
    if (pool.length > 0) sets.push(pool);
  }
  return sets;
}

export function passwordEntropy(length: number, alphabetSize: number): number {
  if (length <= 0 || alphabetSize <= 1) return 0;
  return length * Math.log2(alphabetSize);
}

export interface PasswordPoolInfo {
  alphabetSize: number;
  setCount: number;
  entropyBits: number;
}

export function passwordPoolInfo(options: PasswordOptions): PasswordPoolInfo {
  const sets = selectedCharsets(options);
  const alphabetSize = sets.join("").length;
  const length = Math.max(0, Math.floor(options.length));
  return { alphabetSize, setCount: sets.length, entropyBits: passwordEntropy(length, alphabetSize) };
}

export interface Strength {
  label: "Weak" | "Fair" | "Good" | "Strong" | "Very strong";
  tone: "weak" | "fair" | "good" | "strong" | "very-strong";
}

export function strengthLabel(bits: number): Strength {
  if (bits < 35) return { label: "Weak", tone: "weak" };
  if (bits < 55) return { label: "Fair", tone: "fair" };
  if (bits < 75) return { label: "Good", tone: "good" };
  if (bits < 100) return { label: "Strong", tone: "strong" };
  return { label: "Very strong", tone: "very-strong" };
}

/** Uniform random integer in [0, max) using rejection sampling (no modulo bias). */
export function cryptoRandomInt(max: number): number {
  if (!Number.isInteger(max) || max <= 0 || max > 4294967296) {
    throw new RangeError("max must be an integer between 1 and 2^32");
  }
  if (max === 1) return 0;
  const limit = Math.floor(4294967296 / max) * max;
  const buffer = new Uint32Array(1);
  for (;;) {
    globalThis.crypto.getRandomValues(buffer);
    const value = buffer[0]!;
    if (value < limit) return value % max;
  }
}

/**
 * Generate a password using the supplied randomness source (defaults to
 * Web Crypto). Pass a fake `randomInt` in tests to make the result predictable.
 */
export function generatePassword(
  options: PasswordOptions,
  randomInt: (max: number) => number = cryptoRandomInt,
): string {
  const length = Math.floor(options.length);
  if (!Number.isFinite(length) || length < 1 || length > 1024) {
    throw new Error("Choose a length between 1 and 1024 characters.");
  }
  const sets = selectedCharsets(options);
  if (sets.length === 0) {
    throw new Error("Pick at least one character type — letters, digits or symbols.");
  }
  const requireEach = options.requireEach ?? true;
  if (requireEach && sets.length > length) {
    throw new Error("That length is shorter than the number of selected character types. Make it longer or pick fewer types.");
  }
  const pool = sets.join("");
  const characters: string[] = [];
  if (requireEach) {
    for (const set of sets) {
      characters.push(set[randomInt(set.length)]!);
    }
  }
  while (characters.length < length) {
    characters.push(pool[randomInt(pool.length)]!);
  }
  // Fisher–Yates shuffle so the guaranteed characters aren't always first.
  for (let index = characters.length - 1; index > 0; index -= 1) {
    const swap = randomInt(index + 1);
    const current = characters[index]!;
    characters[index] = characters[swap]!;
    characters[swap] = current;
  }
  return characters.join("");
}
