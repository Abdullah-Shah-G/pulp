import { describe, expect, it } from "vitest";
import {
  BARCODE_FORMATS,
  CODE128_PATTERNS,
  barRuns,
  barcodeCanvasPlan,
  barcodeFileName,
  encodeBarcode,
  eanCheckDigit,
  parseBulkLines,
  renderBarcodeSvg,
} from "../src/lib/barcode";

/** Convert bars back to a module bitmap for structural checks. */
function bitsOf(bars: Array<{ x: number; width: number }>, length: number): string {
  const out = Array.from({ length }, () => "0");
  for (const bar of bars) for (let index = 0; index < bar.width; index += 1) out[bar.x + index] = "1";
  return out.join("");
}

describe("format metadata", () => {
  it("offers six barcode formats with hints and samples", () => {
    expect(BARCODE_FORMATS.map((format) => format.id)).toEqual(["code128", "ean13", "upca", "ean8", "code39", "itf14"]);
    for (const format of BARCODE_FORMATS) {
      expect(format.label.length).toBeGreaterThan(2);
      expect(format.hint.length).toBeGreaterThan(10);
      const encoded = encodeBarcode(format.id, format.sample);
      expect(encoded.error, format.id).toBeNull();
      expect(encoded.bits.length, format.id).toBeGreaterThan(20);
    }
  });
});

describe("Code 128", () => {
  it("encodes mode B text with start B, checksum and stop; starts and ends with a bar", () => {
    const result = encodeBarcode("code128", "ABC");
    expect(result.error).toBeNull();
    expect(result.displayText).toBe("ABC");
    expect(result.bits.startsWith("1")).toBe(true);
    expect(result.bits.endsWith("1")).toBe(true);
    // 3 symbols + start + checksum + stop (13 modules) = (5 * 11 + 13) modules.
    expect(result.bits.length).toBe(5 * 11 + 13);
    // Decode the symbols back (widths alternate bar/space, each symbol 6 runs of 11 modules, stop 7 runs/13).
    const symbols: number[] = [];
    let offset = 0;
    while (offset + 6 <= result.bits.length - 13) {
      const chunk = result.bits.slice(offset, offset + 11);
      const widths: number[] = [];
      let pos = 0;
      while (pos < 11) {
        let run = 1;
        while (pos + run < 11 && chunk[pos + run] === chunk[pos]) run += 1;
        widths.push(run);
        pos += run;
      }
      const widthsText = widths.join("");
      symbols.push(CODE128_PATTERNS.indexOf(widthsText));
      offset += 11;
    }
    expect(symbols[0]).toBe(104); // start B
    expect(symbols[1]).toBe(33); // A = 65 - 32
    expect(symbols[2]).toBe(34); // B
    expect(symbols[3]).toBe(35); // C
    expect(symbols[4]).toBe((104 + 33 * 1 + 34 * 2 + 35 * 3) % 103);
    expect(result.bits.slice(-13)).toBe("1100011101011");
  });

  it("uses mode C for long even digit runs and switches back for letters", () => {
    const numeric = encodeBarcode("code128", "12345678");
    expect(numeric.error).toBeNull();
    // start C + 4 pairs + checksum = 6 symbols × 11 modules, plus the 13-module stop.
    expect(numeric.bits.length).toBe(6 * 11 + 13);
    const mixed = encodeBarcode("code128", "1234ABC");
    expect(mixed.error).toBeNull();
    // start C, 12, 34, switch B, A, B, C, checksum = 8 symbols × 11 modules, plus stop.
    expect(mixed.bits.length).toBe(8 * 11 + 13);
    const odd = encodeBarcode("code128", "12345");
    expect(odd.error).toBeNull();
  });

  it("rejects non-ASCII and empty input with a clear message", () => {
    expect(encodeBarcode("code128", "").error).toMatch(/Enter some text/i);
    const emoji = encodeBarcode("code128", "café");
    expect(emoji.error).toMatch(/ASCII only/i);
    expect(emoji.bits).toBe("");
  });
});

