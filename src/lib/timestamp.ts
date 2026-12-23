/** Timestamp parsing and calendar helpers for the Timestamp converter. */

export type TimestampKind = "seconds" | "milliseconds" | "iso" | "date-string";

export interface ParsedTimestamp {
  date: Date;
  epochMs: number;
  kind: TimestampKind;
  /** Human label for how the input was interpreted. */
  label: string;
}

const MAX_DATE_MS = 8.64e15;

function describeKind(kind: TimestampKind): string {
  switch (kind) {
    case "seconds":
      return "Unix seconds";
    case "milliseconds":
      return "Unix milliseconds";
    case "iso":
      return "ISO 8601 date";
    case "date-string":
      return "Date string";
  }
}

/**
 * Parse a pasted timestamp or date. Pure-digit values are read as Unix time:
 * anything with 11 or more digits before a decimal point is milliseconds,
 * otherwise seconds (decimals allowed for sub-second seconds). Everything else
 * is handed to the browser's date parser.
 */
export function parseTimestampInput(input: string): ParsedTimestamp {
  const text = input.trim();
  if (text.length === 0) {
    throw new Error("Paste a Unix timestamp or a date to convert it.");
  }

  if (/^[+-]?\d+(\.\d+)?$/.test(text)) {
    const numeric = Number(text);
    if (!Number.isFinite(numeric)) throw new Error("That number is too large to be a timestamp.");
    const unsigned = text.replace(/^[+-]/, "");
    const integerDigits = unsigned.split(".")[0]!.replace(/^0+(?=\d)/, "").length;
    const isMillis = !unsigned.includes(".") && integerDigits >= 11;
    let epochMs: number;
    let kind: TimestampKind;
    if (isMillis) {
      epochMs = Math.round(numeric);
      kind = "milliseconds";
    } else {
      epochMs = Math.round(numeric * 1000);
      kind = "seconds";
    }
    if (!Number.isFinite(epochMs) || Math.abs(epochMs) > MAX_DATE_MS) {
      throw new Error("That timestamp is outside the range of dates a browser can show.");
    }
    return { date: new Date(epochMs), epochMs, kind, label: describeKind(kind) };
  }

  const looksIso = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i.test(
    text,
  );
  // "YYYY-MM-DD HH:mm" is treated as local time by most browsers, like "T" without a zone.
  const parseable = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(text) ? text.replace(" ", "T") : text;
  const parsed = looksIso ? Date.parse(parseable) : Date.parse(text);
  if (Number.isNaN(parsed)) {
    throw new Error(
      "That isn't a timestamp or date we recognise. Try 1700000000, 1700000000000, 2024-03-01T12:00:00Z or 2024-03-01 12:00.",
    );
  }
  if (Math.abs(parsed) > MAX_DATE_MS) {
    throw new Error("That date is outside the range a browser can show.");
  }
  const kind: TimestampKind = looksIso ? "iso" : "date-string";
  return { date: new Date(parsed), epochMs: parsed, kind, label: describeKind(kind) };
}

/** Format milliseconds since the epoch as a friendly relative phrase ("2 hours ago"). */
export function formatRelative(epochMs: number, nowMs: number = Date.now()): string {
  const formatter = new Intl.RelativeTimeFormat("en", { numeric: "always" });
  const diff = epochMs - nowMs;
  const abs = Math.abs(diff);
  const second = 1000;
  const minute = 60 * second;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (abs < 45 * second) return formatter.format(Math.round(diff / second), "second");
  if (abs < 45 * minute) return formatter.format(Math.round(diff / minute), "minute");
  if (abs < 22 * hour) return formatter.format(Math.round(diff / hour), "hour");
  if (abs < 26 * day) return formatter.format(Math.round(diff / day), "day");
  if (abs < 320 * day) return formatter.format(Math.round(diff / (30.436875 * day)), "month");
  return formatter.format(Math.round(diff / (365.2425 * day)), "year");
}

/** "2024-03-01T17:45:30.000Z" for any valid epoch. */
export function isoUtc(epochMs: number): string {
  return new Date(epochMs).toISOString();
}

/** Unix seconds as an integer string (negative values keep their sign). */
export function unixSeconds(epochMs: number): string {
  return String(Math.floor(epochMs / 1000));
}

/** Value for an <input type="datetime-local"> in the visitor's local time. */
export function toLocalInputValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}:${pad(date.getSeconds())}`;
}

/** Parse a datetime-local value (local time). Returns null for empty/invalid values. */
export function parseLocalInput(value: string): Date | null {
  if (value.trim().length === 0) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Local time zone label like "GMT+1" or "UTC" for the given instant. */
export function localZoneLabel(date: Date): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZoneName: "shortOffset" }).formatToParts(date);
    return parts.find((part) => part.type === "timeZoneName")?.value ?? "local time";
  } catch {
    return "local time";
  }
}

/** Short local date & time with seconds, e.g. "Fri, 1 Mar 2024, 12:00:00". */
export function formatLocalDateTime(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

export interface TimestampBreakdown {
  epochMs: number;
  epochSeconds: string;
  isoUtc: string;
  relative: string;
  dayOfWeek: string;
  weekNumber: string;
}

/** Calendar details for a timestamp, using UTC for anything culture-neutral. */
export function describeTimestamp(epochMs: number, nowMs: number = Date.now()): TimestampBreakdown {
  const date = new Date(epochMs);
  const day = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(date);
  return {
    epochMs,
    epochSeconds: unixSeconds(epochMs),
    isoUtc: date.toISOString(),
    relative: formatRelative(epochMs, nowMs),
    dayOfWeek: day,
    weekNumber: String(isoWeekNumber(date)),
  };
}

/** ISO 8601 week number (1–53). */
export function isoWeekNumber(date: Date): number {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNumber = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNumber);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return Math.ceil(((target.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}
