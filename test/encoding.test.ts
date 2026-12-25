import { describe, expect, it } from "vitest";
import {
  base64ToBytes,
  bytesToBase64,
  bytesToDataUrl,
  decodeBase64Image,
  decodeBase64Text,
  decodeHtmlEntities,
  decodeTextBytes,
  decodeUrlText,
  encodeBase64Text,
  encodeHtmlEntities,
  encodeTextBytes,
  encodeUrlText,
  imageExtensionForMime,
  parseDataUrl,
  sniffImageMime,
  textToDataUrl,
  utf8ByteLength,
  wrapBase64,
} from "../src/lib/encoding";

describe("HTML entities", () => {
  it("encodes special characters with named entities where available", () => {
    expect(encodeHtmlEntities("<a href=\"x\">&</a>", "special").output).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
    expect(encodeHtmlEntities("a & b", "special").output).toBe("a &amp; b");
    expect(encodeHtmlEntities("'quote'", "special").output).toBe("&#39;quote&#39;");
    expect(encodeHtmlEntities("", "special")).toEqual({ output: "", replacements: 0, error: null });
  });

  it("also encodes non-ASCII characters in nonAscii mode using names or numeric refs", () => {
    const result = encodeHtmlEntities("café © → 東京", "nonAscii");
    expect(result.output).toBe("caf&#233; &copy; &rarr; &#26481;&#20140;");
    expect(result.replacements).toBe(5);
    // In special mode, accents stay literal.
    expect(encodeHtmlEntities("café ©", "special").output).toBe("café ©");
  });

  it("encodes every character as a numeric reference in all mode", () => {
    expect(encodeHtmlEntities("A<", "all").output).toBe("&#65;&#60;");
    expect(encodeHtmlEntities("é", "all").output).toBe("&#xE9;");
  });

  it("decodes named, decimal and hex references and leaves unknown ones alone", () => {
    const decoded = decodeHtmlEntities("&lt;p&gt; &copy; &#169; &#x1F600; &nbsp; &bogus; &amp;");
    expect(decoded.output).toBe("<p> © © 😀 \u00a0 &bogus; &");
    expect(decoded.replacements).toBe(7);
    expect(decodeHtmlEntities("&amp").output).toBe("&amp");
    expect(decodeHtmlEntities("&#xD800;").output).toBe("&#xD800;");
    expect(decodeHtmlEntities("").replacements).toBe(0);
  });

  it("round-trips text through encode then decode", () => {
    const text = `"Hello" & <world> — café ✓`;
    expect(decodeHtmlEntities(encodeHtmlEntities(text, "nonAscii").output).output).toBe(text);
    expect(decodeHtmlEntities(encodeHtmlEntities(text, "all").output).output).toBe(text);
  });
});

describe("hex and binary text encoding", () => {
  it("encodes UTF-8 text to hex and binary octets", () => {
    const hex = encodeTextBytes("AB", "hex");
    expect(hex.output).toBe("41 42");
    expect(hex.bytes).toBe(2);
    expect(encodeTextBytes("AB", "hex", { uppercase: true, separator: ":", prefix: true }).output).toBe("0x41:0x42");
    expect(encodeTextBytes("AB", "binary").output).toBe("01000001 01000010");
    expect(encodeTextBytes("é", "hex").output).toBe("c3 a9");
    expect(encodeTextBytes("é", "binary", { separator: "" }).output).toBe("1100001110101001");
    expect(encodeTextBytes("", "hex")).toEqual({ output: "", bytes: 0, error: null });
  });

  it("decodes hex, binary and decimal groups back to UTF-8 text", () => {
    expect(decodeTextBytes("41 42 c3 a9", "hex").output).toBe("ABé");
    expect(decodeTextBytes("0x41,0x42", "hex").output).toBe("AB");
    expect(decodeTextBytes("4142", "hex").output).toBe("AB");
    expect(decodeTextBytes("01000001 01000010", "binary").output).toBe("AB");
    expect(decodeTextBytes("0100000101000010", "binary").output).toBe("AB");
    expect(decodeTextBytes("65 66 195 169", "decimal").output).toBe("ABé");
    expect(decodeTextBytes("   ", "hex")).toEqual({ output: "", bytes: 0, error: null });
  });

  it("reports clear errors for malformed input", () => {
    expect(decodeTextBytes("123", "hex").error).toMatch(/even number of digits/i);
    expect(decodeTextBytes("1010101", "binary").error).toMatch(/multiple of 8/i);
    expect(decodeTextBytes("4G", "hex").error).toMatch(/isn't a hex byte/i);
    expect(decodeTextBytes("00000002 00000001", "binary").error).toMatch(/isn't binary/i);
    expect(decodeTextBytes("300", "decimal").error).toMatch(/isn't a decimal byte/i);
  });

  it("round-trips text through hex and binary", () => {
    const text = "All For One — café 東京 ✓";
    expect(decodeTextBytes(encodeTextBytes(text, "hex").output, "hex").output).toBe(text);
    expect(decodeTextBytes(encodeTextBytes(text, "binary").output, "binary").output).toBe(text);
  });
});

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
