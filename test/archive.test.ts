import { describe, expect, it } from "vitest";
import { createArchive, extractArchiveEntries, formatArchiveListing, listArchive, MAX_ARCHIVE_ENTRIES, sanitiseArchiveName } from "../src/lib/archive";
import { createSampleZip, sampleArchiveFiles } from "../src/lib/sampleArchive";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const bytesOf = (text: string) => encoder.encode(text);

describe("sanitiseArchiveName", () => {
  it("normalises slashes and strips traversal segments and forbidden characters", () => {
    expect(sanitiseArchiveName("folder\\notes.txt")).toBe("folder/notes.txt");
    expect(sanitiseArchiveName("../../etc/passwd")).toBe("etc/passwd");
    expect(sanitiseArchiveName("/absolute/path/../file.txt")).toBe("absolute/file.txt");
    expect(sanitiseArchiveName("bad:name?.txt")).toBe("bad-name-.txt");
    expect(sanitiseArchiveName("..")).toBe("file");
    expect(sanitiseArchiveName("  ")).toBe("file");
  });
});

describe("createArchive + listArchive", () => {
  it("round-trips files and lists sizes without extracting", () => {
    const archive = createArchive(
      [
        { name: "notes.txt", bytes: bytesOf("hello hello hello hello hello") },
        { name: "folder/data.csv", bytes: bytesOf("a,b\n1,2\n") },
      ],
      6,
    );
    expect(archive[0]).toBe(0x50);
    expect(archive[1]).toBe(0x4b);
    const listing = listArchive(archive);
    expect(listing).toHaveLength(2);
    expect(listing.map((entry) => entry.name)).toEqual(["notes.txt", "folder/data.csv"]);
    expect(listing[0]?.size).toBe(29);
    expect(listing[1]?.size).toBe(8);
    expect((listing[0]?.compressedSize ?? 0)).toBeLessThan(listing[0]?.size ?? 0);
  });

  it("stores uncompressed entries at level 0", () => {
    const text = "repeat repeat repeat repeat repeat repeat repeat repeat";
    const stored = createArchive([{ name: "stored.txt", bytes: bytesOf(text) }], 0);
    const listing = listArchive(stored);
    expect(listing[0]?.compressedSize).toBe(listing[0]?.size);
  });

  it("renames duplicate and traversal names", () => {
    const archive = createArchive([
      { name: "same.txt", bytes: bytesOf("one") },
      { name: "same.txt", bytes: bytesOf("two") },
      { name: "../same.txt", bytes: bytesOf("three") },
    ]);
    expect(listArchive(archive).map((entry) => entry.name)).toEqual(["same.txt", "same (2).txt", "same (3).txt"]);
  });

  it("supports unicode names and empty files", () => {
    const archive = createArchive([{ name: "café-東京.txt", bytes: new Uint8Array() }]);
    const [entry] = listArchive(archive);
    expect(entry?.name).toBe("café-東京.txt");
    expect(entry?.size).toBe(0);
    expect(entry?.compressedSize).toBeLessThanOrEqual(2);
  });

  it("rejects empty input and too many files", () => {
    expect(() => createArchive([])).toThrow(/at least one file/);
    const tooMany = Array.from({ length: MAX_ARCHIVE_ENTRIES + 1 }, (_, index) => ({
      name: `f${index}.txt`,
      bytes: new Uint8Array([1]),
    }));
    expect(() => createArchive(tooMany)).toThrow(/up to 1000 files/);
  });
});

describe("extractArchiveEntries", () => {
  const archive = createArchive([
    { name: "a.txt", bytes: bytesOf("alpha") },
    { name: "dir/b.txt", bytes: bytesOf("beta") },
    { name: "c.txt", bytes: bytesOf("gamma") },
  ]);

  it("extracts only the selected entries", () => {
    const extracted = extractArchiveEntries(archive, ["a.txt", "dir/b.txt"]);
    expect(extracted.map((file) => [file.name, decoder.decode(file.bytes)])).toEqual([
      ["a.txt", "alpha"],
      ["dir/b.txt", "beta"],
    ]);
  });

  it("returns sanitised paths even if the archive stores odd names", () => {
    const nested = createArchive([{ name: "../../inside.txt", bytes: bytesOf("safe") }]);
    const extracted = extractArchiveEntries(nested, listArchive(nested).map((entry) => entry.name));
    expect(extracted[0]?.name).toBe("inside.txt");
    expect(decoder.decode(extracted[0]?.bytes)).toBe("safe");
  });

  it("rejects nothing selected and unreadable archives with friendly errors", () => {
    expect(() => extractArchiveEntries(archive, [])).toThrow(/Select at least one file/);
    expect(() => listArchive(bytesOf("not a zip at all"))).toThrow(/isn't a readable ZIP/);
    expect(() => listArchive(new Uint8Array())).toThrow(/empty/);
  });
});

describe("formatArchiveListing", () => {
  it("summarises the archive as tab-separated text", () => {
    const archive = createArchive([{ name: "a.txt", bytes: bytesOf("alpha") }]);
    const text = formatArchiveListing("bundle.zip", listArchive(archive));
    expect(text).toContain("Archive: bundle.zip");
    expect(text).toContain("Files: 1");
    expect(text).toContain("a.txt\t5\t");
  });
});

describe("sample ZIP archive", () => {
  it("builds three named sample files and a readable archive for the sample button", () => {
    const files = sampleArchiveFiles();
    expect(files).toHaveLength(3);
    expect(files.every((file) => file.name.includes("allforone-sample-"))).toBe(true);
    const listing = listArchive(createSampleZip());
    expect(listing.map((entry) => entry.name)).toEqual(files.map((file) => file.name));
    const extracted = extractArchiveEntries(createSampleZip(), [listing[0]!.name]);
    expect(decoder.decode(extracted[0]?.bytes)).toContain("All For One");
  });
});