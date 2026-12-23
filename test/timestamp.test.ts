import { describe, expect, it } from "vitest";
import {
  describeTimestamp,
  formatLocalDateTime,
  formatRelative,
  isoUtc,
  isoWeekNumber,
  localZoneLabel,
  parseLocalInput,
  parseTimestampInput,
  toLocalInputValue,
  unixSeconds,
} from "../src/lib/timestamp";

describe("parseTimestampInput", () => {
  it("reads 10-digit numbers as Unix seconds", () => {
    const parsed = parseTimestampInput("1700000000");
    expect(parsed.kind).toBe("seconds");
    expect(parsed.epochMs).toBe(1700000000000);
    expect(parsed.date.toISOString()).toBe("2023-11-14T22:13:20.000Z");
    expect(parsed.label).toBe("Unix seconds");
  });

  it("reads 13-digit numbers as Unix milliseconds", () => {
    const parsed = parseTimestampInput("1700000000123");
    expect(parsed.kind).toBe("milliseconds");
    expect(parsed.epochMs).toBe(1700000000123);
  });

  it("treats decimals as seconds with sub-second precision", () => {
    const parsed = parseTimestampInput("1700000000.5");
    expect(parsed.kind).toBe("seconds");
    expect(parsed.epochMs).toBe(1700000000500);
    const millis = parseTimestampInput("1700000000123.4");
    expect(millis.kind).toBe("seconds");
    expect(millis.epochMs).toBe(Math.round(1700000000123.4 * 1000));
  });

  it("handles zero and negative timestamps", () => {
    expect(parseTimestampInput("0").date.toISOString()).toBe("1970-01-01T00:00:00.000Z");
    expect(parseTimestampInput("-1").date.toISOString()).toBe("1969-12-31T23:59:59.000Z");
    expect(parseTimestampInput("-86400").date.toISOString()).toBe("1969-12-31T00:00:00.000Z");
  });

  it("parses ISO strings with and without zones", () => {
    const utc = parseTimestampInput("2024-03-01T12:00:00Z");
    expect(utc.kind).toBe("iso");
    expect(utc.epochMs).toBe(Date.UTC(2024, 2, 1, 12, 0, 0));
    const offset = parseTimestampInput("2024-03-01T14:00:00+02:00");
    expect(offset.epochMs).toBe(Date.UTC(2024, 2, 1, 12, 0, 0));
    const dateOnly = parseTimestampInput("2024-03-01");
    expect(dateOnly.epochMs).toBe(Date.UTC(2024, 2, 1));
    const space = parseTimestampInput("2024-03-01 12:00");
    expect(space.kind).toBe("iso");
    expect(Number.isNaN(space.epochMs)).toBe(false);
    expect(space.date.getHours()).toBe(12);
    expect(space.date.getMinutes()).toBe(0);
  });

  it("accepts human-readable dates", () => {
    const parsed = parseTimestampInput("March 1, 2024 12:00:00 UTC");
    expect(parsed.kind).toBe("date-string");
    expect(parsed.date.toISOString()).toBe("2024-03-01T12:00:00.000Z");
  });

  it("rejects empty, garbage and out-of-range input", () => {
    expect(() => parseTimestampInput("   ")).toThrow(/paste a unix timestamp/i);
    expect(() => parseTimestampInput("definitely not a date")).toThrow(/isn't a timestamp or date/i);
    expect(() => parseTimestampInput("99999999999999999")).toThrow(/outside the range/i);
  });
});

describe("formatting helpers", () => {
  it("formats ISO and Unix seconds", () => {
    expect(isoUtc(0)).toBe("1970-01-01T00:00:00.000Z");
    expect(unixSeconds(1700000000500)).toBe("1700000000");
    expect(unixSeconds(-500)).toBe("-1");
  });

  it("formats relative phrases", () => {
    const now = Date.UTC(2024, 0, 10, 12, 0, 0);
    expect(formatRelative(now, now)).toBe("in 0 seconds");
    expect(formatRelative(now - 2 * 3600 * 1000, now)).toBe("2 hours ago");
    expect(formatRelative(now + 3 * 86400 * 1000, now)).toBe("in 3 days");
    expect(formatRelative(now - 2 * 30.436875 * 86400 * 1000, now)).toBe("2 months ago");
    expect(formatRelative(now - 365.2425 * 86400 * 1000, now)).toBe("1 year ago");
  });

  it("computes ISO week numbers", () => {
    expect(isoWeekNumber(new Date(Date.UTC(2024, 0, 1)))).toBe(1);
    expect(isoWeekNumber(new Date(Date.UTC(2023, 0, 1)))).toBe(52);
    expect(isoWeekNumber(new Date(Date.UTC(2020, 11, 31)))).toBe(53);
  });

  it("round-trips the datetime-local input format", () => {
    const date = new Date(2024, 2, 1, 12, 34, 56);
    const value = toLocalInputValue(date);
    expect(value).toBe("2024-03-01T12:34:56");
    const parsed = parseLocalInput(value);
    expect(parsed?.getTime()).toBe(date.getTime());
    expect(parseLocalInput("")).toBeNull();
    expect(parseLocalInput("not a date")).toBeNull();
  });

  it("describes a timestamp for the breakdown panel", () => {
    const epochMs = Date.UTC(2024, 2, 1, 12, 0, 0);
    const info = describeTimestamp(epochMs, epochMs + 3600 * 1000);
    expect(info.epochSeconds).toBe(String(epochMs / 1000));
    expect(info.isoUtc).toBe("2024-03-01T12:00:00.000Z");
    expect(info.dayOfWeek).toBe("Friday");
    expect(info.relative).toBe("1 hour ago");
    expect(Number(info.weekNumber)).toBe(9);
  });

  it("returns readable local labels", () => {
    const date = new Date(2024, 2, 1, 12, 0, 0);
    expect(formatLocalDateTime(date)).toContain("2024");
    expect(formatLocalDateTime(date)).toContain("12:00:00");
    expect(localZoneLabel(date).length).toBeGreaterThan(0);
  });
});
