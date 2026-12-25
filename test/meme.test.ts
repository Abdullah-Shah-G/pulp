import { describe, expect, it } from "vitest";
import {
  DEFAULT_BOTTOM_ANCHOR,
  DEFAULT_TOP_ANCHOR,
  MEME_TEMPLATES,
  TEMPLATE_SIZE,
  clampAnchor,
  displayMemeText,
  getMemeTemplate,
  hitTestTextBox,
  memeExportSize,
  memeTypeLayout,
} from "../src/lib/meme";

describe("meme maker helpers", () => {
  it("ships six locally drawn templates with no stock images", () => {
    expect(MEME_TEMPLATES).toHaveLength(6);
    expect(new Set(MEME_TEMPLATES.map((template) => template.id)).size).toBe(6);
    expect(getMemeTemplate("mint").label).toBe("Mint signal");
    expect(getMemeTemplate("missing").id).toBe("charcoal");
    expect(TEMPLATE_SIZE).toBe(1080);
  });

  it("sizes impact text from the shorter side with sensible clamps", () => {
    const square = memeTypeLayout(1080, 1080, 1, 8);
    expect(square.fontSize).toBe(124);
    expect(square.maxWidth).toBe(972);
    expect(square.lineHeight).toBe(129);
    expect(square.outlineWidth).toBe(18);

    const wide = memeTypeLayout(1600, 900, 1.5, 0);
    expect(wide.fontSize).toBe(155);
    expect(wide.outlineWidth).toBe(0);
    expect(memeTypeLayout(100, 100, 0.01).fontSize).toBe(16);
    expect(memeTypeLayout(4000, 4000, 99).fontSize).toBe(240);
    expect(memeTypeLayout(1080, 1080, 1, 999).outlineWidth).toBe(88);
  });

  it("caps exports at 4096 px on the longest side", () => {
    expect(memeExportSize(1080, 1080)).toEqual({ width: 1080, height: 1080 });
    expect(memeExportSize(8192, 4096)).toEqual({ width: 4096, height: 2048 });
    expect(memeExportSize(1024.4, 768.6)).toEqual({ width: 1024, height: 769 });
    expect(memeExportSize(0, 0)).toEqual({ width: 1, height: 1 });
  });

  it("clamps drag anchors to the card and falls back for bad numbers", () => {
    expect(clampAnchor({ x: -3, y: 9 })).toEqual({ x: 0.08, y: 0.94 });
    expect(clampAnchor({ x: Number.NaN, y: 0.5 })).toEqual({ x: 0.5, y: 0.5 });
    expect(clampAnchor(DEFAULT_TOP_ANCHOR)).toEqual(DEFAULT_TOP_ANCHOR);
    expect(clampAnchor(DEFAULT_BOTTOM_ANCHOR)).toEqual(DEFAULT_BOTTOM_ANCHOR);
  });

  it("normalises display text and applies uppercase", () => {
    expect(displayMemeText("  hello\r\nworld  ", true)).toBe("HELLO\nWORLD");
    expect(displayMemeText("Hello there", false)).toBe("Hello there");
    expect(displayMemeText("   ", true)).toBe("");
  });

  it("hit-tests the top text box before nothing else", () => {
    const boxes = [
      { box: "top" as const, left: 100, top: 50, right: 900, bottom: 200 },
      { box: "bottom" as const, left: 100, top: 700, right: 900, bottom: 900 },
    ];
    expect(hitTestTextBox(boxes, 500, 100)).toBe("top");
    expect(hitTestTextBox(boxes, 500, 800)).toBe("bottom");
    expect(hitTestTextBox(boxes, 500, 400)).toBeNull();
    expect(hitTestTextBox(boxes, 50, 100)).toBeNull();
  });
});
