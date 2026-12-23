import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  contrastReport,
  formatHsl,
  formatRgb,
  hexToRgb,
  hslToRgb,
  normaliseHex,
  parseColor,
  readableTextColor,
  relativeLuminance,
  rgbToHex,
  rgbToHsl,
} from "../src/lib/color";

describe("hex and rgb", () => {
  it("parses long and short hex", () => {
    expect(hexToRgb("#ff5a36")).toEqual({ r: 255, g: 90, b: 54 });
    expect(hexToRgb("ff5a36")).toEqual({ r: 255, g: 90, b: 54 });
    expect(hexToRgb("#f53")).toEqual({ r: 255, g: 85, b: 51 });
    expect(hexToRgb("#gg0000")).toBeNull();
    expect(normaliseHex("#F53")).toBe("#ff5533");
  });

  it("formats rgb and hex with clamping", () => {
    expect(rgbToHex({ r: 300, g: -4, b: 16 })).toBe("#ff0010");
    expect(formatRgb({ r: 12.4, g: 90.6, b: 54 })).toBe("rgb(12, 91, 54)");
  });

  it("round-trips hex → hsl → rgb", () => {
    for (const hex of ["#ff5a36", "#0c100f", "#6ee7c8", "#ffffff", "#000000", "#808080"]) {
      const rgb = hexToRgb(hex)!;
      expect(rgbToHex(hslToRgb(rgbToHsl(rgb)))).toBe(hex);
    }
  });
});

describe("HSL", () => {
  it("matches known hue values", () => {
    expect(rgbToHsl({ r: 255, g: 0, b: 0 })).toEqual({ h: 0, s: 100, l: 50 });
    expect(rgbToHsl({ r: 0, g: 255, b: 0 })).toEqual({ h: 120, s: 100, l: 50 });
    expect(rgbToHsl({ r: 0, g: 0, b: 255 })).toEqual({ h: 240, s: 100, l: 50 });
    expect(rgbToHsl({ r: 128, g: 128, b: 128 })).toEqual({ h: 0, s: 0, l: 50.19607843137255 });
  });

  it("converts HSL back to RGB", () => {
    expect(hslToRgb({ h: 0, s: 100, l: 50 })).toEqual({ r: 255, g: 0, b: 0 });
    expect(hslToRgb({ h: 120, s: 100, l: 50 })).toEqual({ r: 0, g: 255, b: 0 });
    expect(hslToRgb({ h: 0, s: 0, l: 100 })).toEqual({ r: 255, g: 255, b: 255 });
    expect(hslToRgb({ h: 360, s: 100, l: 50 })).toEqual({ r: 255, g: 0, b: 0 });
    expect(hslToRgb({ h: 480, s: 100, l: 50 })).toEqual({ r: 0, g: 255, b: 0 });
  });

  it("formats HSL rounded", () => {
    expect(formatHsl({ h: 359.6, s: 80.2, l: 49.5 })).toBe("hsl(0, 80%, 50%)");
  });
});

describe("parseColor", () => {
  it("parses hex, rgb() and hsl()", () => {
    expect(parseColor("#0c100f")).toEqual({ r: 12, g: 16, b: 15 });
    expect(parseColor("rgb(255, 90, 54)")).toEqual({ r: 255, g: 90, b: 54 });
    expect(parseColor("rgba(255 90 54 / 50%)")).toEqual({ r: 255, g: 90, b: 54 });
    expect(parseColor("rgb(100%, 0%, 0%)")).toEqual({ r: 255, g: 0, b: 0 });
    expect(parseColor("hsl(120, 100%, 50%)")).toEqual({ r: 0, g: 255, b: 0 });
    expect(parseColor("hsl(240deg 100% 50%)")).toEqual({ r: 0, g: 0, b: 255 });
  });

  it("rejects malformed colour text", () => {
    expect(parseColor("")).toBeNull();
    expect(parseColor("not-a-colour")).toBeNull();
    expect(parseColor("rgb(1, 2)")).toBeNull();
    expect(parseColor("hsl(120, 50, 50)")).toBeNull();
  });
});

describe("WCAG contrast", () => {
  it("computes relative luminance endpoints", () => {
    expect(relativeLuminance({ r: 0, g: 0, b: 0 })).toBe(0);
    expect(relativeLuminance({ r: 255, g: 255, b: 255 })).toBeCloseTo(1, 10);
  });

  it("gives 21:1 for black on white and 1:1 for the same colour", () => {
    const white = { r: 255, g: 255, b: 255 };
    const black = { r: 0, g: 0, b: 0 };
    expect(contrastRatio(black, white)).toBeCloseTo(21, 10);
    expect(contrastRatio(white, white)).toBeCloseTo(1, 10);
    expect(contrastRatio(black, white)).toBeCloseTo(contrastRatio(white, black), 10);
  });

  it("reports AA and AAA pass/fail", () => {
    const white = { r: 255, g: 255, b: 255 };
    const black = { r: 0, g: 0, b: 0 };
    const grey = { r: 0x76, g: 0x76, b: 0x76 };
    expect(contrastReport(black, white)).toMatchObject({
      normalAA: true,
      normalAAA: true,
      largeAA: true,
      largeAAA: true,
    });
    const greyReport = contrastReport(grey, white);
    expect(greyReport.ratio).toBeGreaterThan(4.5);
    expect(greyReport.ratio).toBeLessThan(5);
    const midGrey = { r: 0x8a, g: 0x8a, b: 0x8a };
    expect(contrastReport(midGrey, white).normalAA).toBe(false);
    expect(contrastReport(midGrey, white).largeAA).toBe(true);
    expect(contrastReport({ r: 0x99, g: 0x99, b: 0x99 }, white).largeAA).toBe(false);
  });

  it("picks readable text colours", () => {
    expect(readableTextColor({ r: 255, g: 255, b: 255 })).toBe("#000000");
    expect(readableTextColor({ r: 12, g: 16, b: 15 })).toBe("#ffffff");
  });
});
