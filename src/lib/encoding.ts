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
