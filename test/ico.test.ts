import { describe, expect, it } from "vitest";
import { buildIco } from "../src/lib/ico";

describe("buildIco", () => {
  it("writes an ICONDIR header and one entry per image", () => {
    const png16 = new Uint8Array([1, 2, 3, 4]);
    const png32 = new Uint8Array([5, 6, 7, 8, 9, 10]);
    const ico = buildIco([
      { size: 16, png: png16 },
      { size: 256, png: png32 },
    ]);
    const view = new DataView(ico.buffer, ico.byteOffset, ico.byteLength);

    expect(view.getUint16(0, true)).toBe(0); // reserved
    expect(view.getUint16(2, true)).toBe(1); // icon type
    expect(view.getUint16(4, true)).toBe(2); // image count
    expect(ico.byteLength).toBe(6 + 2 * 16 + png16.length + png32.length);

    // First entry: 16×16, 32 bpp, 4-byte payload at offset 38.
    expect(ico[6]).toBe(16);
    expect(ico[7]).toBe(16);
    expect(view.getUint16(10, true)).toBe(1);
    expect(view.getUint16(12, true)).toBe(32);
    expect(view.getUint32(14, true)).toBe(png16.length);
    expect(view.getUint32(18, true)).toBe(38);

    // Second entry: 256 is encoded as 0, payload follows the first.
    const second = 6 + 16;
    expect(ico[second]).toBe(0);
    expect(ico[second + 1]).toBe(0);
    expect(view.getUint32(second + 8, true)).toBe(png32.length);
    expect(view.getUint32(second + 12, true)).toBe(38 + png16.length);

    expect([...ico.subarray(38, 42)]).toEqual([1, 2, 3, 4]);
    expect([...ico.subarray(42)]).toEqual([5, 6, 7, 8, 9, 10]);
  });

  it("rejects an empty list", () => {
    expect(() => buildIco([])).toThrow(/at least one image/i);
  });
});
