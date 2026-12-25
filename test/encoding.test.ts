import { describe, expect, it } from "vitest";
import {
  base64ToBytes,
  bytesToBase64,
  bytesToDataUrl,
  decodeBase64Image,
  decodeBase64Text,
  decodeUrlText,
  imageExtensionForMime,
  sniffImageMime,
  encodeBase64Text,
  encodeUrlText,
  parseDataUrl,
  textToDataUrl,
  utf8ByteLength,
  wrapBase64,
} from "../src/lib/encoding";

describe("Base64", () => {
  it("encodes ASCII and UTF-8 text", () => {
    expect(encodeBase64Text("hello")).toBe("aGVsbG8=");
    expect(encodeBase64Text("café")).toBe("Y2Fmw6k=");
    expect(decodeBase64Text("Y2Fmw6k=").text).toBe("café");
  });

  it("round-trips emoji and non-Latin scripts", () => {
    const sample = "All For One keeps files on your device — café, 東京, ✓ 🖼";
    const encoded = encodeBase64Text(sample);
    const decoded = decodeBase64Text(encoded);
    expect(decoded.text).toBe(sample);
    expect(decoded.validUtf8).toBe(true);
  });

  it("accepts URL-safe Base64, missing padding and whitespace", () => {
    const bytes = new Uint8Array([251, 255, 190]);
    const standard = bytesToBase64(bytes);
    const urlSafe = standard.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    expect(base64ToBytes(urlSafe)).toEqual(bytes);
    expect(base64ToBytes("aGVs\nbG8=")).toEqual(new TextEncoder().encode("hello"));
  });

  it("rejects malformed Base64", () => {
    expect(() => base64ToBytes("not base64!")).toThrow(/isn't valid Base64/i);
    expect(() => base64ToBytes("abcde")).toThrow(/incomplete/i);
  });

  it("flags decoded bytes that aren't UTF-8", () => {
    const binary = bytesToBase64(new Uint8Array([0xff, 0xfe, 0x00, 0x80]));
    const decoded = decodeBase64Text(binary);
    expect(decoded.validUtf8).toBe(false);
    expect(decoded.text.length).toBeGreaterThan(0);
  });

  it("wraps long strings", () => {
    const wrapped = wrapBase64("abcdefghij", 4);
    expect(wrapped).toBe("abcd\nefgh\nij");
    expect(wrapBase64("abc", 4)).toBe("abc");
    expect(wrapBase64("abcdef", 0)).toBe("abcdef");
  });

  it("handles large byte arrays in chunks", () => {
    const bytes = new Uint8Array(70_000).map((_, index) => index % 251);
    const encoded = bytesToBase64(bytes);
    expect(base64ToBytes(encoded)).toEqual(bytes);
  });
});

describe("data URLs", () => {
  it("builds and parses data URLs", () => {
    const url = textToDataUrl("hi ✓", "text/plain");
    expect(url).toBe(`data:text/plain;base64,${encodeBase64Text("hi ✓")}`);
    const parsed = parseDataUrl(url);
    expect(parsed?.mime).toBe("text/plain");
    expect(new TextDecoder().decode(parsed?.bytes)).toBe("hi ✓");
  });

  it("defaults the MIME type and parses percent-encoded data URLs", () => {
    expect(bytesToDataUrl(new Uint8Array([1, 2, 3]))).toBe("data:application/octet-stream;base64,AQID");
    const parsed = parseDataUrl("data:text/plain,hello%20world");
    expect(parsed?.mime).toBe("text/plain");
    expect(new TextDecoder().decode(parsed?.bytes)).toBe("hello world");
    expect(parseDataUrl("https://example.com")).toBeNull();
  });
});

describe("URL encoding", () => {
  it("encodes components and full URLs differently", () => {
    const input = "hello world & café / 東京?next=/tools";
    expect(encodeUrlText(input, "component")).toBe(encodeURIComponent(input));
    expect(encodeUrlText(input, "full")).toBe(encodeURI(input));
    expect(encodeUrlText(input, "component")).toContain("%2F");
    expect(encodeUrlText(input, "full")).toContain("/");
  });

  it("decodes round-trip values and treats + as space when asked", () => {
    const sample = "a b+c & café";
    expect(decodeUrlText(encodeUrlText(sample, "component"))).toBe(sample);
    expect(decodeUrlText("hello+world", "component", true)).toBe("hello world");
    expect(decodeUrlText("hello+world", "component", false)).toBe("hello+world");
  });

  it("reports malformed percent escapes", () => {
    expect(() => decodeUrlText("100%")).toThrow(/doesn't decode as a URL/i);
  });

  it("counts UTF-8 bytes, not characters", () => {
    expect(utf8ByteLength("abc")).toBe(3);
    expect(utf8ByteLength("é")).toBe(2);
    expect(utf8ByteLength("✓")).toBe(3);
  });

  it("sniffs image payloads from Base64 and Data URLs for preview/download", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
    const gif = new TextEncoder().encode("GIF89a....");
    const webp = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");
    expect(sniffImageMime(png)).toBe("image/png");
    expect(sniffImageMime(jpeg)).toBe("image/jpeg");
    expect(sniffImageMime(gif)).toBe("image/gif");
    expect(sniffImageMime(webp)).toBe("image/webp");
    expect(sniffImageMime(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>"))).toBe("image/svg+xml");
    expect(sniffImageMime(new TextEncoder().encode("hello"))).toBeNull();

    const raw = decodeBase64Image(bytesToBase64(png));
    expect(raw).not.toBeNull();
    expect(raw!.mime).toBe("image/png");
    expect(raw!.extension).toBe("png");
    expect(Array.from(raw!.bytes)).toEqual(Array.from(png));

    const dataUrl = decodeBase64Image(`data:image/jpeg;base64,${bytesToBase64(jpeg)}`);
    expect(dataUrl?.mime).toBe("image/jpeg");
    expect(imageExtensionForMime("image/webp")).toBe("webp");
    expect(decodeBase64Image("data:text/plain;base64,aGVsbG8=")).toBeNull();
    expect(decodeBase64Image(bytesToBase64(new TextEncoder().encode("not an image")))).toBeNull();
    expect(decodeBase64Image("")).toBeNull();
    expect(decodeBase64Image("data:image/png;base64,!!!")).toBeNull();
  });
});
