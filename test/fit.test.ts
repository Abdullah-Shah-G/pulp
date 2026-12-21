import { describe, expect, it } from "vitest";
import { fitDimensions } from "../src/lib/fit";

describe("fitDimensions", () => {
  it("keeps dimensions when maxEdge is null", () => {
    expect(fitDimensions(4000, 3000, null)).toEqual({ width: 4000, height: 3000 });
  });

  it("scales the longest edge down and keeps the aspect ratio", () => {
    expect(fitDimensions(4000, 3000, 1920)).toEqual({ width: 1920, height: 1440 });
    expect(fitDimensions(1200, 3600, 1800)).toEqual({ width: 600, height: 1800 });
  });

  it("never upscales small images", () => {
    expect(fitDimensions(800, 600, 4000)).toEqual({ width: 800, height: 600 });
  });

  it("leaves images already at the limit untouched", () => {
    expect(fitDimensions(1920, 1080, 1920)).toEqual({ width: 1920, height: 1080 });
  });

  it("rounds to whole pixels and never drops below 1", () => {
    expect(fitDimensions(1001, 3, 10)).toEqual({ width: 10, height: 1 });
  });

  it("treats a nonsensical maxEdge as no limit", () => {
    expect(fitDimensions(500, 400, 0)).toEqual({ width: 500, height: 400 });
    expect(fitDimensions(500, 400, Number.NaN)).toEqual({ width: 500, height: 400 });
  });

  it("rejects non-positive dimensions", () => {
    expect(() => fitDimensions(0, 100, 800)).toThrow(RangeError);
    expect(() => fitDimensions(100, -5, 800)).toThrow(RangeError);
    expect(() => fitDimensions(100, Number.NaN, 800)).toThrow(RangeError);
  });
});
