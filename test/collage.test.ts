import { describe, expect, it } from "vitest";
import {
  COLLAGE_MAX_IMAGES,
  COLLAGE_MAX_SIDE,
  DEFAULT_COLLAGE_OPTIONS,
  fitCollageImage,
  planCollage,
  type CollageOptions,
} from "../src/lib/collage";

const base: CollageOptions = { ...DEFAULT_COLLAGE_OPTIONS, gap: 10, padding: 20 };

describe("planCollage", () => {
  it("lays out a grid with fixed square cells and consistent gaps", () => {
    const plan = planCollage(
      [
        { width: 800, height: 600 },
        { width: 600, height: 600 },
        { width: 400, height: 800 },
      ],
      { ...base, layout: "grid", columns: 2, cell: 100 },
    );
    expect(plan.width).toBe(20 * 2 + 2 * 100 + 10);
    expect(plan.height).toBe(20 * 2 + 2 * 100 + 10);
    expect(plan.cells).toEqual([
      { x: 20, y: 20, width: 100, height: 100 },
      { x: 130, y: 20, width: 100, height: 100 },
      { x: 20, y: 130, width: 100, height: 100 },
    ]);
  });

  it("joins images in a row with a common height and proportional widths", () => {
    const plan = planCollage(
      [
        { width: 200, height: 100 },
        { width: 100, height: 200 },
      ],
      { ...base, layout: "row", join: 100, gap: 10, padding: 20 },
    );
    expect(plan.cells).toEqual([
      { x: 20, y: 20, width: 200, height: 100 },
      { x: 230, y: 20, width: 50, height: 100 },
    ]);
    expect(plan.width).toBe(20 * 2 + 200 + 50 + 10);
    expect(plan.height).toBe(20 * 2 + 100);
  });

  it("joins images in a column with a common width and proportional heights", () => {
    const plan = planCollage(
      [
        { width: 200, height: 100 },
        { width: 100, height: 200 },
      ],
      { ...base, layout: "column", join: 100, gap: 10, padding: 20 },
    );
    expect(plan.cells).toEqual([
      { x: 20, y: 20, width: 100, height: 50 },
      { x: 20, y: 80, width: 100, height: 200 },
    ]);
    expect(plan.width).toBe(20 * 2 + 100);
    expect(plan.height).toBe(20 * 2 + 50 + 200 + 10);
  });

  it("clamps oversized output to the 6000 px side limit while keeping proportions", () => {
    const wide = Array.from({ length: 8 }, () => ({ width: 1000, height: 1000 }));
    const plan = planCollage(wide, { ...base, layout: "row", join: 1000, gap: 0, padding: 0 });
    expect(plan.width).toBe(COLLAGE_MAX_SIDE);
    expect(plan.height).toBeLessThanOrEqual(COLLAGE_MAX_SIDE);
    expect(plan.cells).toHaveLength(8);
    const last = plan.cells[7];
    expect((last?.x ?? 0) + (last?.width ?? 0)).toBeLessThanOrEqual(plan.width);
  });

  it("validates image count and dimensions", () => {
    expect(() => planCollage([], base)).toThrow(/at least one image/);
    expect(() =>
      planCollage(
        Array.from({ length: COLLAGE_MAX_IMAGES + 1 }, () => ({ width: 10, height: 10 })),
        base,
      ),
    ).toThrow(/up to 12 images/);
    expect(() => planCollage([{ width: 0, height: 10 }], base)).toThrow(/invalid size/);
  });
});

describe("fitCollageImage", () => {
  it("cover fills the cell and crops the overflow symmetrically", () => {
    const rect = fitCollageImage(200, 100, 100, 100, "cover");
    expect(rect.width).toBe(200);
    expect(rect.height).toBe(100);
    expect(rect.x).toBe(-50);
    expect(rect.y).toBe(0);
  });

  it("contain keeps the whole image inside the cell with letterboxing", () => {
    const rect = fitCollageImage(200, 100, 100, 100, "contain");
    expect(rect).toEqual({ x: 0, y: 25, width: 100, height: 50 });
  });

  it("rejects zero sizes", () => {
    expect(() => fitCollageImage(0, 10, 10, 10, "cover")).toThrow(/positive/);
  });
});
