import { describe, expect, it } from "vitest";
import {
  DEFAULT_FRAME_OPTIONS,
  FRAME_SIZE_PRESETS,
  circlePath,
  clampNumber,
  coverSquare,
  frameCanvasSize,
  frameGeometry,
  framedName,
  hexToRgb,
  luminance,
  normaliseHex,
  resolveBackground,
  ringThickness,
  roundedRectPath,
  squirclePolygon,
  traceRing,
  traceShape,
} from "../src/lib/imageFrame";

describe("colour and number helpers", () => {
  it("clamps numbers and falls back on NaN", () => {
    expect(clampNumber(50, 0, 10)).toBe(10);
    expect(clampNumber(-3, 0, 10)).toBe(0);
    expect(clampNumber(Number.NaN, 4, 10)).toBe(4);
  });

  it("normalises 3- and 6-digit hex colours and rejects nonsense", () => {
    expect(normaliseHex("#ABC")).toBe("#aabbcc");
    expect(normaliseHex("  #FF5A36 ")).toBe("#ff5a36");
    expect(normaliseHex("#12345")).toBeNull();
    expect(normaliseHex("orange")).toBeNull();
    expect(hexToRgb("#ff5a36")).toEqual({ r: 255, g: 90, b: 54 });
    expect(hexToRgb("bad")).toEqual({ r: 0, g: 0, b: 0 });
  });

  it("computes luminance to flag dark vs light backgrounds", () => {
    expect(luminance("#000000")).toBe(0);
    expect(luminance("#ffffff")).toBeCloseTo(1, 5);
    expect(luminance("#ff5a36")).toBeLessThan(0.5);
    expect(luminance("#f4f1e6")).toBeGreaterThan(0.5);
  });

  it("resolves the background fill or transparency", () => {
    expect(resolveBackground({ background: "transparent", backgroundCustom: "#123456" })).toBeNull();
    expect(resolveBackground({ background: "white", backgroundCustom: "#123456" })).toBe("#ffffff");
    expect(resolveBackground({ background: "black", backgroundCustom: "#123456" })).toBe("#000000");
    expect(resolveBackground({ background: "custom", backgroundCustom: "#abc" })).toBe("#aabbcc");
    expect(resolveBackground({ background: "custom", backgroundCustom: "nope" })).toBe("#f4f1e6");
  });
});

describe("frame geometry", () => {
  it("clamps the output size to 16..4096 and rounds", () => {
    expect(frameCanvasSize({ size: 512 })).toBe(512);
    expect(frameCanvasSize({ size: 5 })).toBe(16);
    expect(frameCanvasSize({ size: 99999 })).toBe(4096);
    expect(frameCanvasSize({ size: 200.6 })).toBe(201);
    expect(FRAME_SIZE_PRESETS.every((size) => frameCanvasSize({ size }) === size)).toBe(true);
    expect(coverSquare(256)).toBe(256);
  });

  it("subtracts border and padding from the inner image square", () => {
    expect(frameGeometry({ size: 512, borderWidth: 0, padding: 0 })).toEqual({ canvas: 512, inner: 512, offset: 0, border: 0, padding: 0 });
    expect(frameGeometry({ size: 512, borderWidth: 20, padding: 0 })).toEqual({ canvas: 512, inner: 472, offset: 20, border: 20, padding: 0 });
    expect(frameGeometry({ size: 512, borderWidth: 20, padding: 16 })).toEqual({ canvas: 512, inner: 440, offset: 36, border: 20, padding: 16 });
    // Oversized border/padding never shrink the inner image below 8 px.
    const tiny = frameGeometry({ size: 64, borderWidth: 400, padding: 400 });
    expect(tiny.inner).toBe(8);
    expect(tiny.offset).toBe(28);
    // Odd remainders round the offset.
    const odd = frameGeometry({ size: 100, borderWidth: 10, padding: 5 });
    expect(odd.inner).toBe(70);
    expect(odd.offset).toBe(15);
  });

  it("reports the border ring thickness (same as the border width)", () => {
    expect(ringThickness(frameGeometry({ size: 256, borderWidth: 12, padding: 8 }))).toBe(12);
    expect(ringThickness(frameGeometry({ size: 256, borderWidth: 0, padding: 8 }))).toBe(0);
  });

  it("builds output names from the shape and size", () => {
    expect(framedName("photo", { shape: "circle", size: 512 }, "png")).toBe("photo-circle-512.png");
    expect(framedName("photo", { shape: "rounded", size: 128 }, "jpg")).toBe("photo-rounded-128.jpg");
    expect(framedName("photo", { shape: "squircle", size: 64 }, "webp")).toBe("photo-squircle-64.webp");
  });
});

