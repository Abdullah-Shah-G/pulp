import { describe, expect, it } from "vitest";
import {
  DEFAULT_EDITOR_SETTINGS,
  applyAdjustments,
  isDefaultEditorSettings,
  type EditorSettings,
} from "../src/lib/editorOps";

function pixel(r: number, g: number, b: number, a = 255): Uint8ClampedArray {
  return new Uint8ClampedArray([r, g, b, a]);
}

function settings(patch: Partial<EditorSettings>): EditorSettings {
  return { ...DEFAULT_EDITOR_SETTINGS, ...patch };
}

describe("defaults", () => {
  it("recognises default settings", () => {
    expect(isDefaultEditorSettings(DEFAULT_EDITOR_SETTINGS)).toBe(true);
    expect(isDefaultEditorSettings(settings({ brightness: 1 }))).toBe(false);
    expect(isDefaultEditorSettings(settings({ style: "sepia" }))).toBe(false);
  });

  it("leaves pixels untouched with default settings and preserves alpha", () => {
    const data = new Uint8ClampedArray([10, 120, 230, 77]);
    applyAdjustments(data, DEFAULT_EDITOR_SETTINGS);
    expect([...data]).toEqual([10, 120, 230, 77]);
  });
});

describe("adjustments", () => {
  it("brightens and darkens", () => {
    const bright = pixel(100, 100, 100);
    applyAdjustments(bright, settings({ brightness: 20 }));
    expect(bright[0]).toBeGreaterThan(100);
    expect(bright[1]).toBe(bright[0]);
    expect(bright[2]).toBe(bright[0]);

    const dark = pixel(100, 100, 100);
    applyAdjustments(dark, settings({ brightness: -20 }));
    expect(dark[0]).toBeLessThan(100);
  });

  it("clamps at 0 and 255", () => {
    const white = pixel(250, 250, 250);
    applyAdjustments(white, settings({ brightness: 100 }));
    expect([...white]).toEqual([255, 255, 255, 255]);
    const black = pixel(5, 5, 5);
    applyAdjustments(black, settings({ brightness: -100 }));
    expect([...black]).toEqual([0, 0, 0, 255]);
  });

  it("increases contrast around mid-grey", () => {
    const dark = pixel(80, 80, 80);
    const light = pixel(180, 180, 180);
    applyAdjustments(dark, settings({ contrast: 40 }));
    applyAdjustments(light, settings({ contrast: 40 }));
    expect(dark[0]).toBeLessThan(80);
    expect(light[0]).toBeGreaterThan(180);

    const mid = pixel(128, 128, 128);
    applyAdjustments(mid, settings({ contrast: 50 }));
    expect(mid[0]).toBeCloseTo(128, 0);
  });

  it("desaturates to luminance", () => {
    const data = pixel(255, 0, 0);
    applyAdjustments(data, settings({ saturation: -100 }));
    expect(data[0]).toBe(data[1]);
    expect(data[1]).toBe(data[2]);
    expect(data[0]).toBeCloseTo(0.2126 * 255, 0);
  });

  it("boosts saturation", () => {
    const data = pixel(200, 100, 100);
    applyAdjustments(data, settings({ saturation: 50 }));
    expect(data[0]! - data[1]!).toBeGreaterThan(100);
  });

  it("warms and cools", () => {
    const warm = pixel(128, 128, 128);
    applyAdjustments(warm, settings({ warmth: 50 }));
    expect(warm[0]).toBeGreaterThan(128);
    expect(warm[2]).toBeLessThan(128);

    const cool = pixel(128, 128, 128);
    applyAdjustments(cool, settings({ warmth: -50 }));
    expect(cool[0]).toBeLessThan(128);
    expect(cool[2]).toBeGreaterThan(128);
  });

  it("applies grayscale, sepia and invert styles", () => {
    const gray = pixel(200, 100, 50);
    applyAdjustments(gray, settings({ style: "grayscale" }));
    expect(gray[0]).toBe(gray[1]);
    expect(gray[1]).toBe(gray[2]);

    const sepia = pixel(100, 120, 140);
    applyAdjustments(sepia, settings({ style: "sepia" }));
    expect(sepia[0]).toBeGreaterThan(sepia[1]!);
    expect(sepia[1]).toBeGreaterThan(sepia[2]!);

    const invert = pixel(10, 20, 30, 90);
    applyAdjustments(invert, settings({ style: "invert" }));
    expect([...invert]).toEqual([245, 235, 225, 90]);
  });

  it("processes every pixel in place", () => {
    const data = new Uint8ClampedArray([10, 20, 30, 40, 50, 60, 70, 80]);
    applyAdjustments(data, settings({ style: "invert" }));
    expect([...data]).toEqual([245, 235, 225, 40, 205, 195, 185, 80]);
  });
});
