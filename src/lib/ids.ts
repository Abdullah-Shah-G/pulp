/**
 * Locally generated unique identifiers: UUID v4, time-ordered UUID v7 (RFC 9562)
 * and ULID (Crockford base32). Randomness always comes from Web Crypto unless a
 * test injects deterministic bytes.
 */

export type IdKind = "uuid-v4" | "uuid-v7" | "ulid";

export const ID_KINDS: Array<{ id: IdKind; label: string; hint: string; perLine: number }> = [
  {
    id: "uuid-v4",
    label: "UUID v4",
    hint: "Random 122-bit identifier — the universal default.",
    perLine: 36,
  },
  {
    id: "uuid-v7",
    label: "UUID v7",
    hint: "Starts with the current Unix millisecond, so IDs sort roughly by creation time.",
    perLine: 36,
  },
  {
    id: "ulid",
    label: "ULID",
    hint: "26-character Crockford base32; time-ordered like UUID v7, one case.",
    perLine: 26,
  },
];

export const MAX_ID_COUNT = 100;

/** Cryptographically secure random bytes (or the injected bytes for tests). */
export function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}

function formatUuid(hex: string): string {
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** UUID v4 (random). `random` must be 16+ bytes; the version and variant bits are set here. */
export function uuidV4(random: Uint8Array = randomBytes(16)): string {
  if (random.length < 16) throw new Error("UUID v4 needs 16 random bytes.");
  const bytes = random.slice(0, 16);
  bytes[6] = ((bytes[6] as number) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] as number) & 0x3f) | 0x80;
  return formatUuid(bytesToHex(bytes));
}

function timestampBytes(timestampMs: number): [number, number, number, number, number, number] {
  if (!Number.isFinite(timestampMs)) throw new Error("Timestamp must be a finite millisecond value.");
  const timestamp = Math.floor(timestampMs);
  if (timestamp < 0 || timestamp > 0xffffffffffff) {
    throw new Error("Timestamp must fit in 48 bits (years 1970–10889).");
  }
  return [
    Math.floor(timestamp / 0x10000000000) & 0xff,
    Math.floor(timestamp / 0x100000000) & 0xff,
    Math.floor(timestamp / 0x1000000) & 0xff,
    Math.floor(timestamp / 0x10000) & 0xff,
    Math.floor(timestamp / 0x100) & 0xff,
    timestamp & 0xff,
  ];
}

/** Time-ordered UUID v7 (RFC 9562): 48-bit Unix ms timestamp + 74 random bits. */
export function uuidV7(timestampMs: number = Date.now(), random: Uint8Array = randomBytes(16)): string {
  if (random.length < 16) throw new Error("UUID v7 needs 16 random bytes.");
  const bytes = random.slice(0, 16);
  const ts = timestampBytes(timestampMs);
  for (let index = 0; index < 6; index += 1) bytes[index] = ts[index] as number;
  bytes[6] = ((bytes[6] as number) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] as number) & 0x3f) | 0x80;
  return formatUuid(bytesToHex(bytes));
}

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Encode 16 bytes as a 26-character ULID (128 bits in 26 × 5-bit Crockford base32). */
function encodeUlidBytes(bytes: Uint8Array): string {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  let out = "";
  for (let index = 0; index < 26; index += 1) {
    out = `${CROCKFORD[Number(value & 31n)]}${out}`;
    value >>= 5n;
  }
  return out;
}

/** ULID: 48-bit Unix ms timestamp + 80 random bits, 26 Crockford base32 characters. */
export function ulid(timestampMs: number = Date.now(), random: Uint8Array = randomBytes(10)): string {
  if (random.length < 10) throw new Error("ULID needs 10 random bytes.");
  const bytes = new Uint8Array(16);
  const ts = timestampBytes(timestampMs);
  bytes.set(ts, 0);
  bytes.set(random.slice(0, 10), 6);
  return encodeUlidBytes(bytes);
}

/** Generate `count` identifiers of one kind. Capped at 100 per click. */
export function generateIds(
  kind: IdKind,
  count: number,
  timestampMs: number = Date.now(),
  random: (length: number) => Uint8Array = randomBytes,
): string[] {
  const cleanCount = Math.floor(count);
  if (!Number.isFinite(cleanCount) || cleanCount < 1 || cleanCount > MAX_ID_COUNT) {
    throw new Error(`Choose between 1 and ${MAX_ID_COUNT} identifiers.`);
  }
  const ids: string[] = [];
  for (let index = 0; index < cleanCount; index += 1) {
    if (kind === "uuid-v4") ids.push(uuidV4(random(16)));
    else if (kind === "uuid-v7") ids.push(uuidV7(timestampMs, random(16)));
    else ids.push(ulid(timestampMs, random(10)));
  }
  return ids;
}
