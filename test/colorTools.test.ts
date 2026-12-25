import { describe, expect, it } from "vitest";
import {
  buildGradient,
  extractPalette,
  formatOklch,
  normaliseAngle,
  oklchToRgb,
  rgbToHex,
  rgbToOklch,
  type Rgb,
} from "../src/lib/color";

function rgbaPixels(colors: Array<[number, number, number, number?]>): Uint8ClampedArray {
  const data = new Uint8ClampedArray(colors.length * 4);
  colors.forEach(([r, g, b, a = 255], index) => {
    data[index * 4] = r;
    data[index * 4 + 1] = g;
    data[index * 4 + 2] = b;
    data[index * 4 + 3] = a;
  });
  return data;
}

describe("OKLCH conversion", () => {
  it("converts black, white and the sRGB red primary to the reference values", () => {
    const black = rgbToOklch({ r: 0, g: 0, b: 0 });
    expect(black.l).toBeCloseTo(0, 6);
    expect(black.c).toBeCloseTo(0, 6);
    expect(black.h).toBe(0);

    const white = rgbToOklch({ r: 255, g: 255, b: 255 });
    expect(white.l).toBeCloseTo(1, 4);
    expect(white.c).toBeLessThan(0.0001);

    const red = rgbToOklch({ r: 255, g: 0, b: 0 });
    expect(red.l).toBeCloseTo(0.62796, 3);
    expect(red.c).toBeCloseTo(0.25768, 3);
    expect(red.h).toBeCloseTo(29.23, 1);
  });

  it("formats CSS oklch() strings with percent lightness and achromatic hue 0", () => {
    expect(formatOklch({ r: 255, g: 0, b: 0 })).toBe("oklch(62.8% 0.258 29.2)");
    expect(formatOklch({ r: 255, g: 255, b: 255 })).toBe("oklch(100.0% 0.000 0.0)");
    expect(formatOklch({ r: 128, g: 128, b: 128 })).toBe("oklch(60.0% 0.000 0.0)");
    expect(formatOklch({ r: 12, g: 16, b: 15 })).toBe("oklch(16.8% 0.007 178.7)");
  });

  it("round-trips sRGB colours through OKLCH within one 8-bit step", () => {
    const samples: Rgb[] = [
      { r: 255, g: 90, b: 54 }, // press orange
      { r: 110, g: 231, b: 200 }, // mint
      { r: 255, g: 180, b: 84 }, // amber
      { r: 244, g: 241, b: 230 }, // paper
      { r: 12, g: 16, b: 15 }, // ink
      { r: 59, g: 130, b: 246 },
      { r: 168, g: 85, b: 247 },
      { r: 128, g: 128, b: 128 },
      { r: 0, g: 0, b: 0 },
      { r: 255, g: 255, b: 255 },
    ];
    for (const sample of samples) {
      const back = oklchToRgb(rgbToOklch(sample));
      expect(Math.abs(back.r - sample.r), `${rgbToHex(sample)} red`).toBeLessThanOrEqual(1);
      expect(Math.abs(back.g - sample.g), `${rgbToHex(sample)} green`).toBeLessThanOrEqual(1);
      expect(Math.abs(back.b - sample.b), `${rgbToHex(sample)} blue`).toBeLessThanOrEqual(1);
    }
  });
});

