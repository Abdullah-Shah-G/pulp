import { describe, expect, it } from "vitest";
import { DEFAULT_GRAY_SETTINGS, applyGray, cleanBackground, cropPixels, luma, opaqueBounds } from "../src/lib/imageEffects";

function pixels(colors: Array<[number, number, number, number]>): Uint8ClampedArray {
  const data = new Uint8ClampedArray(colors.length * 4);
  colors.forEach((color, index) => data.set(color, index * 4));
  return data;
}

const read = (data: Uint8ClampedArray, index: number) => [data[index * 4], data[index * 4 + 1], data[index * 4 + 2], data[index * 4 + 3]];

describe("applyGray", () => {
  it("converts to Rec. 709 grayscale and leaves alpha alone", () => {
    const data = pixels([[255, 0, 0, 200], [0, 255, 0, 128]]);
    applyGray(data, 2, 1, DEFAULT_GRAY_SETTINGS);
    const red = luma(255, 0, 0);
    expect(read(data, 0)).toEqual([Math.round(red), Math.round(red), Math.round(red), 200]);
    expect(read(data, 1)).toEqual([182, 182, 182, 128]);
  });

  it("applies sepia, invert, cool and warm presets", () => {
    const sepia = pixels([[120, 120, 120, 255]]);
    applyGray(sepia, 1, 1, { ...DEFAULT_GRAY_SETTINGS, preset: "sepia" });
    const [r, g, b] = read(sepia, 0);
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    expect(b).toBeLessThan(120);

    const inverted = pixels([[0, 0, 0, 255], [255, 255, 255, 255]]);
    applyGray(inverted, 2, 1, { ...DEFAULT_GRAY_SETTINGS, preset: "invert" });
    expect(read(inverted, 0)).toEqual([255, 255, 255, 255]);
    expect(read(inverted, 1)).toEqual([0, 0, 0, 255]);

    const cool = pixels([[128, 128, 128, 255]]);
    applyGray(cool, 1, 1, { ...DEFAULT_GRAY_SETTINGS, preset: "cool" });
    expect(read(cool, 0)[2]).toBeGreaterThan(read(cool, 0)[0]);

    const warm = pixels([[128, 128, 128, 255]]);
    applyGray(warm, 1, 1, { ...DEFAULT_GRAY_SETTINGS, preset: "warm" });
    expect(read(warm, 0)[0]).toBeGreaterThan(read(warm, 0)[2]);
  });

  it("threshold produces pure black or white and ignores brightness/contrast", () => {
    const data = pixels([[200, 200, 200, 255], [40, 40, 40, 255]]);
    applyGray(data, 2, 1, { ...DEFAULT_GRAY_SETTINGS, preset: "threshold", threshold: 100, brightness: 80, contrast: 70 });
    expect(read(data, 0)).toEqual([255, 255, 255, 255]);
    expect(read(data, 1)).toEqual([0, 0, 0, 255]);
  });

  it("brightness and contrast move mid-grey pixels", () => {
    const brighter = pixels([[100, 100, 100, 255]]);
    applyGray(brighter, 1, 1, { ...DEFAULT_GRAY_SETTINGS, brightness: 20 });
    expect(read(brighter, 0)[0]).toBeGreaterThan(100);
    const darker = pixels([[100, 100, 100, 255]]);
    applyGray(darker, 1, 1, { ...DEFAULT_GRAY_SETTINGS, brightness: -20 });
    expect(read(darker, 0)[0]).toBeLessThan(100);
    const flat = pixels([[30, 30, 30, 255], [220, 220, 220, 255]]);
    applyGray(flat, 1, 2, { ...DEFAULT_GRAY_SETTINGS, contrast: 60 });
    expect(read(flat, 0)[0]).toBeLessThan(30);
    expect(read(flat, 1)[0]).toBeGreaterThan(220);
  });

  it("vignette darkens corners more than the centre", () => {
    const data = pixels(Array.from({ length: 25 }, () => [200, 200, 200, 255] as [number, number, number, number]));
    applyGray(data, 5, 5, { ...DEFAULT_GRAY_SETTINGS, vignette: 80 });
    const centre = read(data, 12)[0];
    const corner = read(data, 0)[0];
    expect(centre).toBe(200);
    expect(corner).toBeLessThan(centre);
  });

  it("is a no-op for empty or zero-sized data", () => {
    const empty = new Uint8ClampedArray(0);
    expect(() => applyGray(empty, 0, 0, DEFAULT_GRAY_SETTINGS)).not.toThrow();
  });
});

describe("opaqueBounds, cleanBackground and cropPixels", () => {
  it("finds the bounding box of non-transparent pixels", () => {
    const data = new Uint8ClampedArray(5 * 4 * 4);
    const set = (x: number, y: number, alpha: number) => { data[(y * 5 + x) * 4 + 3] = alpha; };
    set(1, 1, 255); set(3, 2, 200); set(0, 3, 4);
    expect(opaqueBounds(data, 5, 4)).toEqual({ left: 1, top: 1, right: 3, bottom: 2 });
    expect(opaqueBounds(new Uint8ClampedArray(4 * 4), 1, 1)).toBeNull();
  });

  it("turns near-white, low-chroma background pixels transparent or white", () => {
    const transparent = pixels([[255, 255, 255, 255], [250, 252, 248, 255], [30, 30, 30, 255], [255, 200, 200, 255]]);
    const changed = cleanBackground(transparent, { tolerance: 12, mode: "transparent" });
    expect(changed).toBe(2);
    expect(read(transparent, 0)[3]).toBe(0);
    expect(read(transparent, 1)[3]).toBe(0);
    expect(read(transparent, 2)[3]).toBe(255);
    // Pinkish pixels have too much chroma to count as white background.
    expect(read(transparent, 3)[3]).toBe(255);

    const white = pixels([[240, 240, 240, 255], [20, 40, 200, 255], [0, 0, 0, 0]]);
    expect(cleanBackground(white, { tolerance: 20, mode: "white" })).toBe(1);
    expect(read(white, 0)).toEqual([255, 255, 255, 255]);
    expect(read(white, 1)).toEqual([20, 40, 200, 255]);
    expect(read(white, 2)).toEqual([0, 0, 0, 0]);
  });

  it("crops RGBA rows and clamps to the source bounds", () => {
    const data = new Uint8ClampedArray(3 * 2 * 4);
    for (let index = 0; index < 6; index += 1) data.fill(index, index * 4, index * 4 + 3);
    const cropped = cropPixels(data, 3, 2, { x: 1, y: 0, width: 10, height: 10 });
    expect(cropped.length).toBe(2 * 2 * 4);
    expect(cropped[0]).toBe(1);
    expect(cropped[4]).toBe(2);
    // Row 1 of the crop starts at x=1, y=1 → source pixel index 4.
    expect(cropped[8]).toBe(4);
    expect(cropped[12]).toBe(5);
    const clamped = cropPixels(data, 3, 2, { x: 2, y: 1, width: 5, height: 5 });
    expect(clamped.length).toBe(1 * 1 * 4);
    expect(clamped[0]).toBe(5);
  });
});
