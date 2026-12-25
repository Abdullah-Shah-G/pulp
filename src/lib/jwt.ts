/**
 * Local JWT inspection: decode header/payload, describe the standard claims and
 * timestamps, and verify HMAC (HS256/384/512) signatures with Web Crypto. No
 * network, no key storage — the secret only lives in the page's memory.
 */

export type JwtAlgorithm = "HS256" | "HS384" | "HS512";

const HMAC_HASHES: Record<JwtAlgorithm, string> = {
  HS256: "SHA-256",
  HS384: "SHA-384",
  HS512: "SHA-512",
};

export const MAX_JWT_CHARS = 16 * 1024;

const BASE64URL = /^[A-Za-z0-9_-]*$/;

export function decodeBase64Url(value: string): Uint8Array {
  const clean = value.replace(/=+$/, "");
  if (!BASE64URL.test(clean)) throw new Error("This isn't valid Base64URL data.");
  const padded = clean + "=".repeat((4 - (clean.length % 4)) % 4);
  let binary: string;
  try {
    binary = atob(padded.replaceAll("-", "+").replaceAll("_", "/"));
  } catch {
    throw new Error("This isn't valid Base64URL data.");
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export interface DecodedJwt {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  /** Original three-part token after trimming an optional `Bearer ` prefix. */
  token: string;
  signingInput: string;
  signature: string;
  signatureBytes: Uint8Array;
}

function parseJsonObject(text: string, part: "header" | "payload"): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`The JWT ${part} isn't valid JSON.`);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`The JWT ${part} must be a JSON object.`);
  }
  return parsed as Record<string, unknown>;
}

function decodePart(part: string, label: "header" | "payload"): Record<string, unknown> {
  let bytes: Uint8Array;
  try {
    bytes = decodeBase64Url(part);
  } catch {
    throw new Error(`The JWT ${label} isn't valid Base64URL.`);
  }
  return parseJsonObject(new TextDecoder().decode(bytes), label);
}

/** Decode a compact JWS/JWT. Throws a readable message when the token is malformed. */
export function decodeJwt(raw: string): DecodedJwt {
  const token = raw.trim().replace(/^Bearer\s+/i, "");
  if (token.length === 0) throw new Error("Paste a JWT to inspect it.");
  if (token.length > MAX_JWT_CHARS) throw new Error("That token is longer than 16 KB — too large to inspect here.");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("A JWT has three dot-separated parts: header.payload.signature.");
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];
  if (headerPart.length === 0 || payloadPart.length === 0) {
    throw new Error("The JWT header or payload is empty.");
  }
  const header = decodePart(headerPart, "header");
  const payload = decodePart(payloadPart, "payload");
  let signatureBytes: Uint8Array;
  try {
    signatureBytes = decodeBase64Url(signaturePart);
  } catch {
    throw new Error("The JWT signature isn't valid Base64URL.");
  }
  return {
    header,
    payload,
    token,
    signingInput: `${headerPart}.${payloadPart}`,
    signature: signaturePart,
    signatureBytes,
  };
}

/** "45 seconds", "12 minutes", "3 hours", "2 days" — used for expiry countdowns. */
export function formatDuration(milliseconds: number): string {
  const ms = Math.abs(milliseconds);
  if (ms < 1000) return "less than a second";
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds} ${seconds === 1 ? "second" : "seconds"}`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} ${hours === 1 ? "hour" : "hours"}`;
  const days = Math.floor(hours / 24);
  if (days < 60) return `${days} ${days === 1 ? "day" : "days"}`;
  if (days < 730) return `${Math.floor(days / 30)} ${Math.floor(days / 30) === 1 ? "month" : "months"}`;
  const years = Math.floor(days / 365);
  return `${years} ${years === 1 ? "year" : "years"}`;
}

export interface JwtClaimRow {
  key: string;
  label: string;
  value: string;
  raw?: string;
}

export interface JwtTimeStatus {
  state: "valid" | "expired" | "not-yet-valid" | "no-expiry" | "invalid";
  tone: "mint" | "flame" | "amber" | "mute";
  label: string;
}

export interface JwtSummary {
  claims: JwtClaimRow[];
  time: JwtTimeStatus;
}

const CLAIM_LABELS: Array<[string, string]> = [
  ["iss", "Issuer"],
  ["sub", "Subject"],
  ["aud", "Audience"],
  ["exp", "Expires"],
  ["nbf", "Not before"],
  ["iat", "Issued at"],
  ["jti", "JWT ID"],
  ["scope", "Scope"],
  ["azp", "Authorized party"],
  ["typ", "Type"],
];

const NUMERIC_CLAIMS = new Set(["exp", "nbf", "iat"]);

function claimValue(key: string, value: unknown): { value: string; raw?: string } {
  if (NUMERIC_CLAIMS.has(key) && typeof value === "number" && Number.isFinite(value)) {
    const date = new Date(value * 1000);
    if (!Number.isNaN(date.getTime())) {
      return { value: date.toISOString(), raw: String(value) };
    }
  }
  if (typeof value === "string") return { value };
  if (typeof value === "number" || typeof value === "boolean" || value === null) return { value: String(value) };
  return { value: JSON.stringify(value) };
}

