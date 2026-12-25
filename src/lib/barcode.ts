/**
 * Self-contained 1D barcode encoders and SVG/PNG renderers.
 * Formats: Code 128 (auto B/C), EAN-13, UPC-A, EAN-8, Code 39 and ITF-14.
 * Pure string maths — no DOM, no dependency, no network.
 */

export type BarcodeFormat = "code128" | "ean13" | "upca" | "ean8" | "code39" | "itf14";

export interface BarcodeFormatInfo {
  id: BarcodeFormat;
  label: string;
  hint: string;
  sample: string;
  placeholder: string;
}

export const BARCODE_FORMATS: BarcodeFormatInfo[] = [
  { id: "code128", label: "Code 128", hint: "Full ASCII (letters, digits, punctuation); digits compress automatically in mode C.", sample: "ALLFORONE-2026", placeholder: "Any text, e.g. ORDER-1042" },
  { id: "ean13", label: "EAN-13", hint: "12 or 13 digits. The 13th check digit is computed if you enter 12.", sample: "590123412345", placeholder: "12 digits, e.g. 590123412345" },
  { id: "upca", label: "UPC-A", hint: "11 or 12 digits. The 12th check digit is computed if you enter 11.", sample: "03600029145", placeholder: "11 digits, e.g. 03600029145" },
  { id: "ean8", label: "EAN-8", hint: "7 or 8 digits. The 8th check digit is computed if you enter 7.", sample: "9638507", placeholder: "7 digits, e.g. 9638507" },
  { id: "code39", label: "Code 39", hint: "Digits, A–Z, space and - . $ / + % only; optional mod-43 check digit.", sample: "CODE-39", placeholder: "e.g. CODE-39" },
  { id: "itf14", label: "ITF-14", hint: "13 or 14 digits (shipping cartons). The 14th check digit is computed if you enter 13.", sample: "1540014128876", placeholder: "13 digits, e.g. 1540014128876" },
];

export interface BarcodeResult {
  format: BarcodeFormat;
  /** The encoded data after normalisation (check digit may have been added). */
  text: string;
  /** Text printed under the bars (EAN/UPC include the check digit). */
  displayText: string;
  /** Module string: "1" is a bar, "0" is a space. */
  bits: string;
  /** Narrow module width used by the renderer. */
  moduleCount: number;
  error: string | null;
}

function fail(format: BarcodeFormat, error: string): BarcodeResult {
  return { format, text: "", displayText: "", bits: "", moduleCount: 0, error };
}

/* ------------------------------------------------------------------ */
/* Code 128                                                            */
/* ------------------------------------------------------------------ */

export const CODE128_PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];

/** Expand one Code 128 pattern (bar/space widths) into modules. */
function expandWidths(pattern: string): string {
  let bits = "";
  for (let index = 0; index < pattern.length; index += 1) {
    bits += (index % 2 === 0 ? "1" : "0").repeat(Number(pattern[index]!));
  }
  return bits;
}

const CODE128_START_B = 104;
const CODE128_START_C = 105;
const CODE128_CODE_B = 100;
const CODE128_CODE_C = 99;
const CODE128_STOP = 106;

function code128ValueB(character: string): number {
  const code = character.charCodeAt(0);
  if (code >= 32 && code <= 126) return code - 32;
  if (code < 32) return code + 64; // control characters map to 64..95
  throw new Error(`Code 128 can only encode standard ASCII characters (0–127); "${character}" isn't supported.`);
}

