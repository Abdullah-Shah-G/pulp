import { describe, expect, it } from "vitest";
import { MAX_TILES, describeTiles, planTiles, tileName, tileRect } from "../src/lib/imageSplit";

describe("planTiles", () => {
  it("splits a 3000×2250 image into a 3×2 grid of 1000×1125 tiles", () => {
    const tiles = planTiles(3000, 2250, { columns: 3, rows: 2 });
    expect(tiles).toHaveLength(6);
    expect(tiles[0]).toEqual({ index: 1, column: 0, row: 0, x: 0, y: 0, width: 1000, height: 1125 });
    expect(tiles[2]).toMatchObject({ column: 2, row: 0, x: 2000, width: 1000 });
    expect(tiles[5]).toMatchObject({ column: 2, row: 1, x: 2000, y: 1125, width: 1000, height: 1125 });
    expect(tiles.map((tile) => tile.index)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("crops the last tile to the image bounds when the size doesn't divide evenly", () => {
    const tiles = planTiles(1000, 500, { columns: 3, rows: 2 });
    // Grid boundaries are rounded evenly: 0, 333, 667, 1000 → widths 333, 334, 333.
    expect(tiles[0]).toMatchObject({ x: 0, width: 333 });
    expect(tiles[1]).toMatchObject({ x: 333, width: 334 });
    expect(tiles[2]).toMatchObject({ x: 667, width: 333 });
    expect(tiles[3]).toMatchObject({ y: 250, height: 250 });
    // Every tile stays inside the image.
    for (const tile of tiles) {
      expect(tile.x).toBeGreaterThanOrEqual(0);
      expect(tile.y).toBeGreaterThanOrEqual(0);
      expect(tile.x + tile.width).toBeLessThanOrEqual(1000);
      expect(tile.y + tile.height).toBeLessThanOrEqual(500);
    }
  });

  it("uses fixed tile sizes and adds an overlap between neighbours", () => {
    const plain = planTiles(1000, 500, { columns: 1, rows: 1, tileWidth: 400, tileHeight: 300 });
    // 1000×500 with 400×300 fixed tiles: x at 0, 400, 600; y at 0, 200 (last row cropped to 200 high).
    expect(plain.map((tile) => [tile.x, tile.y, tile.width, tile.height])).toEqual([
      [0, 0, 400, 300],
      [400, 0, 400, 300],
      [600, 0, 400, 300],
      [0, 200, 400, 300],
      [400, 200, 400, 300],
      [600, 200, 400, 300],
    ]);
    const overlap = planTiles(1000, 500, { columns: 1, rows: 1, tileWidth: 400, tileHeight: 300, overlap: 50 });
    expect(overlap.map((tile) => tile.x)).toContain(350);
    expect(overlap[0]!.x).toBe(0);
    expect(overlap.some((tile) => tile.x === 350)).toBe(true);
  });

  it("handles single tiles, tiny images and clamps bad options", () => {
    expect(planTiles(800, 600, { columns: 1, rows: 1 })).toEqual([{ index: 1, column: 0, row: 0, x: 0, y: 0, width: 800, height: 600 }]);
    const tiny = planTiles(10, 6, { columns: 4, rows: 4 });
    expect(tiny.length).toBeGreaterThan(0);
    expect(tiny.every((tile) => tile.width >= 1 && tile.height >= 1)).toBe(true);
    const clamped = planTiles(100, 100, { columns: 0, rows: -5, tileWidth: 1, tileHeight: 9999 });
    expect(clamped[0]!.width).toBeGreaterThanOrEqual(8);
    const huge = planTiles(2000, 2000, { columns: 1, rows: 1, tileWidth: 8, tileHeight: 8, overlap: 0 });
    expect(huge.length).toBe(MAX_TILES);
  });
});

describe("describeTiles and tile naming", () => {
  it("summarises the grid and per-tile sizes", () => {
    expect(describeTiles(planTiles(3000, 2250, { columns: 3, rows: 2 }))).toBe("3 × 2 grid · 6 tiles · 1000 × 1125 px each");
    expect(describeTiles(planTiles(1000, 500, { columns: 3, rows: 2 }))).toBe("3 × 2 grid · 6 tiles · 333–334 × 250 px");
    expect(describeTiles([])).toBe("No tiles");
  });

  it("names tiles by 1-based row and column with padding", () => {
    const tiles = planTiles(3000, 2250, { columns: 3, rows: 2 });
    expect(tileName("photo", tiles[0]!, "png", 6)).toBe("photo-r01-c01.png");
    expect(tileName("photo", tiles[5]!, "jpg", 6)).toBe("photo-r02-c03.jpg");
    expect(tileName("photo", tiles[0]!, "png", 120)).toBe("photo-r001-c001.png");
  });

  it("maps a tile to its source rectangle", () => {
    const [tile] = planTiles(1000, 500, { columns: 1, rows: 1 });
    expect(tileRect(tile!)).toEqual({ sx: 0, sy: 0, sw: 1000, sh: 500 });
  });
});