describe("EAN-13, UPC-A and EAN-8 check digits", () => {
  it("computes EAN check digits from the right-hand weights", () => {
    expect(eanCheckDigit("590123412345")).toBe(7); // 5901234123457 is a standard example
    expect(eanCheckDigit("400638133393")).toBe(1);
    expect(eanCheckDigit("03600029145")).toBe(2); // UPC-A 036000291452
    expect(eanCheckDigit("9638507")).toBe(4); // EAN-8 96385074
    expect(eanCheckDigit("1540014128876")).toBe(3); // ITF-14 15400141288763
  });

  it("encodes 12-digit EAN-13, adds the check digit and has the right structure", () => {
    const result = encodeBarcode("ean13", "590123412345");
    expect(result.error).toBeNull();
    expect(result.text).toBe("5901234123457");
    expect(result.bits.length).toBe(95);
    expect(result.bits.startsWith("101")).toBe(true);
    expect(result.bits.slice(45, 50)).toBe("01010");
    expect(result.bits.endsWith("101")).toBe(true);
    expect(result.bits).not.toContain("00000");
  });

  it("verifies a supplied EAN-13 check digit and rejects a wrong one", () => {
    expect(encodeBarcode("ean13", "5901234123457").error).toBeNull();
    const wrong = encodeBarcode("ean13", "5901234123450");
    expect(wrong.error).toMatch(/check digit should be 7/i);
    expect(encodeBarcode("ean13", "59012341234").error).toMatch(/12 digits/);
    expect(encodeBarcode("ean13", "59012341234A").error).toMatch(/digits only/i);
  });

  it("encodes UPC-A as a 95-module symbol with a 12th check digit", () => {
    const result = encodeBarcode("upca", "03600029145");
    expect(result.error).toBeNull();
    expect(result.text).toBe("036000291452");
    expect(result.bits.length).toBe(95);
    expect(result.bits.startsWith("101")).toBe(true);
    expect(result.bits.endsWith("101")).toBe(true);
    expect(encodeBarcode("upca", "036000291452").error).toBeNull();
    expect(encodeBarcode("upca", "036000291450").error).toMatch(/check digit should be 2/i);
  });

  it("encodes EAN-8 as a 67-module symbol with a check digit", () => {
    const result = encodeBarcode("ean8", "9638507");
    expect(result.error).toBeNull();
    expect(result.text).toBe("96385074");
    expect(result.bits.length).toBe(67);
    expect(result.bits.startsWith("101")).toBe(true);
    expect(result.bits.slice(31, 36)).toBe("01010");
    expect(result.bits.endsWith("101")).toBe(true);
    expect(encodeBarcode("ean8", "96385074").error).toBeNull();
    expect(encodeBarcode("ean8", "123456").error).toMatch(/7 digits/);
  });
});