function encodeCode128(text: string): { bits: string; error: string | null } {
  if (text.length === 0) return { bits: "", error: "Enter some text to encode." };
  for (const character of text) {
    if (character.charCodeAt(0) > 127) {
      return { bits: "", error: `Code 128 supports ASCII only — "${character}" can't be encoded. Use Code 39 for A–Z, digits and - . $ / + % or stick to ASCII text.` };
    }
  }
  const codes: number[] = [];
  // Pick Code C at the start when the whole string is digits and even length (or leading even run >= 4 digits).
  const leadingDigits = /^\d+/.exec(text)?.[0].length ?? 0;
  let mode: "B" | "C" = leadingDigits >= 4 && leadingDigits % 2 === 0 ? "C" : "B";
  codes.push(mode === "C" ? CODE128_START_C : CODE128_START_B);
  let index = 0;
  while (index < text.length) {
    const remainingDigits = /^\d+/.exec(text.slice(index))?.[0].length ?? 0;
    if (mode === "B" && remainingDigits >= 4) {
      // Even-sized digit run: switch to C for as many digit pairs as possible.
      const pairCount = Math.floor(remainingDigits / 2);
      if (pairCount > 0) {
        codes.push(CODE128_CODE_C);
        mode = "C";
        continue;
      }
    }
    if (mode === "C") {
      if (remainingDigits >= 2) {
        const value = Number(text.slice(index, index + 2));
        if (!Number.isInteger(value) || value < 0 || value > 99) return { bits: "", error: "Invalid digit pair for Code 128 mode C." };
        codes.push(value);
        index += 2;
        continue;
      }
      // Odd digit or non-digit: go back to B.
      codes.push(CODE128_CODE_B);
      mode = "B";
      continue;
    }
    codes.push(code128ValueB(text[index]!));
    index += 1;
  }
  let checksum = codes[0]!;
  for (let position = 1; position < codes.length; position += 1) checksum += codes[position]! * position;
  const check = checksum % 103;
  codes.push(check, CODE128_STOP);
  return { bits: codes.map((value) => expandWidths(CODE128_PATTERNS[value]!)).join(""), error: null };
}

/* ------------------------------------------------------------------ */
/* EAN / UPC                                                           */
/* ------------------------------------------------------------------ */

const EAN_L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const EAN_G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
const EAN_R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"];
const EAN_PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

/** EAN/UPC check digit for a digit string without its check digit. */
export function eanCheckDigit(digitsWithoutCheck: string): number {
  // Weights alternate 3 and 1 from the rightmost payload digit backwards.
  // For even-length payloads (EAN-13's 12 digits) the leftmost weight is 1;
  // for odd-length payloads (UPC-A 11, EAN-8 7, ITF-14 13) it is 3.
  let sum = 0;
  const startWeight = digitsWithoutCheck.length % 2 === 0 ? 1 : 3;
  for (let index = 0; index < digitsWithoutCheck.length; index += 1) {
    const weight = (index % 2 === 0 ? startWeight : 4 - startWeight);
    sum += Number(digitsWithoutCheck[index]!) * weight;
  }
  return (10 - (sum % 10)) % 10;
}

function encodeEan13(input: string): { bits: string; text: string; error: string | null } {
  const digits = input.replace(/[\s-]/g, "");
  if (!/^\d+$/.test(digits)) return { bits: "", text: "", error: "EAN-13 needs digits only." };
  if (digits.length !== 12 && digits.length !== 13) return { bits: "", text: "", error: `EAN-13 needs 12 digits (check digit is added) or 13 digits (check digit is verified) — you entered ${digits.length}.` };
  let text = digits;
  if (digits.length === 12) text = `${digits}${eanCheckDigit(digits)}`;
  else if (digits[12] !== String(eanCheckDigit(digits.slice(0, 12)))) {
    return { bits: "", text: "", error: `The EAN-13 check digit should be ${eanCheckDigit(digits.slice(0, 12))}, not ${digits[12]}. Enter 12 digits and it will be added for you.` };
  }
  const first = Number(text[0]);
  const parity = EAN_PARITY[first]!;
  let bits = "101"; // left guard
  for (let index = 1; index <= 6; index += 1) {
    const digit = Number(text[index]);
    bits += (parity[index - 1] === "L" ? EAN_L : EAN_G)[digit]!;
  }
  bits += "01010"; // centre guard
  for (let index = 7; index <= 12; index += 1) bits += EAN_R[Number(text[index])]!;
  bits += "101"; // right guard
  return { bits, text, error: null };
}

function encodeUpcA(input: string): { bits: string; text: string; error: string | null } {
  const digits = input.replace(/[\s-]/g, "");
  if (!/^\d+$/.test(digits)) return { bits: "", text: "", error: "UPC-A needs digits only." };
  if (digits.length !== 11 && digits.length !== 12) return { bits: "", text: "", error: `UPC-A needs 11 digits (check digit is added) or 12 digits (check digit is verified) — you entered ${digits.length}.` };
  let text = digits;
  // UPC-A shares the EAN-13 weighting when the 11-digit payload is odd length:
  // weights from the right are 3,1,3,...,3 (11 digits: 3 at positions 1,3,5,7,9,11).
  if (digits.length === 11) text = `${digits}${eanCheckDigit(digits)}`;
  else if (digits[11] !== String(eanCheckDigit(digits.slice(0, 11)))) {
    return { bits: "", text: "", error: `The UPC-A check digit should be ${eanCheckDigit(digits.slice(0, 11))}, not ${digits[11]}. Enter 11 digits and it will be added for you.` };
  }
  // UPC-A is drawn as EAN-13 with a leading 0: 101 + six L codes + 01010 + six R codes + 101.
  let bits = "101";
  for (let index = 0; index < 6; index += 1) bits += EAN_L[Number(text[index])]!;
  bits += "01010";
  for (let index = 6; index < 12; index += 1) bits += EAN_R[Number(text[index])]!;
  bits += "101";
  return { bits, text, error: null };
}

