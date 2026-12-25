import { describe, expect, it } from "vitest";
import {
  COMMON_TIMEZONES,
  DATE_PRESETS,
  DATE_TOKENS,
  DEFAULT_NUMBER_OPTIONS,
  formatByteSize,
  formatDate,
  formatNumberValue,
  parseByteSize,
  parseNumberInput,
  roundDecimalString,
  tokenReference,
} from "../src/lib/formatters";

const reference = new Date("2026-03-07T08:05:09.042Z"); // Saturday

describe("formatDate", () => {
  it("formats ISO and date tokens in UTC", () => {
    expect(formatDate(reference, "YYYY-MM-DD").output).toBe("2026-03-07");
    expect(formatDate(reference, "YYYY-MM-DD[T]HH:mm:ss.SSSZ").output).toBe("2026-03-07T08:05:09.042+00:00");
    expect(formatDate(reference, "YY/M/D").output).toBe("26/3/7");
    expect(formatDate(reference, "Q").output).toBe("1");
    expect(formatDate(new Date("2026-10-05T00:00:00Z"), "Q").output).toBe("4");
  });

  it("formats month, weekday and ordinal tokens", () => {
    expect(formatDate(reference, "MMMM MMM").output).toBe("March Mar");
    expect(formatDate(reference, "DDDD / DDD / ddd / dddd").output).toBe("Saturday / Sat / Sa / Sat");
    expect(formatDate(reference, "Do Mo").output).toBe("7th 3rd");
    const first = new Date("2026-01-01T00:00:00Z");
    const second = new Date("2026-01-02T00:00:00Z");
    const third = new Date("2026-01-03T00:00:00Z");
    const eleventh = new Date("2026-01-11T00:00:00Z");
    expect(formatDate(first, "Do").output).toBe("1st");
    expect(formatDate(second, "Do").output).toBe("2nd");
    expect(formatDate(third, "Do").output).toBe("3rd");
    expect(formatDate(eleventh, "Do").output).toBe("11th");
  });

  it("formats 12-hour and 24-hour times with AM/PM", () => {
    expect(formatDate(reference, "HH:mm:ss A").output).toBe("08:05:09 AM");
    expect(formatDate(reference, "h:mm a").output).toBe("8:05 am");
    const afternoon = new Date("2026-03-07T13:05:09Z");
    expect(formatDate(afternoon, "HH h A a").output).toBe("13 1 PM pm");
    const midnight = new Date("2026-03-07T00:00:00Z");
    expect(formatDate(midnight, "h A").output).toBe("12 AM");
  });

  it("converts to other time zones and reports numeric offsets", () => {
    const ny = formatDate(reference, "YYYY-MM-DD HH:mm Z ZZ", "America/New_York");
    expect(ny.output.startsWith("2026-03-07 03:05 -05:00 -0500")).toBe(true);
    const tokyo = formatDate(reference, "YYYY-MM-DD HH:mm Z", "Asia/Tokyo");
    expect(tokyo.output).toBe("2026-03-07 17:05 +09:00");
    const kolkata = formatDate(reference, "HH:mm Z", "Asia/Kolkata");
    expect(kolkata.output).toBe("13:35 +05:30");
    // DST switch in New York: 9 March 2026 → EDT (-04:00)
    const dst = formatDate(new Date("2026-03-09T12:00:00Z"), "HH:mm Z", "America/New_York");
    expect(dst.output).toBe("08:00 -04:00");
  });

  it("computes unix timestamps, ISO week and day of year", () => {
    expect(formatDate(reference, "X").output).toBe(String(Math.floor(reference.getTime() / 1000)));
    expect(formatDate(reference, "x").output).toBe(String(reference.getTime()));
    expect(formatDate(new Date("2026-01-01T00:00:00Z"), "WW/YYYY").output).toBe("01/2026");
    expect(formatDate(new Date("2027-01-01T00:00:00Z"), "WW").output).toBe("53");
    expect(formatDate(new Date("2026-12-31T00:00:00Z"), "daY da").output).toBe("365 365");
    expect(formatDate(new Date("2024-12-31T00:00:00Z"), "daY").output).toBe("366");
  });

  it("lets brackets escape tokens and untouched prose pass through", () => {
    expect(formatDate(reference, "[YYYY] YYYY [at] HH").output).toBe("YYYY 2026 at 08");
    expect(formatDate(reference, "Today is DDDD; nothing else").output).toBe("Today is Saturday; nothing else");
    expect(formatDate(reference, "Year: YYYY").output).toBe("Year: 2026");
    expect(formatDate(reference, "YYYY-MM-DD[T]HH:mm:ssZ").output).toBe("2026-03-07T08:05:09+00:00");
  });

  it("handles invalid dates, bad time zones and empty patterns", () => {
    expect(formatDate(new Date("nope"), "YYYY").error).toMatch(/valid date/i);
    expect(formatDate(reference, "YYYY", "Not/AZone").error).toMatch(/isn't a timezone/i);
    expect(formatDate(reference, "").output).toBe("");
  });

  it("offers presets and token references that all evaluate for the reference date", () => {
    expect(DATE_PRESETS.map((preset) => preset.id)).toContain("iso");
    for (const preset of DATE_PRESETS) {
      const result = formatDate(reference, preset.pattern);
      expect(result.error, preset.id).toBeNull();
      expect(result.output.length, preset.id).toBeGreaterThan(0);
    }
    expect(formatDate(reference, DATE_PRESETS.find((preset) => preset.id === "iso")!.pattern).output).toBe("2026-03-07T08:05:09+00:00");
    const tokens = tokenReference(reference, "UTC");
    expect(tokens.length).toBe(DATE_TOKENS.length);
    expect(tokens.find((entry) => entry.token === "YYYY")!.sampleToday).toBe("2026");
    expect(COMMON_TIMEZONES).toContain("UTC");
    expect(COMMON_TIMEZONES).toContain("Asia/Kolkata");
    // Every listed timezone must be accepted by the formatter.
    for (const zone of COMMON_TIMEZONES) expect(formatDate(reference, "Z", zone).error, zone).toBeNull();
  });
});

describe("number parsing and formatting", () => {
  it("parses numbers with separators, currency symbols and exponent notation", () => {
    expect(parseNumberInput("1,234.5").value).toBe(1234.5);
    expect(parseNumberInput(" $1 000 ").value).toBe(1000);
    expect(parseNumberInput("-2.5e3").value).toBe(-2500);
    expect(parseNumberInput("").error).toMatch(/Enter a number/i);
    expect(parseNumberInput("12abc").error).toMatch(/isn't a number/i);
  });

  it("formats with locale, custom separators and decimals", () => {
    expect(formatNumberValue("1234567.891", { decimals: 2 }).output).toBe("1,234,567.89");
    expect(formatNumberValue("1234567.891", { decimals: 0 }).output).toBe("1,234,568");
    expect(formatNumberValue("-1234.5", { decimals: 2 }).output).toBe("-1,234.50");
    expect(formatNumberValue("-0.001", { decimals: 2 }).output).toBe("0.00");
    expect(formatNumberValue("1234567.891", { decimals: 3, thousands: "_", decimalMark: "," }).output).toBe("1_234_567,891");
    expect(formatNumberValue("1234567.891", { decimals: 2, thousands: "none" }).output).toBe("1234567.89");
    expect(formatNumberValue("1234.5", { decimals: 2, prefix: "$", suffix: " USD" }).output).toBe("$1,234.50 USD");
    const german = formatNumberValue("1234567.89", { decimals: 2, locale: "de-DE" }).output;
    expect(german).toMatch(/^1\.234\.567,89$/);
  });

  it("formats compact notation and rejects bad locales", () => {
    const compact = formatNumberValue("1234567", { compact: true, decimals: 1, locale: "en-US" });
    expect(compact.error).toBeNull();
    expect(compact.output).toMatch(/^1\.2M$/);
    expect(formatNumberValue("1234", { compact: true, decimals: 2, locale: "en-US" }).output).toMatch(/^1\.23K$/);
    expect(formatNumberValue("1234567", { compact: true, decimals: 1 }).output).toMatch(/^1\.2m$/i);
    expect(formatNumberValue("10", { locale: "not a locale!!" }).error).toMatch(/isn't a locale/i);
  });

  it("rounds decimal strings to the requested places", () => {
    expect(roundDecimalString("1.005", 2).output).toBe("1.01");
    expect(roundDecimalString("2.5", 0).output).toBe("3");
    expect(roundDecimalString("-2.5", 0).output).toBe("-3");
    expect(roundDecimalString("-0.001", 2).output).toBe("0.00");
    expect(roundDecimalString("3.14159", 3).output).toBe("3.142");
    expect(roundDecimalString("oops", 2).error).toMatch(/isn't a number/i);
    expect(DEFAULT_NUMBER_OPTIONS.thousands).toBe("locale");
  });
});

describe("byte sizes", () => {
  it("formats bytes in IEC and SI units with trailing zeros trimmed", () => {
    expect(formatByteSize(0)).toEqual({ iec: "0 B", si: "0 B" });
    expect(formatByteSize(999)).toEqual({ iec: "999 B", si: "999 B" });
    expect(formatByteSize(1024)).toEqual({ iec: "1 KiB", si: "1.02 KB" });
    expect(formatByteSize(1024 ** 2)).toEqual({ iec: "1 MiB", si: "1.05 MB" });
    expect(formatByteSize(1_500_000, 2)).toEqual({ iec: "1.43 MiB", si: "1.5 MB" });
    expect(formatByteSize(-2048, 1)).toEqual({ iec: "-2 KiB", si: "-2 KB" });
    expect(formatByteSize(Number.NaN)).toEqual({ iec: "—", si: "—" });
  });

  it("parses decimal and binary size strings and explains bad units", () => {
    expect(parseByteSize("1.5 MB").bytes).toBe(1_500_000);
    expect(parseByteSize("512KiB").bytes).toBe(524_288);
    expect(parseByteSize("2 gb").bytes).toBe(2_000_000_000);
    expect(parseByteSize("10").bytes).toBe(10);
    expect(parseByteSize("nope").error).toMatch(/Use a number/i);
    expect(parseByteSize("1 XB").error).toMatch(/isn't a size unit/i);
  });
});
