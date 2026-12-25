import { describe, expect, it } from "vitest";
import {
  WATERMARK_SIZE_PERCENT,
  watermarkFontPx,
  watermarkPlacements,
  watermarkStrokePx,
} from "../src/lib/watermark";

describe("watermarkPlacements", () => {
  const W = 1000;
  const H = 600;
  const markW = 200;
  const markH = 50;

  it("anchors corner placements with the margin around the text box", () => {
    expect(watermarkPlacements(W, H, markW, markH, "top-left", 20)).toEqual([{ x: 120, y: 45 }]);
    expect(watermarkPlacements(W, H, markW, markH, "top-right", 20)).toEqual([{ x: 880, y: 45 }]);
    expect(watermarkPlacements(W, H, markW, markH, "bottom-left", 20)).toEqual([{ x: 120, y: 555 }]);
    expect(watermarkPlacements(W, H, markW, markH, "bottom-right", 20)).toEqual([{ x: 880, y: 555 }]);
  });

  it("centres the watermark for the centre placement", () => {
    expect(watermarkPlacements(W, H, markW, markH, "center", 0)).toEqual([{ x: 500, y: 300 }]);
  });

  it("centres oversized text instead of pushing it past an edge", () => {
    expect(watermarkPlacements(W, H, 1400, 50, "top-left", 20)).toEqual([{ x: 500, y: 45 }]);
    expect(watermarkPlacements(W, H, 200, 900, "bottom-right", 20)).toEqual([{ x: 880, y: 300 }]);
  });

  it("tiles a staggered grid that covers the whole canvas", () => {
    const tiles = watermarkPlacements(W, H, markW, markH, "tile", 20);
    expect(tiles.length).toBeGreaterThan(6);
    expect(Math.min(...tiles.map((tile) => tile.x))).toBeLessThan(0);
    expect(Math.max(...tiles.map((tile) => tile.x))).toBeGreaterThan(W);
    expect(Math.min(...tiles.map((tile) => tile.y))).toBeLessThan(0);
    expect(Math.max(...tiles.map((tile) => tile.y))).toBeGreaterThan(H);
    // Alternate rows are offset by half a step.
    const row0 = tiles.filter((tile) => tile.y === tiles[0]?.y).map((tile) => tile.x);
    const row1 = tiles.filter((tile) => tile.y === tiles[row0.length]?.y).map((tile) => tile.x);
    expect(row1.length).toBeGreaterThan(0);
    expect(Math.abs(Math.abs((row1[0] as number) - (row0[0] as number)) % (Math.max(markW * 2.1, 140)))).toBeGreaterThan(1);
  });

  it("rejects invalid sizes", () => {
    expect(() => watermarkPlacements(0, H, markW, markH, "center", 0)).toThrow(/Image size/);
    expect(() => watermarkPlacements(W, H, 0, markH, "center", 0)).toThrow(/no size/);
  });
});

describe("watermarkFontPx", () => {
  it("scales with image width and clamps at the extremes", () => {
    expect(watermarkFontPx(3000, "small")).toBe(Math.round(3000 * WATERMARK_SIZE_PERCENT.small));
    expect(watermarkFontPx(3000, "medium")).toBe(180);
    expect(watermarkFontPx(3000, "large")).toBe(270);
    expect(watermarkFontPx(100, "small")).toBe(10);
    expect(watermarkFontPx(100_000, "large")).toBe(400);
    expect(() => watermarkFontPx(0, "small")).toThrow(/positive/);
  });

  it("scales the outline with the font size", () => {
    expect(watermarkStrokePx(10)).toBe(1);
    expect(watermarkStrokePx(200)).toBe(6);
  });
});