function encodeEan8(input: string): { bits: string; text: string; error: string | null } {
  const digits = input.replace(/[\s-]/g, "");
  if (!/^\d+$/.test(digits)) return { bits: "", text: "", error: "EAN-8 needs digits only." };
  if (digits.length !== 7 && digits.length !== 8) return { bits: "", text: "", error: `EAN-8 needs 7 digits (check digit is added) or 8 digits (check digit is verified) — you entered ${digits.length}.` };
  let text = digits;
  if (digits.length === 7) text = `${digits}${eanCheckDigit(digits)}`;
  else if (digits[7] !== String(eanCheckDigit(digits.slice(0, 7)))) {
    return { bits: "", text: "", error: `The EAN-8 check digit should be ${eanCheckDigit(digits.slice(0, 7))}, not ${digits[7]}. Enter 7 digits and it will be added for you.` };
  }
  let bits = "101";
  for (let index = 0; index < 4; index += 1) bits += EAN_L[Number(text[index])]!;
  bits += "01010";
  for (let index = 4; index < 8; index += 1) bits += EAN_R[Number(text[index])]!;
  bits += "101";
  return { bits, text, error: null };
}

/* ------------------------------------------------------------------ */
/* Code 39                                                             */
/* ------------------------------------------------------------------ */

const CODE39_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%";
const CODE39_PATTERNS: Record<string, string> = {
  "0": "000110100", "1": "100100001", "2": "001100001", "3": "101100000", "4": "000110001",
  "5": "100110000", "6": "001110000", "7": "000100101", "8": "100100100", "9": "001100100",
  A: "100001001", B: "001001001", C: "101001000", D: "000011001", E: "100011000", F: "001011000",
  G: "000001101", H: "100001100", I: "001001100", J: "000011100", K: "100000011", L: "001000011",
  M: "101000010", N: "000010011", O: "100010010", P: "001010010", Q: "000000111", R: "100000110",
  S: "001000110", T: "000010110", U: "110000001", V: "011000001", W: "111000000", X: "010010001",
  Y: "110010000", Z: "011010000", "-": "010000101", ".": "110000100", " ": "011000100",
  $: "010101000", "/": "010100010", "+": "010001010", "%": "000101010", "*": "010010100",
};

function code39Symbol(character: string): string {
  const pattern = CODE39_PATTERNS[character]!;
  let bits = "";
  for (let index = 0; index < pattern.length; index += 1) {
    const width = pattern[index] === "1" ? 3 : 1;
    bits += (index % 2 === 0 ? "1" : "0").repeat(width);
  }
  return bits;
}

function encodeCode39(input: string, addCheckDigit: boolean): { bits: string; text: string; error: string | null } {
  if (input.length === 0) return { bits: "", text: "", error: "Enter some text to encode." };
  const upper = input.toUpperCase();
  for (const character of upper) {
    if (!CODE39_ALPHABET.includes(character)) {
      return {
        bits: "",
        text: "",
        error: `Code 39 can't encode "${character}". Allowed characters are A–Z, 0–9, space and - . $ / + %.`,
      };
    }
  }
  let text = upper;
  if (addCheckDigit) {
    let sum = 0;
    for (const character of text) sum += CODE39_ALPHABET.indexOf(character);
    text += CODE39_ALPHABET[sum % 43]!;
  }
  const parts: string[] = [];
  parts.push(code39Symbol("*"));
  for (const character of text) parts.push("0", code39Symbol(character));
  parts.push("0", code39Symbol("*"));
  return { bits: parts.join(""), text, error: null };
}

/* ------------------------------------------------------------------ */
/* ITF-14                                                              */
/* ------------------------------------------------------------------ */

const ITF_PATTERNS = ["00110", "10001", "01001", "11000", "00101", "10100", "01100", "00011", "10010", "01010"];

