import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  HASH_ALGORITHMS,
  bytesToHex,
  crc32Hex,
  hashAll,
  hashBytes,
  hashText,
  matchingAlgorithms,
  md5Hex,
  normaliseChecksum,
} from "../src/lib/hash";

const encode = (text: string) => new TextEncoder().encode(text);

describe("MD5", () => {
  it("matches RFC 1321 test vectors", () => {
    expect(md5Hex(encode(""))).toBe("d41d8cd98f00b204e9800998ecf8427e");
    expect(md5Hex(encode("a"))).toBe("0cc175b9c0f1b6a831c399e269772661");
    expect(md5Hex(encode("abc"))).toBe("900150983cd24fb0d6963f7d28e17f72");
    expect(md5Hex(encode("message digest"))).toBe("f96b697d7cb7938d525a2f31aaf161d0");
    expect(md5Hex(encode("The quick brown fox jumps over the lazy dog"))).toBe("9e107d9d372bb6826bd81d3542a419d6");
  });

  it("handles lengths around the padding boundary", () => {
    for (const length of [54, 55, 56, 57, 63, 64, 65, 1000]) {
      const input = "a".repeat(length);
      expect(md5Hex(encode(input))).toBe(createHash("md5").update(input).digest("hex"));
    }
  });

  it("hashes non-ASCII bytes correctly", () => {
    const input = encode("café 東京 ✓");
    expect(md5Hex(input)).toBe(createHash("md5").update(Buffer.from(input)).digest("hex"));
  });
});

describe("CRC-32", () => {
  it("matches the standard check value and known strings", () => {
    expect(crc32Hex(encode("123456789"))).toBe("cbf43926");
    expect(crc32Hex(encode(""))).toBe("00000000");
    expect(crc32Hex(encode("The quick brown fox jumps over the lazy dog"))).toBe("414fa339");
  });
});

describe("SHA family via Web Crypto", () => {
  it("matches known vectors", async () => {
    expect(await hashText("SHA-1", "abc")).toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
    expect(await hashText("SHA-256", "abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(await hashText("SHA-256", "")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });

  it("agrees with Node's crypto for every algorithm", async () => {
    const bytes = encode("All For One Tool stays on your device");
    const nodeNames = { "SHA-1": "sha1", "SHA-256": "sha256", "SHA-384": "sha384", "SHA-512": "sha512" } as const;
    for (const [algorithm, nodeName] of Object.entries(nodeNames)) {
      const expected = createHash(nodeName).update(Buffer.from(bytes)).digest("hex");
      expect(await hashBytes(algorithm as keyof typeof nodeNames, bytes)).toBe(expected);
    }
  });

  it("hashes a subarray view correctly", async () => {
    const backing = encode("xxabcxx");
    const view = backing.subarray(2, 5);
    expect(await hashText("SHA-256", "abc")).toBe(
      bytesToHex(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", view.slice()))),
    );
  });

  it("does not let Web Crypto detach the caller's buffer", async () => {
    const bytes = encode("keep me");
    await hashText("SHA-256", "keep me");
    expect(new TextDecoder().decode(bytes)).toBe("keep me");
    expect(bytes.byteLength).toBe(7);
  });
});

describe("hashAll and checksum comparison", () => {
  it("returns a digest for every advertised algorithm", async () => {
    const result = await hashAll(encode("abc"));
    expect(Object.keys(result).sort()).toEqual(HASH_ALGORITHMS.map((item) => item.id).sort());
    expect(result.MD5).toBe("900150983cd24fb0d6963f7d28e17f72");
    expect(result.CRC32).toBe("352441c2");
    expect(result["SHA-1"]).toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
  });

  it("normalises checksums and finds matching algorithms", async () => {
    const digests = await hashAll(encode("abc"));
    expect(normaliseChecksum(" 90:01 5098 3CD2 4FB0 D696 3F7D 28E1 7F72 ")).toBe("900150983cd24fb0d6963f7d28e17f72");
    expect(matchingAlgorithms("90:01 5098 3CD2 4FB0 D696 3F7D 28E1 7F72", digests)).toEqual(["MD5"]);
    expect(matchingAlgorithms("", digests)).toEqual([]);
    expect(matchingAlgorithms("deadbeef", digests)).toEqual([]);
  });
});