describe("shape paths", () => {
  function mockContext() {
    const calls: string[] = [];
    const numbers: number[][] = [];
    const log: Array<{ call: string; args: number[] }> = [];
    // Path methods return void; don't let the arrow's return value (the pushed length) leak.
    const record = (call: string) => (...args: number[]) => { calls.push(call); numbers.push(args); log.push({ call, args }); };
    const context = {
      beginPath: record("begin"),
      closePath: record("close"),
      moveTo: record("moveTo"),
      lineTo: record("lineTo"),
      quadraticCurveTo: record("quad"),
      arc: record("arc"),
      rect: record("rect"),
    };
    return { context, calls, numbers, log };
  }

  it("traces a circle centred in the box", () => {
    const { context, calls, log } = mockContext();
    circlePath(context as unknown as CanvasRenderingContext2D, 10, 20, 100);
    expect(calls).toEqual(["begin", "arc"]);
    expect(log.find((entry) => entry.call === "arc")?.args).toEqual([60, 70, 50, 0, Math.PI * 2]);
  });

  it("traceShape starts a fresh path and traceRing builds an outer + inner ring", () => {
    const outer = mockContext();
    traceShape(outer.context as unknown as CanvasRenderingContext2D, "circle", 0, 0, 100, 0);
    expect(outer.calls[0]).toBe("begin");
    expect(outer.calls.filter((call) => call === "arc")).toHaveLength(1);
    expect(outer.calls).toContain("close");

    const ring = mockContext();
    traceRing(ring.context as unknown as CanvasRenderingContext2D, "circle", 100, 10, 0);
    expect(ring.calls.filter((call) => call === "arc")).toHaveLength(2);
    // Each circle emits moveTo (to the right edge) then arc: outer r=50, inner r=40, both centred at (50, 50).
    const arcs = ring.log.filter((entry) => entry.call === "arc").map((entry) => entry.args);
    // Outer circle: arc at centre (50, 50) radius 50; inner circle after a 10 px inset: radius 40 at the same centre.
    expect(arcs).toEqual([[50, 50, 50, 0, Math.PI * 2], [50, 50, 40, 0, Math.PI * 2]]);

    const ringRect = mockContext();
    traceRing(ringRect.context as unknown as CanvasRenderingContext2D, "rect", 100, 8, 0);
    expect(ringRect.calls.filter((call) => call === "rect")).toHaveLength(2);
    const rects = ringRect.log.filter((entry) => entry.call === "rect").map((entry) => entry.args);
    expect(rects).toEqual([[0, 0, 100, 100], [8, 8, 84, 84]]);
  });

  it("traces a rounded rectangle with straight edges between quadratic corners, clamping the radius", () => {
    const { context, calls, log } = mockContext();
    roundedRectPath(context as unknown as CanvasRenderingContext2D, 0, 0, 100, 500);
    expect(calls).toEqual(["begin", "moveTo", "lineTo", "quad", "lineTo", "quad", "lineTo", "quad", "lineTo", "quad", "close"]);
    expect(log.find((entry) => entry.call === "moveTo")?.args).toEqual([50, 0]);
    expect(log.filter((entry) => entry.call === "lineTo").map((entry) => entry.args)).toEqual([
      [50, 0],
      [100, 50],
      [50, 100],
      [0, 50],
    ]);
    expect(log.filter((entry) => entry.call === "quad")[0]?.args).toEqual([100, 0, 100, 50]);
  });

  it("produces a closed superellipse polygon inside the box", () => {
    const points = squirclePolygon(0, 0, 100, 32);
    expect(points).toHaveLength(32);
    for (const point of points) {
      expect(point.x).toBeGreaterThanOrEqual(-1e-6);
      expect(point.x).toBeLessThanOrEqual(100 + 1e-6);
      expect(point.y).toBeGreaterThanOrEqual(-1e-6);
      expect(point.y).toBeLessThanOrEqual(100 + 1e-6);
      // Superellipse: |dx|^4 + |dy|^4 = (50)^4.
      const dx = Math.abs(point.x - 50);
      const dy = Math.abs(point.y - 50);
      expect(dx ** 4 + dy ** 4).toBeCloseTo(50 ** 4, 3);
    }
    // It is not a circle: the diagonal point sits further out than a circle of radius 50 would.
    const diagonal = points.find((point) => Math.abs(point.x - point.y) < 1e-6 && point.x > 50)!;
    expect(diagonal.x - 50).toBeGreaterThan(50 / Math.SQRT2);
  });

  it("dispatches the right path for each shape", () => {
    const cases: Array<["circle" | "rounded" | "squircle" | "rect", string]> = [
      ["circle", "arc"],
      ["rounded", "quad"],
      ["squircle", "lineTo"],
      ["rect", "rect"],
    ];
    for (const [shape, expected] of cases) {
      const { context, calls } = mockContext();
      traceShape(context as unknown as CanvasRenderingContext2D, shape, 0, 0, 100, 12);
      expect(calls).toContain(expected);
    }
  });
});

describe("default options", () => {
  it("defaults to a transparent circle at 512 px", () => {
    expect(DEFAULT_FRAME_OPTIONS.shape).toBe("circle");
    expect(DEFAULT_FRAME_OPTIONS.size).toBe(512);
    expect(resolveBackground(DEFAULT_FRAME_OPTIONS)).toBeNull();
  });
});
