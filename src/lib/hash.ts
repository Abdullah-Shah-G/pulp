/**
 * Hashing helpers. SHA-1/256/384/512 use the browser's Web Crypto API; MD5 and
 * CRC32 are small pure-JS implementations because Web Crypto has neither.
 */

export type HashAlgorithm = "MD5" | "SHA-1" | "SHA-256" | "SHA-384" | "SHA-512" | "CRC32";

export const HASH_ALGORITHMS: Array<{ id: HashAlgorithm; label: string; note: string }> = [
  { id: "MD5", label: "MD5", note: "Legacy checksum — not collision-safe" },
  { id: "SHA-1", label: "SHA-1", note: "Legacy — not collision-safe" },
  { id: "SHA-256", label: "SHA-256", note: "Standard integrity hash" },
  { id: "SHA-384", label: "SHA-384", note: "Extra-strength SHA-2" },
  { id: "SHA-512", label: "SHA-512", note: "Longest SHA-2 digest" },
  { id: "CRC32", label: "CRC-32", note: "Fast file-transfer checksum" },
];

const HEX = "0123456789abcdef";

export function bytesToHex(bytes: Uint8Array): string {
  let output = "";
  for (let index = 0; index < bytes.length; index += 1) {
    const value = bytes[index]!;
    output += HEX[value >>> 4]! + HEX[value & 0x0f]!;
  }
  return output;
}

const MD5_SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4,
  11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K = new Uint32Array(64).map((_, index) => Math.floor(Math.abs(Math.sin(index + 1)) * 4294967296) >>> 0);

/** RFC 1321 MD5. Returns a 32-character lower-case hex digest. */
export function md5Hex(input: Uint8Array): string {
  const length = input.length;
  const bitLength = BigInt(length) * 8n;
  const paddedLength = (((length + 8) >> 6) + 1) << 6;
  const data = new Uint8Array(paddedLength);
  data.set(input);
  data[length] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(paddedLength - 8, Number(bitLength & 0xffffffffn), true);
  view.setUint32(paddedLength - 4, Number((bitLength >> 32n) & 0xffffffffn), true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const block = new Uint32Array(16);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      block[index] = view.getUint32(offset + index * 4, true);
    }
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let round = 0; round < 64; round += 1) {
      let f: number;
      let g: number;
      if (round < 16) {
        f = (b & c) | (~b & d);
        g = round;
      } else if (round < 32) {
        f = (d & b) | (~d & c);
        g = (5 * round + 1) % 16;
      } else if (round < 48) {
        f = b ^ c ^ d;
        g = (3 * round + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * round) % 16;
      }
      const sum = (a + f + MD5_K[round]! + block[g]!) >>> 0;
      const shift = MD5_SHIFTS[round]!;
      const rotated = ((sum << shift) | (sum >>> (32 - shift))) >>> 0;
      a = d;
      d = c;
      c = b;
      b = (b + rotated) >>> 0;
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }

  const digest = new Uint8Array(16);
  const digestView = new DataView(digest.buffer);
  [a0, b0, c0, d0].forEach((word, index) => digestView.setUint32(index * 4, word, true));
  return bytesToHex(digest);
}

let crcTable: Uint32Array | null = null;

function getCrcTable(): Uint32Array {
  if (crcTable) return crcTable;
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  crcTable = table;
  return table;
}

/** Standard CRC-32 (IEEE, zip/png polynomial). Returns 8 lower-case hex digits. */
export function crc32Hex(input: Uint8Array): string {
  const table = getCrcTable();
  let crc = 0xffffffff;
  for (let index = 0; index < input.length; index += 1) {
    crc = table[(crc ^ input[index]!) & 0xff]! ^ (crc >>> 8);
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, "0");
}

/** Hash bytes with the chosen algorithm. SHA family uses Web Crypto (secure contexts only). */
export async function hashBytes(algorithm: HashAlgorithm, bytes: Uint8Array): Promise<string> {
  if (algorithm === "MD5") return md5Hex(bytes);
  if (algorithm === "CRC32") return crc32Hex(bytes);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("SHA hashing needs a secure context (https or localhost). MD5 and CRC-32 still work.");
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await subtle.digest(algorithm, copy);
  return bytesToHex(new Uint8Array(digest));
}

export async function hashText(algorithm: HashAlgorithm, text: string): Promise<string> {
  return hashBytes(algorithm, new TextEncoder().encode(text));
}

/** Hash all supported algorithms for the supplied bytes. */
export async function hashAll(bytes: Uint8Array): Promise<Record<HashAlgorithm, string>> {
  const entries = await Promise.all(
    HASH_ALGORITHMS.map(async (item) => [item.id, await hashBytes(item.id, bytes)] as const),
  );
  return Object.fromEntries(entries) as Record<HashAlgorithm, string>;
}

/** Normalise a user-supplied checksum: lower-case hex, whitespace and colons removed. */
export function normaliseChecksum(value: string): string {
  return value.replace(/[\s:]/g, "").toLowerCase();
}

/** Algorithms whose digest equals the supplied checksum (ignoring case, spaces and colons). */
export function matchingAlgorithms(checksum: string, digests: Record<HashAlgorithm, string>): HashAlgorithm[] {
  const wanted = normaliseChecksum(checksum);
  if (wanted.length === 0) return [];
  return HASH_ALGORITHMS.map((item) => item.id).filter((id) => digests[id] === wanted);
}
