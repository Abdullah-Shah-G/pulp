/**
 * UTF-8 aware Base64 and URL encoding helpers. Pure functions; the browser's
 * btoa/atob only ever see Latin-1 binary strings so non-ASCII text round-trips.
 */

const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/** Decode Base64 (standard or URL-safe, with or without padding/whitespace). */
export function base64ToBytes(input: string): Uint8Array {
  const compact = input.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  if (compact.length === 0) return new Uint8Array();
  if (!BASE64_PATTERN.test(compact)) {
    throw new Error("That isn't valid Base64 — it contains characters outside A–Z, a–z, 0–9, +, / and =.");
  }
  const remainder = compact.length % 4;
  if (remainder === 1) {
    throw new Error("That Base64 is incomplete — check the end of the text.");
  }
  const unpadded = compact.replace(/=+$/, "");
  if (unpadded.length % 4 === 1) {
    throw new Error("That Base64 is incomplete — check the end of the text.");
  }
  const padded = unpadded + "=".repeat((4 - (unpadded.length % 4)) % 4);
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw new Error("That isn't valid Base64 — check for a stray = or missing characters.");
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export function encodeBase64Text(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text));
}

export interface DecodedBase64Text {
  text: string;
  /** False when the bytes weren't valid UTF-8 and were decoded with replacement characters. */
  validUtf8: boolean;
}

export function decodeBase64Text(input: string): DecodedBase64Text {
  const bytes = base64ToBytes(input);
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), validUtf8: true };
  } catch {
    return { text: new TextDecoder("utf-8").decode(bytes), validUtf8: false };
  }
}

/** Insert line breaks into a long Base64 string (PEM style). */
export function wrapBase64(text: string, width = 76): string {
  if (width <= 0 || text.length <= width) return text;
  const lines: string[] = [];
  for (let offset = 0; offset < text.length; offset += width) {
    lines.push(text.slice(offset, offset + width));
  }
  return lines.join("\n");
}

export function bytesToDataUrl(bytes: Uint8Array, mime = "application/octet-stream"): string {
  const type = mime.trim().length > 0 ? mime.trim() : "application/octet-stream";
  return `data:${type};base64,${bytesToBase64(bytes)}`;
}

export function textToDataUrl(text: string, mime = "text/plain"): string {
  return bytesToDataUrl(new TextEncoder().encode(text), mime);
}

/** "data:image/png;base64,..." → { mime: "image/png", bytes }. Returns null for non-data URLs. */
export function parseDataUrl(input: string): { mime: string; bytes: Uint8Array } | null {
  const match = /^data:([^,]*?),([\s\S]*)$/i.exec(input.trim());
  if (!match) return null;
  const meta = match[1] ?? "";
  const payload = match[2] ?? "";
  const isBase64 = /;base64$/i.test(meta);
  if (!isBase64) {
    return { mime: meta || "text/plain", bytes: new TextEncoder().encode(decodeURIComponent(payload)) };
  }
  const mime = meta.replace(/;base64$/i, "") || "application/octet-stream";
  return { mime, bytes: base64ToBytes(payload) };
}

export type UrlMode = "component" | "full";

/** Percent-encode text: `component` uses encodeURIComponent, `full` uses encodeURI. */
export function encodeUrlText(text: string, mode: UrlMode = "component"): string {
  return mode === "component" ? encodeURIComponent(text) : encodeURI(text);
}

export function decodeUrlText(text: string, mode: UrlMode = "component", plusAsSpace = false): string {
  const source = plusAsSpace ? text.replace(/\+/g, " ") : text;
  try {
    return mode === "component" ? decodeURIComponent(source) : decodeURI(source);
  } catch {
    throw new Error(
      "That doesn't decode as a URL — a stray % sign is the usual cause. A literal percent must be written %25.",
    );
  }
}

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/* ------------------------------------------------------------------ */
/* Image payloads in Base64 / Data URLs (for the preview + download).  */
/* ------------------------------------------------------------------ */

/** Identify common image containers from their magic bytes. */
export function sniffImageMime(bytes: Uint8Array): string | null {
  const starts = (...signature: number[]) => signature.every((value, index) => bytes[index] === value);
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (bytes.length >= 6) {
    const gif = String.fromCharCode(...bytes.subarray(0, 6));
    if (gif === "GIF87a" || gif === "GIF89a") return "image/gif";
  }
  if (bytes.length >= 12) {
    const riff = String.fromCharCode(...bytes.subarray(0, 4));
    const webp = String.fromCharCode(...bytes.subarray(8, 12));
    if (riff === "RIFF" && webp === "WEBP") return "image/webp";
  }
  if (starts(0x42, 0x4d)) return "image/bmp";
  if (starts(0x00, 0x00, 0x01, 0x00)) return "image/x-icon";
  if (bytes.length >= 12) {
    const ftyp = String.fromCharCode(...bytes.subarray(4, 8));
    const brand = String.fromCharCode(...bytes.subarray(8, 12));
    if (ftyp === "ftyp" && ["avif", "avis", "mif1", "heic", "heix"].includes(brand)) {
      return brand.startsWith("av") || brand === "mif1" ? "image/avif" : "image/heic";
    }
  }
  const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, 512)).trimStart().toLowerCase();
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "image/svg+xml";
  return null;
}