describe("Code 39 and ITF-14", () => {
  it("encodes uppercase text between start/stop asterisks with an optional mod-43 check digit", () => {
    const plain = encodeBarcode("code39", "code-39");
    expect(plain.error).toBeNull();
    expect(plain.text).toBe("CODE-39");
    // Each symbol is 3 wide + 6 narrow elements = 15 modules, plus one narrow space between symbols.
    // Symbols: * + 7 chars + * = 9 symbols → 9 × 15 + 8 gaps = 143 modules.
    expect(plain.bits.length).toBe(9 * 15 + 8);
    expect(plain.bits.startsWith("1")).toBe(true);
    expect(plain.bits.endsWith("1")).toBe(true);
    const withCheck = encodeBarcode("code39", "CODE-39", { code39CheckDigit: true });
    expect(withCheck.error).toBeNull();
    expect(withCheck.text.length).toBe(8);
    // mod 43: C=12, O=24, D=13, E=14, -=36, 3=3, 9=9 → 111; 111 % 43 = 25 → W? Wait 111-86=25 → 'W' is index 32? Alphabet "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%": index 25 = 'P'? 0-9 (0-9), A=10..Z=35; 25 = 'P'. Verify computed text ends with that symbol.
    expect(withCheck.text).toBe("CODE-39P");
  });

  it("rejects lowercase-unsupported characters (encoded uppercase only) honestly", () => {
    expect(encodeBarcode("code39", "abc_123").error).toMatch(/can't encode "_"/i);
    expect(encodeBarcode("code39", "").error).toMatch(/Enter some text/i);
  });

  it("encodes ITF-14 with start 1010 and stop 11101 and 3:1 wide elements", () => {
    const result = encodeBarcode("itf14", "1540014128876");
    expect(result.error).toBeNull();
    expect(result.text).toBe("15400141288763");
    expect(result.bits.startsWith("1010")).toBe(true);
    expect(result.bits.endsWith("11101")).toBe(true);
    // start(4) + 7 pairs × 10 elements (each digit has 2 wide and 3 narrow → 9 modules) + stop(5)
    expect(result.bits.length).toBe(4 + 7 * 2 * 9 + 5);
    expect(result.bits).toContain("111");
    expect(encodeBarcode("itf14", "15400141288763").error).toBeNull();
    expect(encodeBarcode("itf14", "15400141288761").error).toMatch(/check digit should be 3/i);
    expect(encodeBarcode("itf14", "1234").error).toMatch(/13 digits/);
  });
});

describe("rendering helpers", () => {
  const encoded = encodeBarcode("ean13", "590123412345");

  it("encodes bars as runs spanning every 1 bit", () => {
    const runs = barRuns(encoded.bits);
    expect(bitsOf(runs, encoded.bits.length)).toBe(encoded.bits);
    expect(runs.length).toBeGreaterThan(20);
    expect(runs.every((run, index) => index === 0 || run.x >= runs[index - 1]!.x + runs[index - 1]!.width)).toBe(true);
  });

  it("renders a standalone SVG with quiet zones, bars and text label", () => {
    const rendered = renderBarcodeSvg(encoded, { moduleWidth: 2, barHeight: 80, quietModules: 9, color: "#ff5a36", background: "#ffffff", showText: true });
    expect(rendered).not.toBeNull();
    expect(rendered!.svg.startsWith("<svg xmlns=\"http://www.w3.org/2000/svg\"")).toBe(true);
    expect(rendered!.widthPx).toBe((95 + 18) * 2);
    expect(rendered!.heightPx).toBeGreaterThan(80);
    expect(rendered!.svg).toContain('fill="#ff5a36"');
    expect(rendered!.svg).toContain('fill="#ffffff"');
    expect(rendered!.svg).toContain(">5901234123457</text>");
    // First bar starts after the quiet zone.
    expect(rendered!.svg).toContain(`x="${9 * 2}"`);
    expect(renderBarcodeSvg(encoded, { showText: false })!.svg).not.toContain("<text");
    expect(renderBarcodeSvg(encoded, { background: "transparent" })!.svg).not.toContain('fill="transparent"');
  });

  it("returns null for failed encodes and clamps extreme render values", () => {
    expect(renderBarcodeSvg(encodeBarcode("ean13", "bad"))).toBeNull();
    const clamped = renderBarcodeSvg(encoded, { moduleWidth: 100, barHeight: 9999, quietModules: -5, fontSize: 999 });
    expect(clamped!.options.moduleWidth).toBe(12);
    expect(clamped!.options.barHeight).toBe(400);
    expect(clamped!.options.quietModules).toBe(0);
    expect(clamped!.options.fontSize).toBe(48);
  });

  it("builds a canvas plan with pixel-scaled module widths and bars", () => {
    const plan = barcodeCanvasPlan(encoded, { moduleWidth: 2, barHeight: 70, quietModules: 10, showText: true }, 2);
    expect(plan).not.toBeNull();
    expect(plan!.width).toBe((95 + 20) * 4);
    expect(plan!.bars[0]!.x).toBe(40);
    expect(plan!.height).toBeGreaterThan(140);
    expect(barcodeCanvasPlan(encodeBarcode("ean13", "nope"))).toBeNull();
  });
});

describe("bulk parsing and file names", () => {
  it("parses one code per line with optional label,value pairs and skips blanks", () => {
    expect(parseBulkLines("ABC-1\n\n label , 590123412345 \n12345678\n")).toEqual([
      { label: "", value: "ABC-1" },
      { label: "label", value: "590123412345" },
      { label: "", value: "12345678" },
    ]);
  });

  it("sanitises barcode file names", () => {
    expect(barcodeFileName("Order 1042", "x", "svg")).toBe("allforone-barcode-Order-1042.svg");
    expect(barcodeFileName("", "5901234123457", "png")).toBe("allforone-barcode-5901234123457.png");
    expect(barcodeFileName(" ", "", "svg")).toBe("allforone-barcode-barcode.svg");
  });
});
