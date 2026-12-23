import { describe, expect, it } from "vitest";
import { countLines, decodeText, fileExtension, readBytes, safeStem } from "../src/lib/files";

describe("safeStem", () => {
  it("strips directories and the extension", () => {
    expect(safeStem("Holiday.HEIC")).toBe("Holiday");
    expect(safeStem("C:\\Users\\me\\Pictures\\beach photo.jpg")).toBe("beach photo");
    expect(safeStem("/home/me/archive.tar.gz")).toBe("archive.tar");
  });

  it("replaces characters Windows forbids", () => {
    expect(safeStem('a<b>c:d"e|f?g*h.png')).toBe("a-b-c-d-e-f-g-h");
    expect(safeStem("tab\there.txt")).toBe("tab-here");
  });

  it("collapses whitespace and leading dots", () => {
    expect(safeStem("  ...my   file   name  .pdf")).toBe("my file name");
    expect(safeStem("...hidden.png")).toBe("hidden");
    expect(safeStem("...hidden")).toBe("file");
  });

  it("caps very long names and falls back when nothing is left", () => {
    expect(safeStem(`${"x".repeat(150)}.png`)).toHaveLength(90);
    expect(safeStem(".png")).toBe("file");
    expect(safeStem("", "sheet")).toBe("sheet");
    expect(safeStem("...", "untitled")).toBe("untitled");
  });
});

describe("fileExtension", () => {
  it("returns lower-case extensions without the dot", () => {
    expect(fileExtension("Holiday.HEIC")).toBe("heic");
    expect(fileExtension("report.final.PDF")).toBe("pdf");
    expect(fileExtension("Makefile")).toBe("");
    expect(fileExtension("archive.")).toBe("");
    expect(fileExtension("archive.tar.gz")).toBe("gz");
    expect(fileExtension("no.dots/here")).toBe("");
  });
});

describe("decodeText", () => {
  it("decodes UTF-8 and strips a byte-order mark", () => {
    const bytes = new TextEncoder().encode("\uFEFFhello ✓");
    expect(decodeText(bytes)).toBe("hello ✓");
  });

  it("decodes UTF-16 LE and BE with a BOM", () => {
    const text = "café, 東京";
    const little = new Uint8Array(2 + text.length * 2);
    little[0] = 0xff;
    little[1] = 0xfe;
    for (let index = 0; index < text.length; index += 1) {
      const code = text.charCodeAt(index);
      little[2 + index * 2] = code & 0xff;
      little[2 + index * 2 + 1] = code >> 8;
    }
    expect(decodeText(little)).toBe(text);

    const big = new Uint8Array(2 + text.length * 2);
    big[0] = 0xfe;
    big[1] = 0xff;
    for (let index = 0; index < text.length; index += 1) {
      const code = text.charCodeAt(index);
      big[2 + index * 2] = code >> 8;
      big[2 + index * 2 + 1] = code & 0xff;
    }
    expect(decodeText(big)).toBe(text);
  });

  it("falls back to windows-1252 for non-UTF-8 bytes", () => {
    // 0xE9 is "é" in windows-1252 but an invalid UTF-8 start byte on its own.
    expect(decodeText(new Uint8Array([0x63, 0x61, 0x66, 0xe9]))).toBe("café");
  });
});

describe("countLines and readBytes", () => {
  it("counts lines across line-ending styles", () => {
    expect(countLines("")).toBe(0);
    expect(countLines("one")).toBe(1);
    expect(countLines("one\ntwo")).toBe(2);
    expect(countLines("one\r\ntwo\rthree")).toBe(3);
    expect(countLines("trailing\n")).toBe(2);
  });

  it("reads a blob as bytes", async () => {
    const bytes = await readBytes(new Blob(["abc"]));
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect([...bytes]).toEqual([97, 98, 99]);
  });
});
