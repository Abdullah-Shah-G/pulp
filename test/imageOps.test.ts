import { describe, expect, it } from "vitest";
import { EXPORT_FORMATS, exportFormat, fitAspectRect, orientedSize } from "../src/lib/imageOps";

describe("export formats", () => {
  it("exposes JPEG, PNG and WebP with unique extensions", () => {
    expect(EXPORT_FORMATS.map((format) => format.mime)).toEqual(["image/jpeg", "image/png", "image/webp"]);
    expect(new Set(EXPORT_FORMATS.map((format) => format.extension)).size).toBe(3);
    expect(EXPORT_FORMATS.filter((format) => format.lossless).map((format) => format.extension)).toEqual(["png"]);
  });

  it("looks up a format by MIME type", () => {
    expect(exportFormat("image/jpeg").extension).toBe("jpg");
    expect(exportFormat("image/webp").label).toBe("WebP");
  });
});

describe("orientedSize", () => {
  it("swaps dimensions for quarter turns only", () => {
    expect(orientedSize(400, 300, 0)).toEqual({ width: 400, height: 300 });
    expect(orientedSize(400, 300, 90)).toEqual({ width: 300, height: 400 });
    expect(orientedSize(400, 300, 180)).toEqual({ width: 400, height: 300 });
    expect(orientedSize(400, 300, 270)).toEqual({ width: 300, height: 400 });
  });
});

describe("fitAspectRect", () => {
  it("selects the whole image when no aspect is requested", () => {
    expect(fitAspectRect(null, 1000, 500)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });

  it("fits a wider crop by narrowing the width", () => {
    // 2:1 image with a 1:1 crop → half the width, full height, centred.
    const rect = fitAspectRect(1, 1000, 500);
    expect(rect.x).toBeCloseTo(0.25, 10);
    expect(rect.y).toBe(0);
    expect(rect.w).toBeCloseTo(0.5, 10);
    expect(rect.h).toBe(1);
  });

  it("fits a taller crop by narrowing the height", () => {
    // 1:1 image with a 2:1 crop → half the height, full width, centred.
    const rect = fitAspectRect(2, 500, 500);
    expect(rect.x).toBe(0);
    expect(rect.y).toBeCloseTo(0.25, 10);
    expect(rect.w).toBe(1);
    expect(rect.h).toBeCloseTo(0.5, 10);
  });

  it("keeps the requested pixel aspect ratio", () => {
    for (const [width, height, aspect] of [
      [1920, 1080, 16 / 9],
      [1920, 1080, 3 / 4],
      [600, 900, 4 / 3],
      [800, 800, 3],
    ] as const) {
      const rect = fitAspectRect(aspect, width, height);
      expect((rect.w * width) / (rect.h * height)).toBeCloseTo(aspect, 8);
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.w).toBeCloseTo(1 - rect.x, 10);
      expect(rect.y + rect.h).toBeCloseTo(1 - rect.y, 10);
    }
  });
});
