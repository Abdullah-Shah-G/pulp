import { describe, expect, it } from "vitest";
import { parseSvgInfo } from "../src/lib/svgInfo";

describe("parseSvgInfo", () => {
  it("reads explicit width and height", () => {
    const info = parseSvgInfo('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"></svg>');
    expect(info).toMatchObject({
      aspect: 2,
      intrinsicWidth: 200,
      intrinsicHeight: 100,
      hasFixedSize: true,
    });
  });

  it("reads pixel units and single quotes", () => {
    const info = parseSvgInfo("<svg width='64px' height='32px' viewBox='0 0 640 320'>");
    expect(info?.aspect).toBe(2);
    expect(info?.intrinsicWidth).toBe(64);
    expect(info?.hasViewBox).toBe(true);
  });

  it("falls back to the viewBox", () => {
    const info = parseSvgInfo('<svg viewBox="0 0 240 120"></svg>');
    expect(info).toMatchObject({
      aspect: 2,
      intrinsicWidth: 240,
      intrinsicHeight: 120,
      hasViewBox: true,
      hasFixedSize: false,
    });
  });

  it("combines a single dimension with the viewBox", () => {
    const info = parseSvgInfo('<svg width="100" viewBox="0 0 400 200"></svg>');
    expect(info?.intrinsicWidth).toBe(100);
    expect(info?.intrinsicHeight).toBe(50);
    expect(info?.hasFixedSize).toBe(true);
  });

  it("derives a square from one dimension and defaults to 512×512", () => {
    expect(parseSvgInfo('<svg height="64"></svg>')).toMatchObject({ intrinsicWidth: 64, intrinsicHeight: 64 });
    expect(parseSvgInfo("<svg></svg>")).toMatchObject({
      aspect: 1,
      intrinsicWidth: 512,
      intrinsicHeight: 512,
      hasViewBox: false,
      hasFixedSize: false,
    });
  });

  it("ignores percentages and returns null without an svg tag", () => {
    expect(parseSvgInfo('<svg width="100%" viewBox="0 0 10 20"></svg>')?.aspect).toBe(0.5);
    expect(parseSvgInfo("<div></div>")).toBeNull();
    expect(parseSvgInfo("")).toBeNull();
  });
});