function timeStatus(payload: Record<string, unknown>, nowMs: number): JwtTimeStatus {
  const exp = typeof payload.exp === "number" && Number.isFinite(payload.exp) ? payload.exp * 1000 : null;
  const nbf = typeof payload.nbf === "number" && Number.isFinite(payload.nbf) ? payload.nbf * 1000 : null;
  if (payload.exp !== undefined && exp === null) {
    return { state: "invalid", tone: "amber", label: "The exp claim isn't a number, so expiry can't be checked." };
  }
  if (payload.nbf !== undefined && nbf === null) {
    return { state: "invalid", tone: "amber", label: "The nbf claim isn't a number, so validity can't be checked." };
  }
  if (nbf !== null && nbf > nowMs) {
    return {
      state: "not-yet-valid",
      tone: "amber",
      label: `Not valid yet — starts in ${formatDuration(nbf - nowMs)}.`,
    };
  }
  if (exp === null) {
    return { state: "no-expiry", tone: "mute", label: "No expiry claim (exp) — this token doesn't expire by itself." };
  }
  if (exp <= nowMs) {
    return { state: "expired", tone: "flame", label: `Expired ${formatDuration(nowMs - exp)} ago.` };
  }
  return { state: "valid", tone: "mint", label: `Not expired — valid for ${formatDuration(exp - nowMs)}.` };
}

/** Human-readable claims table and expiry status for the decoded payload. */
export function summariseJwt(payload: Record<string, unknown>, nowMs: number = Date.now()): JwtSummary {
  const claims: JwtClaimRow[] = [];
  const known = new Set(CLAIM_LABELS.map(([key]) => key));
  for (const [key, label] of CLAIM_LABELS) {
    if (!(key in payload)) continue;
    const formatted = claimValue(key, payload[key]);
    claims.push({ key, label, value: formatted.value, raw: formatted.raw });
  }
  for (const [key, value] of Object.entries(payload)) {
    if (known.has(key) || value === undefined) continue;
    const formatted = claimValue(key, value);
    claims.push({ key, label: key, value: formatted.value, raw: formatted.raw });
  }
  return { claims, time: timeStatus(payload, nowMs) };
}

/** Shared secret used by the local "try a sample token" button and its demo verification. */
export const DEMO_JWT_SECRET = "allforone-demo-secret";

function base64UrlJson(value: unknown): string {
  return encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

/**
 * Build a locally signed HS256 sample token (demo subject, one-hour expiry) so
 * visitors can try decoding and verification without a real credential.
 */
export async function createSampleJwt(
  nowMs: number = Date.now(),
  secret: string = DEMO_JWT_SECRET,
): Promise<string> {
  if (typeof globalThis.crypto?.subtle?.importKey !== "function") {
    throw new Error("This browser doesn't expose Web Crypto, so the sample token can't be signed.");
  }
  const seconds = Math.floor(nowMs / 1000);
  const header = { alg: "HS256", typ: "JWT" };
  const payload = {
    sub: "sample-user",
    name: "All For One",
    role: "demo",
    iat: seconds,
    exp: seconds + 3600,
  };
  const signingInput = `${base64UrlJson(header)}.${base64UrlJson(payload)}`;
  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(
    await globalThis.crypto.subtle.sign("HMAC", key, encoder.encode(signingInput)),
  );
  return `${signingInput}.${encodeBase64Url(signature)}`;
}

export interface JwtVerification {
  ok: boolean;
  algorithm: string;
  message: string;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= (a[index] as number) ^ (b[index] as number);
  return difference === 0;
}

/**
 * Verify an HS256/HS384/HS512 signature against a shared secret. Returns a
 * readable result instead of throwing for unsupported algorithms, so the UI can
 * explain that RS/ES/PS signatures need the issuer's public key (not shipped).
 */
export async function verifyJwtHmac(decoded: DecodedJwt, secret: string): Promise<JwtVerification> {
  const algorithm = typeof decoded.header.alg === "string" ? decoded.header.alg : "missing";
  const hash = HMAC_HASHES[algorithm as JwtAlgorithm];
  if (!hash) {
    return {
      ok: false,
      algorithm,
      message: `Only HS256, HS384 and HS512 can be verified here — this token says alg "${algorithm}".`,
    };
  }
  if (secret.length === 0) {
    return { ok: false, algorithm, message: "Enter the shared secret first." };
  }
  if (typeof globalThis.crypto?.subtle?.importKey !== "function") {
    return { ok: false, algorithm, message: "This browser doesn't expose Web Crypto HMAC verification." };
  }
  try {
    const encoder = new TextEncoder();
    const key = await globalThis.crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash },
      false,
      ["sign"],
    );
    const expected = new Uint8Array(await globalThis.crypto.subtle.sign("HMAC", key, encoder.encode(decoded.signingInput)));
    const ok = constantTimeEqual(expected, decoded.signatureBytes);
    return {
      ok,
      algorithm,
      message: ok
        ? `Valid ${algorithm} signature for this secret.`
        : `Signature doesn't match this secret (${algorithm}).`,
    };
  } catch (error) {
    return {
      ok: false,
      algorithm,
      message: error instanceof Error ? `Couldn't verify: ${error.message}` : "Couldn't verify that signature.",
    };
  }
}
