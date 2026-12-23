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
