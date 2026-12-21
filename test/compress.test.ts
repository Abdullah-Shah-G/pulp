import { describe, expect, it } from "vitest";
import { encodeToTarget, type Encoder } from "../src/lib/compress";

interface Call {
  width: number;
  height: number;
  quality: number;
}

function makeEncoder(sizeFor: (width: number, height: number, quality: number) => number) {
  const calls: Call[] = [];
  const encoder: Encoder<string> = async (width, height, quality) => {
    calls.push({ width, height, quality });
    return { blob: `${width}x${height}@${quality}`, size: sizeFor(width, height, quality) };
  };
  return { encoder, calls };
}

describe("encodeToTarget — lossy", () => {
  it("returns the highest quality that fits once maxQuality already fits", async () => {
    const { encoder, calls } = makeEncoder((_w, _h, quality) => Math.round(1000 * quality));
    const outcome = await encodeToTarget({
      width: 800,
      height: 600,
      targetBytes: 1000,
      encoder,
      maxQuality: 0.9,
    });
    expect(outcome.withinTarget).toBe(true);
    expect(outcome.quality).toBe(0.9);
    expect(outcome.blob).toBe("800x600@0.9");
    expect(outcome.attempts).toBe(1);
    expect(calls).toHaveLength(1);
  });

  it("binary-searches for the best quality between minQuality and maxQuality", async () => {
    const { encoder, calls } = makeEncoder((_w, _h, quality) => Math.round(1000 * quality));
    const outcome = await encodeToTarget({
      width: 800,
      height: 600,
      targetBytes: 700,
      encoder,
      minQuality: 0.25,
      maxQuality: 0.9,
      searchSteps: 6,
    });

    expect(outcome.withinTarget).toBe(true);
    expect(outcome.width).toBe(800);
    expect(outcome.height).toBe(600);
    expect(outcome.quality).toBeGreaterThanOrEqual(0.25);
    expect(outcome.quality).toBeLessThanOrEqual(0.7);
    expect(1000 * outcome.quality).toBeLessThanOrEqual(700);
    // It tried hard enough to land close to the ceiling.
    expect(outcome.quality).toBeGreaterThan(0.66);
    expect(outcome.attempts).toBe(calls.length);
    expect(calls[0]?.quality).toBe(0.9);
    expect(calls[1]?.quality).toBe(0.25);
  });

  it("shrinks the dimensions when even minQuality is too large", async () => {
    const { encoder, calls } = makeEncoder((width, height, quality) =>
      Math.round((width * height * quality) / 100),
    );
    const outcome = await encodeToTarget({
      width: 1000,
      height: 1000,
      targetBytes: 1000,
      encoder,
      minQuality: 0.25,
      maxQuality: 0.9,
      searchSteps: 2,
    });

    expect(outcome.withinTarget).toBe(true);
    expect(outcome.width).toBeLessThan(1000);
    expect(outcome.height).toBeLessThan(1000);
    expect(outcome.blob.startsWith(`${outcome.width}x${outcome.height}@`)).toBe(true);
    expect(calls.some((call) => call.width === outcome.width && call.height === outcome.height)).toBe(true);
    expect(outcome.attempts).toBe(calls.length);
  });

  it("reports failure when the target cannot be reached within the rounds", async () => {
    const { encoder } = makeEncoder(() => 5000);
    const outcome = await encodeToTarget({
      width: 100,
      height: 100,
      targetBytes: 100,
      encoder,
      minQuality: 0.25,
      maxQuality: 0.9,
      maxScaleRounds: 0,
      searchSteps: 0,
    });
    expect(outcome.withinTarget).toBe(false);
    expect(outcome.quality).toBe(0.25);
    expect(outcome.width).toBe(100);
    expect(outcome.height).toBe(100);
    expect(outcome.blob).toBe("100x100@0.25");
  });

  it("falls back to the smallest round when every round overshoots", async () => {
    const { encoder, calls } = makeEncoder((width, height) => width * height);
    const outcome = await encodeToTarget({
      width: 100,
      height: 100,
      targetBytes: 1,
      encoder,
      maxScaleRounds: 2,
      searchSteps: 0,
      minQuality: 0.25,
      maxQuality: 0.9,
    });
    expect(outcome.withinTarget).toBe(false);
    expect(outcome.width).toBeLessThan(100);
    expect(outcome.height).toBeLessThan(100);
    // 2 encodes per round, 3 rounds total (0, 1, 2).
    expect(calls).toHaveLength(6);
    expect(outcome.attempts).toBe(6);
  });
});

describe("encodeToTarget — lossless", () => {
  it("shrinks dimensions only and keeps quality at 1", async () => {
    const { encoder, calls } = makeEncoder((width, height) => width * height * 4);
    const outcome = await encodeToTarget({
      width: 100,
      height: 100,
      targetBytes: 10_000,
      encoder,
      lossless: true,
    });
    expect(outcome.withinTarget).toBe(true);
    expect(outcome.quality).toBe(1);
    expect(outcome.width).toBe(50);
    expect(outcome.height).toBe(50);
    expect(calls.every((call) => call.quality === 1)).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it("uses a lossless blob that already fits without resizing", async () => {
    const { encoder, calls } = makeEncoder(() => 500);
    const outcome = await encodeToTarget({
      width: 64,
      height: 64,
      targetBytes: 1024,
      encoder,
      lossless: true,
    });
    expect(outcome).toMatchObject({ width: 64, height: 64, quality: 1, withinTarget: true, attempts: 1 });
    expect(calls).toHaveLength(1);
  });
});

describe("encodeToTarget — options", () => {
  it("clamps odd option values instead of misbehaving", async () => {
    const { encoder } = makeEncoder((_w, _h, quality) => Math.round(1000 * quality));
    const outcome = await encodeToTarget({
      width: 10,
      height: 10,
      targetBytes: -50,
      encoder,
      minQuality: 5,
      maxQuality: 0,
      searchSteps: -3,
      maxScaleRounds: -1,
    });
    expect(outcome.attempts).toBeGreaterThanOrEqual(1);
    expect(Number.isFinite(outcome.quality)).toBe(true);
    expect(outcome.quality).toBeGreaterThanOrEqual(0.05);
    expect(outcome.quality).toBeLessThanOrEqual(1);
  });
});
