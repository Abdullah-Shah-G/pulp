import { afterEach, describe, expect, it, vi } from "vitest";
import { loadRecent, recordRecent } from "../src/lib/recent";

const RECENT_KEY = "allforone.recent.v1";
const LEGACY_RECENT_KEY = "pulp.recent.v1";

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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("recent tools", () => {
  it("returns an empty list when storage is empty or unavailable", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(loadRecent()).toEqual([]);
    vi.stubGlobal("localStorage", undefined);
    expect(loadRecent()).toEqual([]);
  });

  it("ignores malformed or unsafe stored values", () => {
    vi.stubGlobal("localStorage", fakeStorage({ [RECENT_KEY]: "not json" }));
    expect(loadRecent()).toEqual([]);
    vi.stubGlobal("localStorage", fakeStorage({ [RECENT_KEY]: JSON.stringify({ a: 1 }) }));
    expect(loadRecent()).toEqual([]);
    vi.stubGlobal(
      "localStorage",
      fakeStorage({
        [RECENT_KEY]: JSON.stringify(["merge-pdf", 42, "Bad Slug", "../x", "merge-pdf", "qr-code"]),
      }),
    );
    expect(loadRecent()).toEqual(["merge-pdf", "qr-code"]);
  });

  it("records newest first, de-duplicates and caps at six", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    expect(recordRecent("qr-code")).toEqual(["qr-code"]);
    expect(recordRecent("merge-pdf")).toEqual(["merge-pdf", "qr-code"]);
    expect(recordRecent("qr-code")).toEqual(["qr-code", "merge-pdf"]);
    for (const slug of ["a", "b", "c", "d", "e", "f"]) recordRecent(slug);
    expect(loadRecent()).toEqual(["f", "e", "d", "c", "b", "a"]);
    expect(loadRecent()).toHaveLength(6);
  });

  it("still returns the new list when storage refuses writes", () => {
    const storage = fakeStorage();
    storage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    vi.stubGlobal("localStorage", storage);
    expect(recordRecent("json-formatter")).toEqual(["json-formatter"]);
  });

  it("migrates the legacy pulp.recent.v1 key to the new key once", () => {
    const storage = fakeStorage({
      [LEGACY_RECENT_KEY]: JSON.stringify(["merge-pdf", "qr-code"]),
    });
    vi.stubGlobal("localStorage", storage);

    expect(loadRecent()).toEqual(["merge-pdf", "qr-code"]);
    expect(storage.data.get(RECENT_KEY)).toBe(JSON.stringify(["merge-pdf", "qr-code"]));
    expect(storage.data.has(LEGACY_RECENT_KEY)).toBe(false);
  });

  it("prefers the new key when both exist and never copies legacy again", () => {
    const storage = fakeStorage({
      [RECENT_KEY]: JSON.stringify(["json-formatter"]),
      [LEGACY_RECENT_KEY]: JSON.stringify(["merge-pdf"]),
    });
    vi.stubGlobal("localStorage", storage);

    expect(loadRecent()).toEqual(["json-formatter"]);
    expect(storage.data.has(LEGACY_RECENT_KEY)).toBe(true);
  });

  it("still reads the legacy value when copying migration fails", () => {
    const storage = fakeStorage({
      [LEGACY_RECENT_KEY]: JSON.stringify(["qr-code"]),
    });
    storage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    vi.stubGlobal("localStorage", storage);

    expect(loadRecent()).toEqual(["qr-code"]);
    expect(storage.data.has(LEGACY_RECENT_KEY)).toBe(true);
  });

  it("drops the legacy key when recording a new recent tool", () => {
    const storage = fakeStorage({
      [LEGACY_RECENT_KEY]: JSON.stringify(["merge-pdf"]),
    });
    vi.stubGlobal("localStorage", storage);

    expect(recordRecent("qr-code")).toEqual(["qr-code", "merge-pdf"]);
    expect(storage.data.has(LEGACY_RECENT_KEY)).toBe(false);
    expect(storage.data.get(RECENT_KEY)).toBe(JSON.stringify(["qr-code", "merge-pdf"]));
  });
});