describe("dominant palette extraction", () => {
  it("ranks pure colours by their share of opaque pixels", () => {
    const pixels = rgbaPixels([
      [255, 0, 0],
      [255, 0, 0],
      [255, 0, 0],
      [0, 0, 255],
    ]);
    const palette = extractPalette(pixels, 4);
    expect(palette).toHaveLength(2);
    expect(palette[0]!.hex).toBe("#ff0000");
    expect(palette[0]!.share).toBeCloseTo(0.75, 6);
    expect(palette[1]!.hex).toBe("#0000ff");
    expect(palette[1]!.share).toBeCloseTo(0.25, 6);
    expect(palette[0]!.count + palette[1]!.count).toBe(4);
  });

  it("caps the palette at the requested size and shares sum to one", () => {
    const colors: Array<[number, number, number]> = [];
    for (let index = 0; index < 64; index += 1) {
      colors.push([index * 4, 255 - index * 4, (index * 37) % 256]);
    }
    const palette = extractPalette(rgbaPixels(colors), 4);
    expect(palette.length).toBeLessThanOrEqual(4);
    expect(palette.length).toBeGreaterThanOrEqual(2);
    const shareTotal = palette.reduce((sum, entry) => sum + entry.share, 0);
    expect(shareTotal).toBeCloseTo(1, 6);
    for (let index = 1; index < palette.length; index += 1) {
      expect(palette[index - 1]!.count).toBeGreaterThanOrEqual(palette[index]!.count);
    }
    for (const entry of palette) expect(entry.hex).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("ignores transparent pixels and returns nothing for a fully transparent image", () => {
    const pixels = rgbaPixels([
      [255, 90, 54, 255],
      [110, 231, 200, 200],
      [0, 0, 0, 0],
      [12, 16, 15, 20],
    ]);
    const palette = extractPalette(pixels, 4);
    expect(palette.map((entry) => entry.hex).sort()).toEqual(["#6ee7c8", "#ff5a36"]);
    expect(palette[0]!.share + palette[1]!.share).toBeCloseTo(1, 6);
    expect(extractPalette(rgbaPixels([[0, 0, 0, 0], [10, 10, 10, 10]]), 4)).toEqual([]);
    expect(extractPalette([], 4)).toEqual([]);
  });

  it("handles single-colour images and odd option values", () => {
    const single = extractPalette(rgbaPixels([[12, 16, 15], [12, 16, 15]]), 6);
    expect(single).toHaveLength(1);
    expect(single[0]).toMatchObject({ hex: "#0c100f", share: 1, count: 2 });
    expect(extractPalette(rgbaPixels([[255, 0, 0]]), 1)).toHaveLength(1);
    expect(extractPalette(rgbaPixels([[255, 0, 0]]), Number.NaN)).toHaveLength(1);
    const alphaZero = extractPalette(rgbaPixels([[255, 0, 0, 0], [0, 255, 0, 0]]), 2, 0);
    expect(alphaZero).toHaveLength(2);
  });
});

describe("gradient builder", () => {
  it("builds a two-stop linear gradient with a normalised angle", () => {
    expect(buildGradient({ from: "#ff5a36", to: "#6ee7c8", angle: 135 })).toBe(
      "linear-gradient(135deg, #ff5a36 0%, #6ee7c8 100%)",
    );
    expect(buildGradient({ from: "#ff5a36", to: "#6ee7c8", angle: -45 })).toBe(
      "linear-gradient(315deg, #ff5a36 0%, #6ee7c8 100%)",
    );
    expect(buildGradient({ from: "#ff5a36", to: "#6ee7c8", angle: 405 })).toBe(
      "linear-gradient(45deg, #ff5a36 0%, #6ee7c8 100%)",
    );
    expect(buildGradient({ from: "#ff5a36", to: "#6ee7c8", angle: 22.5 })).toBe(
      "linear-gradient(22.5deg, #ff5a36 0%, #6ee7c8 100%)",
    );
    expect(buildGradient({ from: "#ff5a36", to: "#6ee7c8" })).toBe("linear-gradient(180deg, #ff5a36 0%, #6ee7c8 100%)");
  });

  it("adds an optional middle stop and builds radial gradients", () => {
    expect(buildGradient({ from: "#ff5a36", to: "#6ee7c8", via: "#ffb454", angle: 90 })).toBe(
      "linear-gradient(90deg, #ff5a36 0%, #ffb454 50%, #6ee7c8 100%)",
    );
    expect(buildGradient({ from: "#0c100f", to: "#f4f1e6", type: "radial" })).toBe(
      "radial-gradient(circle at 50% 50%, #0c100f 0%, #f4f1e6 100%)",
    );
    expect(buildGradient({ from: "", to: "  ", via: "  " })).toBe("linear-gradient(180deg, #000000 0%, #000000 100%)");
  });

  it("normalises angles defensively", () => {
    expect(normaliseAngle(0)).toBe(0);
    expect(normaliseAngle(360)).toBe(0);
    expect(normaliseAngle(-90)).toBe(270);
    expect(normaliseAngle(720.5)).toBe(0.5);
    expect(normaliseAngle(Number.NaN)).toBe(0);
    expect(normaliseAngle(Number.POSITIVE_INFINITY)).toBe(0);
  });
});
