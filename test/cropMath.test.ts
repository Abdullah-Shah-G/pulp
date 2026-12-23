import { describe, expect, it } from "vitest";
import { cropPixels, moveCrop, resizeCrop } from "../src/lib/cropMath";
import type { NormalizedRect } from "../src/lib/imageOps";

function expectRect(actual: NormalizedRect, expected: NormalizedRect): void {
  expect(actual.x).toBeCloseTo(expected.x, 10);
  expect(actual.y).toBeCloseTo(expected.y, 10);
  expect(actual.w).toBeCloseTo(expected.w, 10);
  expect(actual.h).toBeCloseTo(expected.h, 10);
}

describe("moveCrop", () => {
  it("moves a rectangle and clamps it to the image", () => {
    const rect = { x: 0.2, y: 0.2, w: 0.5, h: 0.5 };
    expectRect(moveCrop(rect, 0.1, -0.1), { x: 0.3, y: 0.1, w: 0.5, h: 0.5 });
    expectRect(moveCrop(rect, 5, 5), { x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
    expectRect(moveCrop(rect, -5, -5), { x: 0, y: 0, w: 0.5, h: 0.5 });
  });
});

describe("resizeCrop without an aspect lock", () => {
  const rect = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 };

  it("resizes from the south-east corner", () => {
    expectRect(resizeCrop(rect, "se", 0.1, 0.1, null, 1), { x: 0.2, y: 0.2, w: 0.5, h: 0.5 });
    expectRect(resizeCrop(rect, "se", -1, -1, null, 1), { x: 0.2, y: 0.2, w: 0.04, h: 0.04 });
    expectRect(resizeCrop(rect, "se", 1, 1, null, 1), { x: 0.2, y: 0.2, w: 0.8, h: 0.8 });
  });

  it("resizes from the south-west corner, moving the left edge", () => {
    expectRect(resizeCrop(rect, "sw", -0.1, 0.1, null, 1), { x: 0.1, y: 0.2, w: 0.5, h: 0.5 });
    expectRect(resizeCrop(rect, "sw", -1, 1, null, 1), { x: 0, y: 0.2, w: 0.6, h: 0.8 });
    expectRect(resizeCrop(rect, "sw", 1, -1, null, 1), { x: 0.56, y: 0.2, w: 0.04, h: 0.04 });
  });

  it("resizes from the north-east corner, moving the top edge", () => {
    expectRect(resizeCrop(rect, "ne", 0.1, -0.1, null, 1), { x: 0.2, y: 0.1, w: 0.5, h: 0.5 });
    expectRect(resizeCrop(rect, "ne", 1, -1, null, 1), { x: 0.2, y: 0, w: 0.8, h: 0.6 });
  });

  it("resizes from the north-west corner, moving both edges", () => {
    expectRect(resizeCrop(rect, "nw", -0.1, -0.1, null, 1), { x: 0.1, y: 0.1, w: 0.5, h: 0.5 });
    expectRect(resizeCrop(rect, "nw", -1, -1, null, 1), { x: 0, y: 0, w: 0.6, h: 0.6 });
    expectRect(resizeCrop(rect, "nw", 1, 1, null, 1), { x: 0.56, y: 0.56, w: 0.04, h: 0.04 });
  });
});

describe("resizeCrop with a locked aspect", () => {
  // Image is 1000×500 (aspect 2); crop is 1:1 so k = 2 (normalized height = 2 × width).
  const imageAspect = 2;
  const cropAspect = 1;
  const start = { x: 0.2, y: 0.1, w: 0.3, h: 0.6 };

  it("keeps width/height locked to the crop aspect after converting to pixels", () => {
    for (const handle of ["nw", "ne", "sw", "se"] as const) {
      for (const delta of [-0.25, 0, 0.2, 2]) {
        const next = resizeCrop(start, handle, delta, delta, cropAspect, imageAspect);
        const pixels = cropPixels(next, 1000, 500);
        expect(pixels.width).toBe(pixels.height);
        expect(next.x).toBeGreaterThanOrEqual(-1e-9);
        expect(next.y).toBeGreaterThanOrEqual(-1e-9);
        expect(next.x + next.w).toBeLessThanOrEqual(1 + 1e-9);
        expect(next.y + next.h).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
  });

  it("anchors the opposite corner when dragging", () => {
    const se = resizeCrop(start, "se", 0.1, 0, cropAspect, imageAspect);
    expect(se.x).toBeCloseTo(0.2, 10);
    expect(se.y).toBeCloseTo(0.1, 10);
    expect(se.h).toBeCloseTo(se.w * 2, 10);

    const nw = resizeCrop(start, "nw", -0.05, 0, cropAspect, imageAspect);
    expect(nw.x + nw.w).toBeCloseTo(0.5, 10);
    expect(nw.y + nw.h).toBeCloseTo(0.7, 10);
    expect(nw.h).toBeCloseTo(nw.w * 2, 10);

    const sw = resizeCrop(start, "sw", -0.05, 0, cropAspect, imageAspect);
    expect(sw.x + sw.w).toBeCloseTo(0.5, 10);
    expect(sw.y).toBeCloseTo(0.1, 10);

    const ne = resizeCrop(start, "ne", 0.05, 0, cropAspect, imageAspect);
    expect(ne.y + ne.h).toBeCloseTo(0.7, 10);
    expect(ne.x).toBeCloseTo(0.2, 10);
  });

  it("keeps a portrait crop inside a wide image", () => {
    // Image aspect 0.5 (tall), crop aspect 2 (wide) → k = 0.25.
    const next = resizeCrop({ x: 0.1, y: 0.1, w: 0.6, h: 0.15 }, "se", 1, 1, 2, 0.5);
    expect(next.x + next.w).toBeLessThanOrEqual(1 + 1e-9);
    expect(next.y + next.h).toBeLessThanOrEqual(1 + 1e-9);
    expect(next.h).toBeCloseTo(next.w * 0.25, 10);
    expect(next.w).toBeLessThanOrEqual(0.9 + 1e-9);
  });
});

describe("cropPixels", () => {
  it("rounds pixel sizes and never returns zero", () => {
    expect(cropPixels({ x: 0.25, y: 0.5, w: 0.5, h: 0.5 }, 1920, 1080)).toEqual({ width: 960, height: 540 });
    expect(cropPixels({ x: 0, y: 0, w: 0.00001, h: 0.00001 }, 10, 10)).toEqual({ width: 1, height: 1 });
  });
});
