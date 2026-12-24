import { describe, expect, it } from "vitest";
import {
  compressedFileName,
  extensionForMime,
  isSupportedInputMime,
  outputMimeFor,
} from "../src/lib/naming";

describe("MIME helpers", () => {
  it("accepts only JPEG, PNG and WebP inputs", () => {
    expect(isSupportedInputMime("image/jpeg")).toBe(true);
    expect(isSupportedInputMime("image/png")).toBe(true);
    expect(isSupportedInputMime("image/webp")).toBe(true);
    expect(isSupportedInputMime("image/gif")).toBe(false);
    expect(isSupportedInputMime("application/pdf")).toBe(false);
  });

  it("resolves output MIME types", () => {
    expect(outputMimeFor("image/png", "keep")).toBe("image/png");
    expect(outputMimeFor("image/webp", "keep")).toBe("image/webp");
    expect(outputMimeFor("image/gif", "keep")).toBe("image/jpeg");
    expect(outputMimeFor("image/png", "jpeg")).toBe("image/jpeg");
    expect(outputMimeFor("image/jpeg", "webp")).toBe("image/webp");
    expect(outputMimeFor("image/webp", "png")).toBe("image/png");
  });

  it("maps MIME types to file extensions", () => {
    expect(extensionForMime("image/jpeg")).toBe("jpg");
    expect(extensionForMime("image/png")).toBe("png");
    expect(extensionForMime("image/webp")).toBe("webp");
    expect(extensionForMime("image/avif")).toBe("jpg");
  });
});

describe("compressedFileName", () => {
  it("adds -allforone and swaps the extension to match the output", () => {
    expect(compressedFileName("Holiday Photo.PNG", "image/png")).toBe("Holiday Photo-allforone.png");
    expect(compressedFileName("Holiday Photo.PNG", "image/jpeg")).toBe("Holiday Photo-allforone.jpg");
    expect(compressedFileName("scan.webp", "image/webp")).toBe("scan-allforone.webp");
  });

  it("strips directory components from both slash styles", () => {
    expect(compressedFileName("C:\\Users\\me\\Pictures\\beach.jpeg", "image/jpeg")).toBe("beach-allforone.jpg");
    expect(compressedFileName("/tmp/photos/beach.jpeg", "image/jpeg")).toBe("beach-allforone.jpg");
  });

  it("replaces characters that are unsafe in file names", () => {
    expect(compressedFileName('a<b>c:"d"|e?f*.png', "image/png")).toBe("a-b-c--d--e-f--allforone.png");
  });

  it("collapses whitespace and trims leading dots", () => {
    expect(compressedFileName("  ...my   photo  .jpg", "image/jpeg")).toBe("my photo-allforone.jpg");
  });

  it("falls back to image when nothing usable is left", () => {
    expect(compressedFileName("", "image/jpeg")).toBe("image-allforone.jpg");
    expect(compressedFileName("....png", "image/png")).toBe("image-allforone.png");
  });

  it("caps very long stems at 90 characters", () => {
    const long = `${"a".repeat(200)}.png`;
    expect(compressedFileName(long, "image/png")).toBe(`${"a".repeat(90)}-allforone.png`);
  });
});
