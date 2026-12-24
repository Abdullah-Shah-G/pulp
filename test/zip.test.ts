import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { buildZip, uniqueNames } from "../src/lib/zip";

describe("uniqueNames", () => {
  it("leaves unique names alone", () => {
    expect(uniqueNames(["a.jpg", "b.png", "c.webp"])).toEqual(["a.jpg", "b.png", "c.webp"]);
  });

  it("numbers collisions starting at (2)", () => {
    expect(uniqueNames(["a.jpg", "a.jpg", "a.jpg"])).toEqual(["a.jpg", "a (2).jpg", "a (3).jpg"]);
  });

  it("skips numbers that are already taken", () => {
    expect(uniqueNames(["a.jpg", "a (2).jpg", "a.jpg"])).toEqual(["a.jpg", "a (2).jpg", "a (3).jpg"]);
  });

  it("handles names with several dots and names without an extension", () => {
    expect(uniqueNames(["archive.tar.gz", "archive.tar.gz"])).toEqual([
      "archive.tar.gz",
      "archive.tar (2).gz",
    ]);
    expect(uniqueNames(["photo", "photo"])).toEqual(["photo", "photo (2)"]);
  });

  it("treats leading-dot names as extensionless", () => {
    expect(uniqueNames([".hidden", ".hidden"])).toEqual([".hidden", ".hidden (2)"]);
  });
});

describe("buildZip", () => {
  it("builds a real ZIP containing every file with its bytes intact", async () => {
    const encoder = new TextEncoder();
    const zip = await buildZip([
      {
        name: "one-allforone.jpg",
        blob: new Blob([encoder.encode("first image bytes")], { type: "image/jpeg" }),
      },
      {
        name: "two-allforone.png",
        blob: new Blob([encoder.encode("second image bytes")], { type: "image/png" }),
      },
    ]);

    expect(zip.type).toBe("application/zip");
    const bytes = new Uint8Array(await zip.arrayBuffer());
    // Local file header signature "PK\x03\x04"
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);

    const unzipped = unzipSync(bytes);
    const decoder = new TextDecoder();
    expect(Object.keys(unzipped).sort()).toEqual(["one-allforone.jpg", "two-allforone.png"]);
    expect(decoder.decode(unzipped["one-allforone.jpg"])).toBe("first image bytes");
    expect(decoder.decode(unzipped["two-allforone.png"])).toBe("second image bytes");
  });

  it("renames duplicate entries inside the archive", async () => {
    const blob = new Blob(["same name"]);
    const zip = await buildZip([
      { name: "shot-allforone.jpg", blob },
      { name: "shot-allforone.jpg", blob },
    ]);
    const unzipped = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    expect(Object.keys(unzipped).sort()).toEqual(["shot-allforone (2).jpg", "shot-allforone.jpg"]);
  });
});
