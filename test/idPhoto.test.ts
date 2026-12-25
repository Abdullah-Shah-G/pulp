import { describe, expect, it } from "vitest";
import {
  ID_PHOTO_PRESETS,
  ID_SHEETS,
  computeCropSource,
  customPreset,
  getSheet,
  layoutSheet,
  photoPixelSize,
} from "../src/lib/idPhoto";

describe("passport & ID photo sizes", () => {
  it("converts the common presets to 300 dpi pixels", () => {
    const eu = ID_PHOTO_PRESETS.find((preset) => preset.id === "eu-uk")!;
    expect(photoPixelSize(eu)).toEqual({ width: 413, height: 531 });
    const us = ID_PHOTO_PRESETS.find((preset) => preset.id === "us-2x2")!;
    expect(photoPixelSize(us)).toEqual({ width: 602, height: 602 });
    const china = ID_PHOTO_PRESETS.find((preset) => preset.id === "china-visa")!;
    expect(photoPixelSize(china)).toEqual({ width: 390, height: 567 });
    const canada = ID_PHOTO_PRESETS.find((preset) => preset.id === "canada")!;
    expect(photoPixelSize(canada)).toEqual({ width: 591, height: 827 });
    expect(photoPixelSize(canada, 600)).toEqual({ width: 1181, height: 1654 });
  });

  it("clamps custom millimetre sizes and formats a readable label", () => {
    expect(customPreset(35, 45)).toMatchObject({ id: "custom", detail: "35 × 45 mm", widthMm: 35, heightMm: 45 });
    expect(customPreset(5, 500)).toMatchObject({ widthMm: 20, heightMm: 160, detail: "20 × 160 mm" });
    expect(customPreset(Number.NaN, Number.NaN)).toMatchObject({ widthMm: 35, heightMm: 45 });
    expect(customPreset(33.5, 48)).toMatchObject({ detail: "33.5 × 48 mm" });
  });

  it("defines the two print sheets at 300 dpi", () => {
    expect(ID_SHEETS.map((sheet) => [sheet.id, sheet.widthPx, sheet.heightPx])).toEqual([
      ["4x6", 1200, 1800],
      ["a4", 2480, 3508],
    ]);
    expect(getSheet("a4").id).toBe("a4");
    expect(getSheet("nope" as never).id).toBe("4x6");
  });
});

describe("print sheet layout", () => {
  it("fits six 35 × 45 mm photos on a 4 × 6 print, centred with margins", () => {
    const sheet = getSheet("4x6");
    const layout = layoutSheet(sheet, 413, 531);
    expect(layout.fits).toBe(true);
    expect(layout.columns).toBe(2);
    expect(layout.rows).toBe(3);
    expect(layout.count).toBe(6);
    expect(layout.placements).toHaveLength(6);
    expect(layout.marginPx).toBe(47);
    expect(layout.gapPx).toBe(24);
    expect(layout.totalWidth).toBe(2 * 413 + 24);
    expect(layout.totalHeight).toBe(3 * 531 + 2 * 24);
    const startX = (1200 - layout.totalWidth) / 2;
    const startY = (1800 - layout.totalHeight) / 2;
    expect(layout.placements[0]).toMatchObject({ row: 0, column: 0, w: 413, h: 531 });
    expect(layout.placements[0]!.x).toBe(Math.round(startX));
    expect(layout.placements[0]!.y).toBe(Math.round(startY));
    expect(layout.placements[5]).toMatchObject({ row: 2, column: 1 });
    for (const placement of layout.placements) {
      expect(placement.x).toBeGreaterThanOrEqual(layout.marginPx);
      expect(placement.y).toBeGreaterThanOrEqual(layout.marginPx);
      expect(placement.x + placement.w).toBeLessThanOrEqual(sheet.widthPx - layout.marginPx);
      expect(placement.y + placement.h).toBeLessThanOrEqual(sheet.heightPx - layout.marginPx);
    }
  });

  it("fits 30 EU photos on A4 and fewer 50 × 70 mm photos", () => {
    const a4 = getSheet("a4");
    expect(layoutSheet(a4, 413, 531).count).toBe(30);
    expect(layoutSheet(a4, 591, 827).count).toBe(12);
    expect(layoutSheet(getSheet("4x6"), 602, 602).count).toBe(2);
    expect(layoutSheet(getSheet("4x6"), 591, 827).count).toBe(2);
  });

  it("reports honestly when a photo is larger than the sheet", () => {
    const layout = layoutSheet(getSheet("4x6"), 1300, 1700);
    expect(layout.fits).toBe(false);
    expect(layout.count).toBe(0);
    expect(layout.placements).toEqual([]);
    expect(layout.columns).toBe(0);
    expect(layout.rows).toBe(0);
  });

  it("honours custom margin and gap options and minimum one row/column", () => {
    const layout = layoutSheet({ widthPx: 500, heightPx: 500 }, 200, 200, { marginMm: 0, gapMm: 0 });
    expect(layout.count).toBe(4);
    expect(layout.marginPx).toBe(0);
    expect(layout.gapPx).toBe(0);
    expect(layout.placements[0]).toMatchObject({ x: 50, y: 50 });
    expect(layout.placements[3]).toMatchObject({ x: 250, y: 250 });
    const single = layoutSheet({ widthPx: 500, heightPx: 500 }, 400, 400, { marginMm: 0, gapMm: 0 });
    expect(single.count).toBe(1);
    expect(single.placements[0]).toMatchObject({ x: 50, y: 50, w: 400, h: 400 });
  });
});

describe("focal crop maths", () => {
  it("centre-crops a square source to a portrait target", () => {
    const crop = computeCropSource(1000, 1000, 35 / 45, 1, 0.5, 0.5);
    expect(crop.sw).toBeCloseTo(777.78, 2);
    expect(crop.sh).toBeCloseTo(1000, 2);
    expect(crop.sx).toBeCloseTo(111.11, 2);
    expect(crop.sy).toBe(0);
  });

  it("clamps the focal point inside the image bounds", () => {
    const left = computeCropSource(2000, 1000, 35 / 45, 1, 0, 0.5);
    expect(left.sx).toBe(0);
    expect(left.sy).toBe(0);
    const right = computeCropSource(2000, 1000, 35 / 45, 1, 1, 1);
    expect(right.sx).toBeCloseTo(2000 - right.sw, 6);
    expect(right.sy).toBe(0);
  });

  it("zooms in by shrinking both crop dimensions", () => {
    const base = computeCropSource(1200, 1600, 1, 1, 0.5, 0.5);
    expect(base).toMatchObject({ sx: 0, sy: 200, sw: 1200, sh: 1200 });
    const zoomed = computeCropSource(1200, 1600, 1, 2, 0.5, 0.5);
    expect(zoomed).toMatchObject({ sx: 300, sy: 500, sw: 600, sh: 600 });
    const clamped = computeCropSource(1200, 1600, 1, 99, 0.5, 0.5);
    expect(clamped.sw).toBeCloseTo(1200 / 4, 6);
  });

  it("handles odd inputs defensively", () => {
    const crop = computeCropSource(0, -5, Number.NaN, Number.NaN, Number.NaN, Number.NaN);
    expect(crop.sw).toBeGreaterThan(0);
    expect(crop.sh).toBeGreaterThan(0);
    expect(Number.isFinite(crop.sx)).toBe(true);
    expect(Number.isFinite(crop.sy)).toBe(true);
  });
});
