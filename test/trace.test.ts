import { describe, expect, it } from "vitest";
import { traceGridSize, traceImageToSvg } from "../src/lib/trace";

function pixels(width: number, height: number, paint: (index: number) => [number, number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    const [r, g, b, a] = paint(index);
    data[index * 4] = r;
    data[index * 4 + 1] = g;
    data[index * 4 + 2] = b;
    data[index * 4 + 3] = a;
  }
  return data;
}

describe("image tracer", () => {
  it("traces a two-colour image into an SVG with both fills", () => {
    const data = pixels(4, 2, (index) => (index % 4 < 2 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    const result = traceImageToSvg(data, 4, 2, { colors: 2 });
    expect(result.width).toBe(4);
    expect(result.height).toBe(2);
    expect(result.palette.sort()).toEqual(["#0000ff", "#ff0000"]);
    expect(result.svg).toContain('viewBox="0 0 4 2"');
    expect(result.svg).toContain('fill="#ff0000"');
    expect(result.svg).toContain('fill="#0000ff"');
    expect(result.svg).toContain('fill-rule="evenodd"');
    expect(result.svg.endsWith("</svg>")).toBe(true);
    expect(result.paths).toBe(2);
    expect(result.opaquePixels).toBe(8);
  });

  it("collapses a solid image to one four-corner path", () => {
    const data = pixels(2, 2, () => [12, 16, 15, 255]);
    const result = traceImageToSvg(data, 2, 2, { colors: 8 });
    expect(result.palette).toEqual(["#0c100f"]);
    expect(result.svg).toContain('d="M0 0L2 0L2 2L0 2Z"');
    expect(result.paths).toBe(1);
  });

  it("keeps a hole as a second sub-path in the same colour layer", () => {
    // 3x3 orange ring with a mint centre.
    const data = pixels(3, 3, (index) => (index === 4 ? [110, 231, 200, 255] : [255, 90, 54, 255]));
    const result = traceImageToSvg(data, 3, 3, { colors: 2 });
    expect(result.palette).toHaveLength(2);
    const orangePath = result.svg.match(/<path fill="#ff5a36"[^>]*\/>/)?.[0] ?? "";
    expect(orangePath).toContain("fill-rule=\"evenodd\"");
    expect((orangePath.match(/M/g) ?? []).length).toBe(2);
    expect(result.paths).toBe(3);
  });

  it("leaves transparent pixels unpainted", () => {
    const data = pixels(2, 2, (index) => (index === 0 ? [255, 90, 54, 0] : [255, 90, 54, 255]));
    const result = traceImageToSvg(data, 2, 2, { colors: 4 });
    expect(result.opaquePixels).toBe(3);
    expect(result.palette).toEqual(["#ff5a36"]);
    // The top-left pixel is missing, so the outline is an L-shape (6 corners).
    expect(result.svg).toContain('d="M1 0L2 0L2 2L0 2L0 1L1 1Z"');
  });

  it("quantises a gradient down to the requested number of palette colours", () => {
    const data = pixels(16, 1, (index) => [index * 16, 128, 255 - index * 16, 255]);
    const result = traceImageToSvg(data, 16, 1, { colors: 4 });
    expect(result.palette.length).toBeLessThanOrEqual(4);
    expect(result.palette.length).toBeGreaterThanOrEqual(2);
    expect(result.palette.every((color) => /^#[0-9a-f]{6}$/.test(color))).toBe(true);
    for (const color of result.palette) expect(result.svg).toContain(`fill="${color}"`);
  });

  it("rejects empty, transparent and malformed inputs", () => {
    expect(() => traceImageToSvg([], 0, 0)).toThrow(/positive whole numbers/);
    expect(() => traceImageToSvg(new Uint8Array(4), 2, 2)).toThrow(/smaller than/);
    const transparent = pixels(2, 2, () => [0, 0, 0, 0]);
    expect(() => traceImageToSvg(transparent, 2, 2)).toThrow(/fully transparent/);
  });

  it("clamps options safely", () => {
    const data = pixels(1, 1, () => [10, 20, 30, 255]);
    expect(traceImageToSvg(data, 1, 1, { colors: 999 }).palette).toHaveLength(1);
    expect(traceImageToSvg(data, 1, 1, { colors: -5 }).palette).toHaveLength(1);
    expect(traceImageToSvg(data, 1, 1, { alphaThreshold: 0 }).opaquePixels).toBe(1);
  });

  it("fits the trace grid into the chosen longest side without upscaling", () => {
    expect(traceGridSize(400, 200, 100)).toEqual({ width: 100, height: 50, scale: 0.25 });
    expect(traceGridSize(40, 20, 100)).toEqual({ width: 40, height: 20, scale: 1 });
    expect(traceGridSize(1000, 1, 16)).toEqual({ width: 16, height: 1, scale: 0.016 });
  });
});