/* ------------------------------------------------------------------ */
/* HTML entities, hex and binary text encoders                         */
/* ------------------------------------------------------------------ */

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", copy: "©", reg: "®", trade: "™",
  hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•",
  middot: "·", deg: "°", plusmn: "±", times: "×", divide: "÷", frac12: "½", frac14: "¼", frac34: "¾",
  sup2: "²", sup3: "³", micro: "µ", para: "¶", sect: "§", laquo: "«", raquo: "»", cent: "¢", pound: "£",
  yen: "¥", euro: "€", larr: "←", uarr: "↑", rarr: "→", darr: "↓", harr: "↔", infin: "∞", ne: "≠",
  le: "≤", ge: "≥", asymp: "≈", minus: "−", radic: "√", sum: "∑", prod: "∏", alpha: "α", beta: "β",
  gamma: "γ", delta: "δ", pi: "π", sigma: "σ", omega: "ω", Omega: "Ω", Delta: "Δ", Sigma: "Σ", Pi: "Π",
  hearts: "♥", spades: "♠", clubs: "♣", diams: "♦", check: "✓", cross: "✗", star: "★", ensp: "\u2002",
  emsp: "\u2003", thinsp: "\u2009", zwj: "\u200d", zwnj: "\u200c", shy: "\u00ad",
};
const ASCII_ENTITY_NAMES: Record<string, string> = { "&": "amp", "<": "lt", ">": "gt", '"': "quot", "'": "apos" };
/** Reverse lookup without the ASCII five, which have their own canonical names above. */
const NAMED_ENTITY_LOOKUP = new Map<string, string>();
for (const [name, character] of Object.entries(NAMED_ENTITIES)) {
  if (character.length === 1 && character.charCodeAt(0) > 127 && !NAMED_ENTITY_LOOKUP.has(character)) NAMED_ENTITY_LOOKUP.set(character, name);
}

export type HtmlEntityMode = "special" | "nonAscii" | "all";

export interface HtmlEntityResult {
  output: string;
  replacements: number;
  error: string | null;
}

/** Encode text as HTML numeric/named character references. */
export function encodeHtmlEntities(text: string, mode: HtmlEntityMode = "special"): HtmlEntityResult {
  if (text.length === 0) return { output: "", replacements: 0, error: null };
  let output = "";
  let replacements = 0;
  for (const character of text) {
    const code = character.codePointAt(0)!;
    let replacement: string | null = null;
    if (mode === "all") {
      replacement = code > 127 ? `&#x${code.toString(16).toUpperCase()};` : `&#${code};`;
    } else if (character === "&" || character === "<" || character === ">" || character === '"' || character === "'") {
      // In "special" mode use the HTML4 named entities (&quot;, &amp;, &lt;, &gt;) and a numeric ref for the apostrophe.
      const name = ASCII_ENTITY_NAMES[character]!;
      replacement = name === "apos" ? "&#39;" : `&${name};`;
    } else if (mode === "nonAscii" && code > 127) {
      replacement = NAMED_ENTITY_LOOKUP.has(character) ? `&${NAMED_ENTITY_LOOKUP.get(character)};` : `&#${code};`;
    }
    if (replacement !== null && replacement !== character) {
      output += replacement;
      replacements += 1;
    } else {
      output += character;
    }
  }
  return { output, replacements, error: null };
}

/** Decode named and numeric HTML character references back to text. */
export function decodeHtmlEntities(text: string): HtmlEntityResult {
  if (text.length === 0) return { output: "", replacements: 0, error: null };
  let replacements = 0;
  const output = text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (whole: string, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return whole;
      replacements += 1;
      return String.fromCodePoint(code);
    }
    const named = NAMED_ENTITIES[body] ?? NAMED_ENTITIES[body.toLowerCase()];
    if (named === undefined) return whole;
    replacements += 1;
    return named;
  });
  return { output, replacements, error: null };
}

export type TextEncoding = "hex" | "binary";

/** Convert UTF-8 bytes of a string to hex or binary octets. */
export function encodeTextBytes(text: string, encoding: TextEncoding, options: { separator?: string; uppercase?: boolean; prefix?: boolean } = {}): { output: string; bytes: number; error: string | null } {
  if (text.length === 0) return { output: "", bytes: 0, error: null };
  const bytes = new TextEncoder().encode(text);
  const separator = options.separator ?? " ";
  const parts: string[] = [];
  for (const byte of bytes) {
    if (encoding === "hex") {
      const part = byte.toString(16).padStart(2, "0");
      parts.push(options.uppercase ? part.toUpperCase() : part);
    } else {
      parts.push(byte.toString(2).padStart(8, "0"));
    }
  }
  const prefix = options.prefix ? (encoding === "hex" ? "0x" : "0b") : "";
  return { output: parts.map((part) => `${prefix}${part}`).join(separator), bytes: bytes.length, error: null };
}

