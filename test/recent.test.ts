import { afterEach, describe, expect, it, vi } from "vitest";
import { loadRecent, recordRecent } from "../src/lib/recent";

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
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
    vi.stubGlobal("localStorage", fakeStorage({ "pulp.recent.v1": "not json" }));
    expect(loadRecent()).toEqual([]);
    vi.stubGlobal("localStorage", fakeStorage({ "pulp.recent.v1": JSON.stringify({ a: 1 }) }));
    expect(loadRecent()).toEqual([]);
    vi.stubGlobal(
      "localStorage",
      fakeStorage({
        "pulp.recent.v1": JSON.stringify(["merge-pdf", 42, "Bad Slug", "../x", "merge-pdf", "qr-code"]),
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
});
