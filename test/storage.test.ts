import { afterEach, describe, expect, it, vi } from "vitest";
import { loadSettings, saveSettings } from "../src/lib/storage";
import { DEFAULT_SETTINGS, type CompressSettings } from "../src/lib/types";

const SETTINGS_KEY = "allforone.settings.v1";
const LEGACY_SETTINGS_KEY = "pulp.settings.v1";

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

const CUSTOM: CompressSettings = {
  format: "webp",
  maxEdge: 1280,
  mode: "target",
  quality: 0.7,
  targetKb: 450,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("image press settings storage", () => {
  it("falls back to defaults when storage is empty, unavailable or malformed", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);

    vi.stubGlobal("localStorage", undefined);
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);

    vi.stubGlobal("localStorage", fakeStorage({ [SETTINGS_KEY]: "not json" }));
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);

    vi.stubGlobal("localStorage", fakeStorage({ [SETTINGS_KEY]: "[1, 2]" }));
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it("saves under the new key and removes the legacy key", () => {
    const storage = fakeStorage({ [LEGACY_SETTINGS_KEY]: JSON.stringify(CUSTOM) });
    vi.stubGlobal("localStorage", storage);

    saveSettings(CUSTOM);
    expect(JSON.parse(storage.data.get(SETTINGS_KEY)!)).toEqual(CUSTOM);
    expect(storage.data.has(LEGACY_SETTINGS_KEY)).toBe(false);
  });

  it("migrates the legacy pulp.settings.v1 key once", () => {
    const storage = fakeStorage({ [LEGACY_SETTINGS_KEY]: JSON.stringify(CUSTOM) });
    vi.stubGlobal("localStorage", storage);

    expect(loadSettings()).toEqual(CUSTOM);
    expect(storage.data.get(SETTINGS_KEY)).toBe(JSON.stringify(CUSTOM));
    expect(storage.data.has(LEGACY_SETTINGS_KEY)).toBe(false);
  });

  it("prefers the new key when both exist", () => {
    const storage = fakeStorage({
      [SETTINGS_KEY]: JSON.stringify(DEFAULT_SETTINGS),
      [LEGACY_SETTINGS_KEY]: JSON.stringify(CUSTOM),
    });
    vi.stubGlobal("localStorage", storage);

    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(storage.data.has(LEGACY_SETTINGS_KEY)).toBe(true);
  });

  it("still reads the legacy value when copying migration fails", () => {
    const storage = fakeStorage({ [LEGACY_SETTINGS_KEY]: JSON.stringify(CUSTOM) });
    storage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    vi.stubGlobal("localStorage", storage);

    expect(loadSettings()).toEqual(CUSTOM);
    expect(storage.data.has(LEGACY_SETTINGS_KEY)).toBe(true);
  });
});
