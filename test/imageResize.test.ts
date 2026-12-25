import { describe, expect, it } from "vitest";
import { MAX_UPSCALED_PIXELS, nearestResize, planUpscale, smoothSteps, unsharpMask, upscaleName } from "../src/lib/imageResize";

describe("planUpscale", () => {
  it("scales width and height together", () => {
    expect(planUpscale(3000, 2250, 2)).toMatchObject({ width: 6000, height: 4500, scale: 2, requestedScale: 2, clamped: false });
    expect(planUpscale(800, 600, 1.5)).toMatchObject({ width: 1200, height: 900, scale: 1.5 });
    expect(planUpscale(100, 100, 4)).toMatchObject({ width: 400, height: 400 });
  });

  it("caps the output at maxPixels and reports the clamp", () => {
    // 1000×1000 at 4× would be 16 MP; a 4 MP cap allows only 2×.
    const plan = planUpscale(1000, 1000, 4, 4_000_000);
    expect(plan.width).toBe(2000);
    expect(plan.height).toBe(2000);
    expect(plan.scale).toBe(2);
    expect(plan.clamped).toBe(true);
    expect(plan.width * plan.height).toBeLessThanOrEqual(4_000_000);
    expect(plan.maxScale).toBe(2);
  });

  it("rounds down when the pixel estimate overshoots after rounding", () => {
    const plan = planUpscale(7, 3, 8, 21 * 4); // 84 px cap
    expect(plan.width * plan.height).toBeLessThanOrEqual(84);
    expect(plan.clamped).toBe(true);
  });

  it("never shrinks and clamps bad input", () => {
    expect(planUpscale(500, 500, 0.5)).toMatchObject({ width: 500, height: 500, scale: 1, requestedScale: 1 });
    expect(planUpscale(500, 500, Number.NaN)).toMatchObject({ width: 500, height: 500, scale: 1 });
    expect(planUpscale(100, 100, 20)).toMatchObject({ scale: 8, requestedScale: 8, width: 800, height: 800 });
    expect(planUpscale(100, 100, 2, MAX_UPSCALED_PIXELS * 4).width).toBe(200);
  });
});

describe("smoothSteps", () => {
  it("splits larger factors into steps of at most 2×", () => {
    expect(smoothSteps(1)).toEqual([1]);
    expect(smoothSteps(1.5)).toEqual([1.5]);
    expect(smoothSteps(2)).toEqual([2]);
    expect(smoothSteps(3)).toEqual([2, 3]);
    expect(smoothSteps(4)).toEqual([2, 4]);
    expect(smoothSteps(8)).toEqual([2, 4, 8]);
    expect(smoothSteps(1.25)).toEqual([1.25]);
  });
});

describe("nearestResize", () => {
  it("doubles each pixel into a 2×2 block", () => {
    const source = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 0, 255]);
    const out = nearestResize(source, 2, 2, 4, 4);
    expect(out.length).toBe(4 * 4 * 4);
    const px = (index: number) => [...out.subarray(index * 4, index * 4 + 4)];
    expect(px(0)).toEqual([255, 0, 0, 255]);
    expect(px(1)).toEqual([255, 0, 0, 255]);
    expect(px(4)).toEqual([255, 0, 0, 255]);
    expect(px(3)).toEqual([0, 255, 0, 255]);
    expect(px(12)).toEqual([0, 0, 255, 255]);
    expect(px(15)).toEqual([255, 255, 0, 255]);
  });
});

describe("unsharpMask", () => {
  it("increases contrast at an edge while leaving flat areas alone", () => {
    // 5×5: left two columns dark, right three columns bright.
    const width = 5;
    const height = 5;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const value = x < 2 ? 40 : 200;
        const index = (y * width + x) * 4;
        data.set([value, value, value, 255], index);
      }
    }
    const flatBefore = data[(2 * width + 1) * 4]!; // pixel in the dark flat region
    unsharpMask(data, width, height, 150);
    // The dark pixel next to the edge gets darker; the bright pixel next to it gets brighter.
    const darkEdge = data[(2 * width + 1) * 4]!;
    const brightEdge = data[(2 * width + 2) * 4]!;
    expect(darkEdge).toBeLessThan(flatBefore);
    expect(brightEdge).toBeGreaterThan(200);
    // A far-away corner pixel of the dark region stays untouched by the 3×3 kernel for columns 0..1? column 0 has no white neighbours.
    expect(data[(0 * width + 0) * 4]).toBe(40);
  });

  it("is a no-op for zero amount, tiny images or alpha pixels", () => {
    const tiny = new Uint8ClampedArray(2 * 2 * 4).fill(100);
    unsharpMask(tiny, 2, 2, 100);
    expect([...tiny.subarray(0, 4)]).toEqual([100, 100, 100, 100]);
    const data = new Uint8ClampedArray(3 * 3 * 4);
    for (let index = 0; index < data.length; index += 4) data.set([100, 150, 200, 77], index);
    const copy = new Uint8ClampedArray(data);
    unsharpMask(data, 3, 3, 0);
    expect(data).toEqual(copy);
    // Alpha is never modified even with sharpening on.
    unsharpMask(data, 3, 3, 100);
    for (let index = 3; index < data.length; index += 4) expect(data[index]).toBe(77);
  });
});

describe("upscaleName", () => {
  it("labels whole and fractional scales cleanly", () => {
    expect(upscaleName("photo", 2, "png")).toBe("photo-2x.png");
    expect(upscaleName("photo", 1.5, "jpg")).toBe("photo-1.5x.jpg");
    expect(upscaleName("photo", 3, "webp")).toBe("photo-3x.webp");
  });
});