function encodeItf14(input: string): { bits: string; text: string; error: string | null } {
  const digits = input.replace(/[\s-]/g, "");
  if (!/^\d+$/.test(digits)) return { bits: "", text: "", error: "ITF-14 needs digits only." };
  if (digits.length !== 13 && digits.length !== 14) return { bits: "", text: "", error: `ITF-14 needs 13 digits (check digit is added) or 14 digits (check digit is verified) — you entered ${digits.length}.` };
  let text = digits;
  if (digits.length === 13) text = `${digits}${eanCheckDigit(digits)}`;
  else if (digits[13] !== String(eanCheckDigit(digits.slice(0, 13)))) {
    return { bits: "", text: "", error: `The ITF-14 check digit should be ${eanCheckDigit(digits.slice(0, 13))}, not ${digits[13]}. Enter 13 digits and it will be added for you.` };
  }
  // Start pattern: narrow bar, narrow space, narrow bar, narrow space (1010).
  let bits = "1010";
  for (let index = 0; index < text.length; index += 2) {
    const bars = ITF_PATTERNS[Number(text[index])]!;
    const spaces = ITF_PATTERNS[Number(text[index + 1])]!;
    for (let element = 0; element < 5; element += 1) {
      bits += "1".repeat(bars[element] === "1" ? 3 : 1);
      bits += "0".repeat(spaces[element] === "1" ? 3 : 1);
    }
  }
  // Stop pattern: wide bar, narrow space, narrow bar (11101).
  bits += "11101";
  return { bits, text, error: null };
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

export interface EncodeOptions {
  /** Code 39 only: append the mod-43 check digit. */
  code39CheckDigit?: boolean;
}

/** Encode text in the chosen barcode format. Check digits are computed/validated. */
export function encodeBarcode(format: BarcodeFormat, rawText: string, options: EncodeOptions = {}): BarcodeResult {
  const text = rawText;
  if (format === "code128") {
    const encoded = encodeCode128(text);
    if (encoded.error) return fail(format, encoded.error);
    return { format, text, displayText: text, bits: encoded.bits, moduleCount: encoded.bits.length, error: null };
  }
  if (format === "code39") {
    const encoded = encodeCode39(text, options.code39CheckDigit ?? false);
    if (encoded.error) return fail(format, encoded.error);
    return { format, text: encoded.text, displayText: encoded.text, bits: encoded.bits, moduleCount: encoded.bits.length, error: null };
  }
  if (format === "ean13") {
    const encoded = encodeEan13(text);
    if (encoded.error) return fail(format, encoded.error);
    return { format, text: encoded.text, displayText: encoded.text, bits: encoded.bits, moduleCount: encoded.bits.length, error: null };
  }
  if (format === "upca") {
    const encoded = encodeUpcA(text);
    if (encoded.error) return fail(format, encoded.error);
    return { format, text: encoded.text, displayText: encoded.text, bits: encoded.bits, moduleCount: encoded.bits.length, error: null };
  }
  if (format === "ean8") {
    const encoded = encodeEan8(text);
    if (encoded.error) return fail(format, encoded.error);
    return { format, text: encoded.text, displayText: encoded.text, bits: encoded.bits, moduleCount: encoded.bits.length, error: null };
  }
  const encoded = encodeItf14(text);
  if (encoded.error) return fail(format, encoded.error);
  return { format, text: encoded.text, displayText: encoded.text, bits: encoded.bits, moduleCount: encoded.bits.length, error: null };
}

export interface BarcodeRenderOptions {
  /** Width of one narrow module in SVG user units. */
  moduleWidth: number;
  /** Bar height in the same units. */
  barHeight: number;
  /** Quiet zone in modules on each side. */
  quietModules: number;
  /** Bar colour (CSS colour). */
  color: string;
  /** Background colour, or "transparent". */
  background: string;
  showText: boolean;
  fontSize: number;
}

export const DEFAULT_RENDER_OPTIONS: BarcodeRenderOptions = {
  moduleWidth: 2,
  barHeight: 90,
  quietModules: 10,
  color: "#0c100f",
  background: "#ffffff",
  showText: true,
  fontSize: 14,
};

function clampRender(options: BarcodeRenderOptions): BarcodeRenderOptions {
  const num = (value: number, min: number, max: number, fallback: number) => (Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback);
  return {
    moduleWidth: num(options.moduleWidth, 0.5, 12, 2),
    barHeight: num(options.barHeight, 20, 400, 90),
    quietModules: num(options.quietModules, 0, 40, 10),
    color: options.color || "#0c100f",
    background: options.background || "transparent",
    showText: options.showText,
    fontSize: num(options.fontSize, 8, 48, 14),
  };
}

export interface SvgRender {
  svg: string;
  widthPx: number;
  heightPx: number;
  /** Module run-length rect positions for canvas drawing. */
  bars: Array<{ x: number; width: number }>;
  quietModules: number;
  options: BarcodeRenderOptions;
}

/** Build the bar rectangles in module units (without quiet zone). */
export function barRuns(bits: string): Array<{ x: number; width: number }> {
  const runs: Array<{ x: number; width: number }> = [];
  let index = 0;
  while (index < bits.length) {
    if (bits[index] !== "1") {
      index += 1;
      continue;
    }
    let end = index;
    while (end < bits.length && bits[end] === "1") end += 1;
    runs.push({ x: index, width: end - index });
    index = end;
  }
  return runs;
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Render an encoded barcode as a standalone SVG string plus canvas geometry. */
export function renderBarcodeSvg(result: BarcodeResult, render: Partial<BarcodeRenderOptions> = {}): SvgRender | null {
  if (result.error || result.bits.length === 0) return null;
  const options = clampRender({ ...DEFAULT_RENDER_OPTIONS, ...render });
  const quiet = options.quietModules;
  const totalModules = result.bits.length + quiet * 2;
  const width = totalModules * options.moduleWidth;
  const bars = barRuns(result.bits);
  const height = options.barHeight + (options.showText ? Math.ceil(options.fontSize * 1.6) + 4 : 0);
  const barColor = escapeXml(options.color);
  const rects = bars
    .map((bar) => `<rect x="${(bar.x + quiet) * options.moduleWidth}" y="0" width="${bar.width * options.moduleWidth}" height="${options.barHeight}"/>`)
    .join("");
  const background = options.background && options.background !== "transparent" ? `<rect width="${width}" height="${height}" fill="${escapeXml(options.background)}"/>` : "";
  const text = options.showText
    ? `<text x="${width / 2}" y="${options.barHeight + options.fontSize + 2}" text-anchor="middle" font-family="ui-monospace, 'DM Mono', Menlo, Consolas, monospace" font-size="${options.fontSize}" letter-spacing="1" fill="${barColor}">${escapeXml(result.displayText)}</text>`
    : "";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(result.text)} barcode">` +
    background +
    `<g fill="${barColor}">${rects}</g>` +
    text +
    `</svg>`;
  return { svg, widthPx: width, heightPx: height, bars, quietModules: quiet, options };
}

/** Pixel geometry for drawing an encoded barcode on a canvas. */
export function barcodeCanvasPlan(result: BarcodeResult, render: Partial<BarcodeRenderOptions> = {}, scale = 1): { width: number; height: number; bars: Array<{ x: number; width: number }>; quiet: number; options: BarcodeRenderOptions } | null {
  if (result.error || result.bits.length === 0) return null;
  const options = clampRender({ ...DEFAULT_RENDER_OPTIONS, ...render });
  const modulePx = Math.max(1, Math.round(options.moduleWidth * scale));
  const quietPx = options.quietModules * modulePx;
  const width = (result.bits.length + options.quietModules * 2) * modulePx;
  const barHeight = Math.round(options.barHeight * scale);
  const textHeight = options.showText ? Math.round(options.fontSize * 1.6) + 4 : 0;
  const height = barHeight + textHeight;
  return {
    width,
    height,
    bars: barRuns(result.bits).map((bar) => ({ x: quietPx + bar.x * modulePx, width: bar.width * modulePx })),
    quiet: quietPx,
    options: { ...options, moduleWidth: modulePx, barHeight },
  };
}

/** Parse a bulk list: one code per line; blank lines ignored, optional "label, code" pairs. */
export function parseBulkLines(text: string): Array<{ label: string; value: string }> {
  const out: Array<{ label: string; value: string }> = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.length === 0) continue;
    const comma = line.indexOf(",");
    if (comma > 0) {
      const label = line.slice(0, comma).trim();
      const value = line.slice(comma + 1).trim();
      if (value.length > 0) out.push({ label, value });
    } else {
      out.push({ label: "", value: line });
    }
  }
  return out;
}

/** Filesystem-safe name for a barcode file. */
export function barcodeFileName(label: string, value: string, extension: string): string {
  const safeLabel = label.replace(/[^a-z0-9._-]+/gi, "-").replace(/^-+|-+$/g, "");
  const safeValue = value.replace(/[^a-z0-9._-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 24);
  const stem = safeLabel || safeValue || "barcode";
  return `allforone-barcode-${stem}.${extension}`;
}
