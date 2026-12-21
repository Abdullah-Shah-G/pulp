import { describe, expect, it } from "vitest";
import {
  formatBytes,
  formatDimensions,
  formatPercent,
  formatQuality,
  savingsPercent,
} from "../src/lib/format";

describe("formatBytes", () => {
  it("handles zero and invalid input", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(-20)).toBe("0 B");
    expect(formatBytes(Number.NaN)).toBe("0 B");
  });

  it("shows whole bytes below 1 KB", () => {
    expect(formatBytes(1)).toBe("1 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1023)).toBe("1023 B");
  });

  it("uses KB with at most two decimals, trimming trailing zeros", () => {
    expect(formatBytes(1024)).toBe("1 KB");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(10240)).toBe("10 KB");
    expect(formatBytes(102400)).toBe("100 KB");
  });

  it("uses MB with a sensible precision", () => {
    expect(formatBytes(1024 * 1024)).toBe("1 MB");
    expect(formatBytes(1.5 * 1024 * 1024)).toBe("1.5 MB");
    expect(formatBytes(11.77 * 1024 * 1024)).toBe("11.8 MB");
    expect(formatBytes(250 * 1024 * 1024)).toBe("250 MB");
  });
});

describe("savingsPercent", () => {
  it("rounds the percentage saved", () => {
    expect(savingsPercent(1000, 250)).toBe(75);
    expect(savingsPercent(1000, 333)).toBe(67);
  });

  it("returns zero when nothing changed or the input is invalid", () => {
    expect(savingsPercent(1000, 1000)).toBe(0);
    expect(savingsPercent(0, 100)).toBe(0);
    expect(savingsPercent(-10, 5)).toBe(0);
  });

  it("goes negative when the result grew", () => {
    expect(savingsPercent(1000, 1200)).toBe(-20);
  });
});

describe("small formatters", () => {
  it("formats dimensions, quality and percent", () => {
    expect(formatDimensions(1920, 1080)).toBe("1920 × 1080");
    expect(formatQuality(0.8)).toBe("80");
    expect(formatQuality(0.625)).toBe("63");
    expect(formatPercent(87)).toBe("87%");
  });
});
