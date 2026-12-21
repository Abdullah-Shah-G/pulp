import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, sanitizeSettings, settingsEqual, type CompressSettings } from "../src/lib/types";

describe("settingsEqual", () => {
  it("compares every field", () => {
    expect(settingsEqual(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS })).toBe(true);
    expect(settingsEqual(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, format: "webp" })).toBe(false);
    expect(settingsEqual(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, maxEdge: null })).toBe(false);
    expect(settingsEqual(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, mode: "target" })).toBe(false);
    expect(settingsEqual(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, quality: 0.5 })).toBe(false);
    expect(settingsEqual(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, targetKb: 100 })).toBe(false);
  });

  it("treats tiny floating point differences in quality as equal", () => {
    expect(settingsEqual(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, quality: 0.8 + 1e-9 })).toBe(true);
  });
});

describe("sanitizeSettings", () => {
  it("clamps quality to 0.1–1 and falls back for NaN", () => {
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, quality: 2 }).quality).toBe(1);
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, quality: 0 }).quality).toBe(0.1);
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, quality: Number.NaN }).quality).toBe(0.8);
  });

  it("clamps target size to 10–10000 KB and falls back for NaN", () => {
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, targetKb: 1 }).targetKb).toBe(10);
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, targetKb: 999999 }).targetKb).toBe(10000);
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, targetKb: Number.NaN }).targetKb).toBe(300);
  });

  it("keeps null and valid max edges, rounds fractions, rejects nonsense", () => {
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, maxEdge: null }).maxEdge).toBeNull();
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, maxEdge: 1280 }).maxEdge).toBe(1280);
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, maxEdge: 1234.6 }).maxEdge).toBe(1235);
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, maxEdge: 10 }).maxEdge).toBe(1920);
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, maxEdge: Number.NaN }).maxEdge).toBe(1920);
  });

  it("does not mutate the input object", () => {
    const input: CompressSettings = { ...DEFAULT_SETTINGS, quality: 5 };
    const output = sanitizeSettings(input);
    expect(input.quality).toBe(5);
    expect(output.quality).toBe(1);
    expect(output).not.toBe(input);
  });
});
