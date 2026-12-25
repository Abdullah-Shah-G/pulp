import { describe, expect, it } from "vitest";
import { generateIds, MAX_ID_COUNT, ulid, uuidV4, uuidV7 } from "../src/lib/ids";

const zeroBytes = (length: number) => new Uint8Array(length);
const filled = (length: number, value: number) => new Uint8Array(length).fill(value);

describe("uuid v4", () => {
  it("formats a lowercase canonical UUID with version 4 and RFC variant bits", () => {
    const value = uuidV4(filled(16, 0xff));
    expect(value).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(value).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
  });

  it("keeps random bits from the supplied bytes and uses fresh randomness by default", () => {
    expect(uuidV4(zeroBytes(16))).toBe("00000000-0000-4000-8000-000000000000");
    expect(uuidV4()).not.toBe(uuidV4());
    expect(() => uuidV4(new Uint8Array(4))).toThrow(/16 random bytes/);
  });
});

describe("uuid v7", () => {
  it("embeds the Unix millisecond timestamp in the first 48 bits", () => {
    const timestamp = 1_700_000_000_123;
    const value = uuidV7(timestamp, zeroBytes(16));
    expect(value).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const hex = value.replaceAll("-", "");
    expect(parseInt(hex.slice(0, 12), 16)).toBe(timestamp);
    expect(value).toBe("018bcfe5-687b-7000-8000-000000000000");
  });

  it("sorts older timestamps before newer ones regardless of random bytes", () => {
    const older = uuidV7(1_700_000_000_000, filled(16, 0xff));
    const newer = uuidV7(1_700_000_000_001, zeroBytes(16));
    expect(older < newer).toBe(true);
  });

  it("rejects timestamps outside the 48-bit range", () => {
    expect(() => uuidV7(-1)).toThrow(/48 bits/);
    expect(() => uuidV7(2 ** 48)).toThrow(/48 bits/);
    expect(() => uuidV7(Number.NaN)).toThrow(/finite/);
  });
});

describe("ulid", () => {
  it("uses Crockford base32 with the timestamp in the leading 10 characters", () => {
    expect(ulid(0, zeroBytes(10))).toBe("00000000000000000000000000");
    expect(ulid(2 ** 48 - 1, filled(10, 0xff))).toBe("7ZZZZZZZZZZZZZZZZZZZZZZZZZ");
    const value = ulid(1_700_000_000_000, zeroBytes(10));
    expect(value).toMatch(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/);
  });

  it("orders by timestamp and never emits I, L, O or U", () => {
    const older = ulid(1_700_000_000_000, filled(10, 0xff));
    const newer = ulid(1_700_000_000_001, zeroBytes(10));
    expect(older < newer).toBe(true);
    const sample = generateIds("ulid", 50, Date.now(), (length) => filled(length, 0xa5)).join("");
    expect(sample).not.toMatch(/[ILOU]/);
  });
});

describe("generateIds", () => {
  it("generates the requested count of each kind", () => {
    const rand = (length: number) => filled(length, 0x11);
    const v4 = generateIds("uuid-v4", 3, 1_700_000_000_000, rand);
    const v7 = generateIds("uuid-v7", 2, 1_700_000_000_000, rand);
    const ulids = generateIds("ulid", 4, 1_700_000_000_000, rand);
    expect(v4).toHaveLength(3);
    expect(v7).toHaveLength(2);
    expect(ulids).toHaveLength(4);
    expect(v7.every((value) => value[14] === "7")).toBe(true);
    expect(ulids.every((value) => value.length === 26)).toBe(true);
  });

  it("caps the bulk count at 100", () => {
    expect(() => generateIds("uuid-v4", 0)).toThrow(/between 1 and 100/);
    expect(() => generateIds("uuid-v4", MAX_ID_COUNT + 1)).toThrow(/between 1 and 100/);
    expect(generateIds("uuid-v4", MAX_ID_COUNT)).toHaveLength(MAX_ID_COUNT);
  });
});