/** Parse hex, binary, or decimal byte groups back to UTF-8 text. */
export function decodeTextBytes(input: string, encoding: "hex" | "binary" | "decimal"): { output: string; bytes: number; error: string | null } {
  if (input.trim().length === 0) return { output: "", bytes: 0, error: null };
  const cleaned = input.trim().replace(/0x/gi, "").replace(/0b/gi, "");
  // Hex and binary groups must contain only their own digits; reject anything else explicitly.
  const body = encoding === "hex" ? cleaned.replace(/[\s,;:._-]+/g, " ") : encoding === "binary" ? cleaned.replace(/[\s,;:._-]+/g, " ") : cleaned.replace(/[\s,;:._-]+/g, " ");
  const allowed = encoding === "hex" ? /^[0-9a-fA-F ]+$/ : encoding === "binary" ? /^[01 ]+$/ : /^[0-9 ]+$/;
  if (!allowed.test(body)) {
    const bad = body.split(/[^0-9a-fA-F]/i).find((part) => part.length > 0 && encoding === "hex") ?? body.match(/[^0-9 ]+/)?.[0] ?? body;
    return { output: "", bytes: 0, error: encoding === "hex" ? `"${bad}" isn't a hex byte (use 00–FF, two digits per byte).` : encoding === "binary" ? `"${bad}" isn't binary (use only 0 and 1, up to 8 digits per byte).` : `"${bad}" isn't a decimal byte (0–255).` };
  }
  const tokens = body.split(" ").filter((token) => token.length > 0);
  // A single run with no separators is read as fixed-width groups (2 hex digits / 8 binary digits per byte).
  let groups: string[];
  if (tokens.length === 1 && encoding !== "decimal") {
    const raw = tokens[0]!;
    const width = encoding === "hex" ? 2 : 8;
    if (raw.length % width !== 0) {
      return { output: "", bytes: 0, error: encoding === "hex" ? "A continuous hex string needs an even number of digits (2 per byte)." : "A continuous binary string needs a multiple of 8 digits (one group per byte)." };
    }
    groups = raw.match(new RegExp(`.{${width}}`, "g")) ?? [];
  } else {
    groups = tokens;
  }
  const bytes = new Uint8Array(groups.length);
  for (let index = 0; index < groups.length; index += 1) {
    const token = groups[index]!;
    let value: number;
    if (encoding === "hex") {
      if (!/^[0-9a-fA-F]{1,2}$/.test(token)) return { output: "", bytes: 0, error: `"${token}" isn't a hex byte (use 00–FF, two digits per byte).` };
      value = Number.parseInt(token, 16);
    } else if (encoding === "binary") {
      if (!/^[01]{1,8}$/.test(token)) return { output: "", bytes: 0, error: `"${token}" isn't binary (use up to 8 digits of 0 and 1 per byte).` };
      value = Number.parseInt(token, 2);
    } else {
      if (!/^\d{1,3}$/.test(token) || Number(token) > 255) return { output: "", bytes: 0, error: `"${token}" isn't a decimal byte (0–255).` };
      value = Number(token);
    }
    bytes[index] = value;
  }
  try {
    const output = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    return { output, bytes: bytes.length, error: null };
  } catch (caught) {
    return { output: "", bytes: 0, error: caught instanceof Error ? caught.message : "Those bytes aren't valid UTF-8." };
  }
}

export function imageExtensionForMime(mime: string): string {
  const map: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/bmp": "bmp",
    "image/x-icon": "ico",
    "image/vnd.microsoft.icon": "ico",
    "image/avif": "avif",
    "image/heic": "heic",
    "image/svg+xml": "svg",
  };
  return map[mime.toLowerCase()] ?? "bin";
}

export interface Base64ImagePayload {
  bytes: Uint8Array;
  mime: string;
  /** Standard file extension for the detected type. */
  extension: string;
}

/**
 * Interpret pasted Base64 or a Data URL as an image, returning its bytes and
 * MIME type when the payload really looks like an image. Returns null for
 * plain text or unrecognised binary data.
 */
export function decodeBase64Image(input: string, maxBytes = 25 * 1024 * 1024): Base64ImagePayload | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;
  let bytes: Uint8Array;
  let declared: string | null = null;
  try {
    if (/^data:/i.test(trimmed)) {
      const parsed = parseDataUrl(trimmed);
      if (!parsed) return null;
      bytes = parsed.bytes;
      declared = parsed.mime.toLowerCase();
      if (!declared.startsWith("image/")) return null;
    } else {
      if (trimmed.length > Math.ceil((maxBytes * 4) / 3) + 1024) return null;
      bytes = base64ToBytes(trimmed);
    }
  } catch {
    return null;
  }
  if (bytes.length === 0 || bytes.length > maxBytes) return null;
  const sniffed = sniffImageMime(bytes);
  if (declared && declared.startsWith("image/")) {
    const mime = sniffed ?? declared;
    return { bytes, mime, extension: imageExtensionForMime(mime) };
  }
  if (!sniffed) return null;
  return { bytes, mime: sniffed, extension: imageExtensionForMime(sniffed) };
}
