import { describe, expect, it } from "vitest";
import {
  SOCIAL_PRESETS,
  checkPreset,
  computePlacement,
  getPreset,
  layoutTextBlock,
  outputName,
  wrapText,
} from "../src/lib/social";

describe("social card layout", () => {
  it("ships the expected exact-size presets", () => {
    const sizes = Object.fromEntries(SOCIAL_PRESETS.map((preset) => [preset.id, [preset.width, preset.height]]));
    expect(sizes).toEqual({
      og: [1200, 630],
      "instagram-post": [1080, 1080],
      "instagram-story": [1080, 1920],
      "x-post": [1600, 900],
      "youtube-thumb": [1280, 720],
      "linkedin-post": [1200, 627],
    });
    expect(getPreset("nope").id).toBe("og");
    expect(checkPreset(getPreset("og"))).toEqual({ ok: true, note: "1200 × 630 px" });
  });

  it("flags odd preset dimensions", () => {
    expect(checkPreset({ id: "x", label: "x", width: 101, height: 100, note: "" })).toEqual({
      ok: false,
      note: "Dimensions are odd — video platforms may re-encode them.",
    });
  });

  it("covers: landscape photo into OG crops left/right around the focal point", () => {
    const center = computePlacement({ presetWidth: 1200, presetHeight: 630, imageWidth: 1600, imageHeight: 800, fit: "cover" });
    expect(center.width).toBeCloseTo(1260);
    expect(center.height).toBeCloseTo(630);
    expect(center.x).toBeCloseTo(-30);
    expect(center.y).toBeCloseTo(0);

    const left = computePlacement({ presetWidth: 1200, presetHeight: 630, imageWidth: 1600, imageHeight: 800, fit: "cover", focusX: 0 });
    expect(left.x).toBeCloseTo(0);
    const right = computePlacement({ presetWidth: 1200, presetHeight: 630, imageWidth: 1600, imageHeight: 800, fit: "cover", focusX: 1 });
    expect(right.x).toBeCloseTo(-60);
  });

  it("covers: portrait photo into a square crops top/bottom around the focal point", () => {
    const top = computePlacement({ presetWidth: 1080, presetHeight: 1080, imageWidth: 900, imageHeight: 1600, fit: "cover", focusY: 0 });
    expect(top.width).toBeCloseTo(1080);
    expect(top.height).toBeCloseTo(1920);
    expect(top.y).toBeCloseTo(0);
    const bottom = computePlacement({ presetWidth: 1080, presetHeight: 1080, imageWidth: 900, imageHeight: 1600, fit: "cover", focusY: 1 });
    expect(bottom.y).toBeCloseTo(-840);
  });

  it("contain letterboxes and centres the whole image", () => {
    const contained = computePlacement({ presetWidth: 1200, presetHeight: 630, imageWidth: 1080, imageHeight: 1920, fit: "contain" });
    expect(contained.height).toBeCloseTo(630);
    expect(contained.width).toBeCloseTo(354.375);
    expect(contained.x).toBeCloseTo((1200 - contained.width) / 2);
    expect(contained.y).toBeCloseTo(0);
  });

  it("clamps out-of-range focal points and zero sizes", () => {
    const strange = computePlacement({ presetWidth: 100, presetHeight: 100, imageWidth: 200, imageHeight: 100, fit: "cover", focusX: 99, focusY: -5 });
    expect(strange.x).toBeCloseTo(-100);
    expect(strange.y).toBeCloseTo(0);
    const zero = computePlacement({ presetWidth: 0, presetHeight: 0, imageWidth: 0, imageHeight: 0, fit: "contain" });
    expect(zero.width).toBeCloseTo(1);
    expect(zero.height).toBeCloseTo(1);
  });

  it("scales the text block by preset and position", () => {
    const story = layoutTextBlock({ presetWidth: 1080, presetHeight: 1920, position: "bottom-left" });
    expect(story.titleSize).toBe(81);
    expect(story.subtitleSize).toBe(34);
    expect(story.align).toBe("left");
    expect(story.anchor).toBe("bottom");
    expect(story.x).toBe(Math.round(1080 * 0.06));

    const square = layoutTextBlock({ presetWidth: 1080, presetHeight: 1080, position: "bottom-center", scale: 1.5 });
    expect(square.align).toBe("center");
    expect(square.x).toBe(540);
    expect(square.titleSize).toBe(122);

    const top = layoutTextBlock({ presetWidth: 1200, presetHeight: 630, position: "top-left", scale: 99 });
    expect(top.anchor).toBe("top");
    expect(top.titleSize).toBe(76);
    const tiny = layoutTextBlock({ presetWidth: 200, presetHeight: 200, position: "center", scale: 0.01 });
    expect(tiny.titleSize).toBe(14);
    expect(tiny.subtitleSize).toBe(14);
  });

  it("wraps text by measured width, keeps newlines and splits long words", () => {
    const measure = (value: string) => value.length * 10;
    expect(wrapText("Make every byte count", 140, measure)).toEqual(["Make every", "byte count"]);
    expect(wrapText("First line\nSecond line", 200, measure)).toEqual(["First line", "Second line"]);
    expect(wrapText("Supercalifragilistic", 80, measure)).toEqual(["Supercal", "ifragili", "stic"]);
    expect(wrapText("   \n  ", 200, measure)).toEqual([]);
    expect(wrapText("", 200, measure)).toEqual([]);
  });

  it("builds safe output file names", () => {
    expect(outputName("My Photo!", "og", "png")).toBe("My-Photo-og.png");
    expect(outputName("  ", "instagram-post", ".jpg")).toBe("social-card-instagram-post.jpg");
  });
});
