/**
 * Near-universal every-day formatters: a strftime-style date formatter that
 * previews token output for any date/time zone, a number formatter (thousands,
 * decimals, compact, percent, bytes) and a case/quoting helper used by the
 * formatter tool. Pure JS using only Intl, no DOM.
 */

export type DateToken =
  | "YYYY" | "YY" | "MMMM" | "MMM" | "MM" | "M" | "DDDD" | "DDD" | "DD" | "D"
  | "dddd" | "ddd" | "HH" | "H" | "hh" | "h" | "mm" | "m" | "ss" | "s" | "SSS"
  | "A" | "a" | "Z" | "ZZ" | "z" | "X" | "x" | "Q" | "Do" | "Mo" | "daY" | "W" | "WW";

export interface TokenInfo {
  token: string;
  label: string;
  sampleToday: string;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAYS_MIN = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function pad(value: number, size = 2): string {
  return String(value).padStart(size, "0");
}

function ordinal(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
  if (day % 10 === 1) return `${day}st`;
  if (day % 10 === 2) return `${day}nd`;
  if (day % 10 === 3) return `${day}rd`;
  return `${day}th`;
}

/** Parts of a date in the chosen timezone (using Intl.DateTimeFormat formatToParts). */
export interface ZonedParts {
  year: number;
  month: number; // 1..12
  day: number;
  weekday: number; // 0..6, Sunday = 0
  hour: number; // 0..23
  minute: number;
  second: number;
  millisecond: number;
  timeZoneName: string;
  offsetMinutes: number;
  offsetText: string; // +HH:MM
  offsetCompact: string; // +HHMM
}

function partsFor(date: Date, timeZone: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZoneName: "longOffset",
  });
  const map: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = Number(map.hour) % 24;
  const minute = Number(map.minute);
  const second = Number(map.second);
  // Derive weekday from a UTC date built out of the zoned calendar parts.
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const offsetTextRaw = map.timeZoneName ?? "GMT";
  let offsetMinutes = 0;
  const gmt = /GMT([+-])(\d{1,2})(?::?(\d{2}))?/.exec(offsetTextRaw);
  if (gmt) {
    offsetMinutes = (Number(gmt[2]) * 60 + Number(gmt[3] ?? 0)) * (gmt[1] === "-" ? -1 : 1);
  }
  const sign = offsetMinutes < 0 ? "-" : "+";
  const abs = Math.abs(offsetMinutes);
  const offsetCompact = `${sign}${pad(Math.floor(abs / 60))}${pad(abs % 60)}`;
  const offsetText = `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
  // Timezone abbreviation (e.g. GMT+1 or BST) via short name; falls back to offset.
  let timeZoneName = offsetTextRaw.replace("GMT", "UTC").replace(/^UTC$/, "UTC");
  try {
    const short = new Intl.DateTimeFormat("en-GB", { timeZone, timeZoneName: "short" }).formatToParts(date).find((part) => part.type === "timeZoneName");
    if (short?.value) timeZoneName = short.value;
  } catch {
    // keep offset-based fallback
  }
  return {
    year,
    month,
    day,
    weekday,
    hour,
    minute,
    second,
    millisecond: date.getUTCMilliseconds(),
    timeZoneName,
    offsetMinutes,
    offsetText,
    offsetCompact,
  };
}

/** Tokens supported by formatDate. Longest first so greedy replacement works. */
export const DATE_TOKENS: Array<{ token: string; label: string }> = [
  { token: "YYYY", label: "4-digit year" },
  { token: "YY", label: "2-digit year" },
  { token: "MMMM", label: "Full month name" },
  { token: "MMM", label: "Short month name" },
  { token: "MM", label: "Month 01–12" },
  { token: "M", label: "Month 1–12" },
  { token: "DDDD", label: "Full weekday name" },
  { token: "DDD", label: "Short weekday name" },
  { token: "DD", label: "Day 01–31" },
  { token: "D", label: "Day 1–31" },
  { token: "dddd", label: "Weekday name (Intl, short)" },
  { token: "ddd", label: "Weekday name (Intl, min)" },
  { token: "HH", label: "Hour 00–23" },
  { token: "H", label: "Hour 0–23" },
  { token: "hh", label: "Hour 01–12" },
  { token: "h", label: "Hour 1–12" },
  { token: "mm", label: "Minute 00–59" },
  { token: "m", label: "Minute 0–59" },
  { token: "ss", label: "Second 00–59" },
  { token: "s", label: "Second 0–59" },
  { token: "SSS", label: "Milliseconds 000–999" },
  { token: "A", label: "AM / PM" },
  { token: "a", label: "am / pm" },
  { token: "ZZ", label: "Offset +HHMM" },
  { token: "Z", label: "Offset +HH:MM" },
  { token: "X", label: "Unix seconds" },
  { token: "x", label: "Unix milliseconds" },
  { token: "Q", label: "Quarter 1–4" },
  { token: "Do", label: "Ordinal day (1st, 2nd…)" },
  { token: "Mo", label: "Ordinal month (1st…)" },
  { token: "WW", label: "ISO week 01–53" },
  { token: "W", label: "ISO week 1–53" },
  { token: "daY", label: "Day of year 001–366" },
  { token: "da", label: "Day of year 1–366" },
];

function isoWeek(_date: Date, parts: ZonedParts): number {
  // ISO week: Thursday of the week decides the year; compute from the UTC date of calendar parts.
  const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  const dayNumber = (utc.getUTCDay() + 6) % 7; // Monday = 0
  utc.setUTCDate(utc.getUTCDate() - dayNumber + 3); // Thursday
  const firstThursday = new Date(Date.UTC(utc.getUTCFullYear(), 0, 4));
  const firstDayNumber = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNumber + 3);
  return 1 + Math.round((utc.getTime() - firstThursday.getTime()) / (7 * 86400000));
}

function dayOfYear(parts: ZonedParts): number {
  const start = Date.UTC(parts.year, 0, 1);
  const current = Date.UTC(parts.year, parts.month - 1, parts.day);
  return Math.round((current - start) / 86400000) + 1;
}

// Longest tokens first so "MMMM" wins over "M", "SSS" over "S", etc.
const TOKEN_NAMES_LONGEST = [
  "YYYY", "MMMM", "DDDD", "dddd", "daY", "MMM", "DDD", "ddd", "SSS", "ZZ", "WW", "YY", "MM", "Mo", "Do", "DD", "HH", "hh", "mm", "ss", "da",
  "M", "D", "H", "h", "m", "s", "A", "a", "Z", "X", "x", "Q", "W",
];
const TOKEN_SET = new Set(TOKEN_NAMES_LONGEST);

/** Segment a run of letters into tokens, or null when any character is left over. */
function segmentTokens(run: string): string[] | null {
  const tokens: string[] = [];
  let index = 0;
  while (index < run.length) {
    let matched: string | null = null;
    for (const token of TOKEN_NAMES_LONGEST) {
      if (run.startsWith(token, index)) {
        matched = token;
        break;
      }
    }
    if (!matched) return null;
    tokens.push(matched);
    index += matched.length;
  }
  return tokens;
}

/** Classify one run of letters: exact token, upper-case token sequence, or prose literal. */
function classifyWordRun(run: string): string[] | null {
  if (TOKEN_SET.has(run)) return [run];
  // Mixed-case or upper-case runs like "ssZ" or "SSSZ" can be token sequences;
  // lowercase prose like "at" or "am" is treated as literal text.
  if (!/[A-Z]/.test(run)) return null;
  const segmented = segmentTokens(run);
  return segmented && segmented.length > 1 ? segmented : null;
}

/** Walk a pattern, returning literal/token pieces: `{ token }` or `{ text }`. */
export function scanDatePattern(pattern: string): Array<{ token: string } | { text: string }> {
  const pieces: Array<{ token: string } | { text: string }> = [];
  let literal = "";
  const flush = () => {
    if (literal.length > 0) {
      pieces.push({ text: literal });
      literal = "";
    }
  };
  let index = 0;
  while (index < pattern.length) {
    if (pattern[index] === "[") {
      const close = pattern.indexOf("]", index + 1);
      if (close > index) {
        literal += pattern.slice(index + 1, close);
        index = close + 1;
        continue;
      }
    }
    if (/[A-Za-z]/.test(pattern[index]!)) {
      let end = index;
      while (end < pattern.length && /[A-Za-z]/.test(pattern[end]!)) end += 1;
      const run = pattern.slice(index, end);
      const tokens = classifyWordRun(run);
      if (tokens) {
        flush();
        for (const token of tokens) pieces.push({ token });
      } else {
        literal += run;
      }
      index = end;
      continue;
    }
    literal += pattern[index];
    index += 1;
  }
  flush();
  return pieces;
}

/**
 * Format a date with strftime-like tokens. Use `[literal]` to output brackets
 * characters (e.g. [YYYY] prints "YYYY"). Unknown words pass through as-is.
 */
export function formatDate(date: Date, pattern: string, timeZone = "UTC"): { output: string; error: string | null } {
  if (Number.isNaN(date.getTime())) return { output: "", error: "Enter a valid date and time." };
  let parts: ZonedParts;
  try {
    parts = partsFor(date, timeZone);
  } catch {
    return { output: "", error: `"${timeZone}" isn't a timezone this browser knows.` };
  }
  const hour12 = parts.hour % 12 === 0 ? 12 : parts.hour % 12;
  const replaceToken = (match: string): string => {
    switch (match) {
      case "YYYY": return String(parts.year);
      case "YY": return pad(parts.year % 100);
      case "MMMM": return MONTHS[parts.month - 1]!;
      case "MMM": return MONTHS_SHORT[parts.month - 1]!;
      case "MM": return pad(parts.month);
      case "M": return String(parts.month);
      case "DDDD": return DAYS[parts.weekday]!;
      case "DDD": return DAYS_SHORT[parts.weekday]!;
      case "DD": return pad(parts.day);
      case "D": return String(parts.day);
      case "dddd": return DAYS_SHORT[parts.weekday]!;
      case "ddd": return DAYS_MIN[parts.weekday]!;
      case "HH": return pad(parts.hour);
      case "H": return String(parts.hour);
      case "hh": return pad(hour12);
      case "h": return String(hour12);
      case "mm": return pad(parts.minute);
      case "m": return String(parts.minute);
      case "ss": return pad(parts.second);
      case "s": return String(parts.second);
      case "SSS": return pad(parts.millisecond, 3);
      case "A": return parts.hour < 12 ? "AM" : "PM";
      case "a": return parts.hour < 12 ? "am" : "pm";
      case "Z": return parts.offsetText;
      case "ZZ": return parts.offsetCompact;
      case "X": return String(Math.floor(date.getTime() / 1000));
      case "x": return String(date.getTime());
      case "Q": return String(Math.floor((parts.month - 1) / 3) + 1);
      case "Do": return ordinal(parts.day);
      case "Mo": return ordinal(parts.month);
      case "WW": return pad(isoWeek(date, parts));
      case "W": return String(isoWeek(date, parts));
      case "daY": return pad(dayOfYear(parts), 3);
      case "da": return String(dayOfYear(parts));
      default: return match;
    }
  };
  const output = scanDatePattern(pattern)
    .map((piece) => ("token" in piece ? replaceToken(piece.token) : piece.text))
    .join("");
  return { output, error: null };
}

export const DATE_PRESETS: Array<{ id: string; label: string; pattern: string }> = [
  { id: "iso", label: "ISO 8601", pattern: "YYYY-MM-DD[T]HH:mm:ssZ" },
  { id: "date", label: "Date only", pattern: "YYYY-MM-DD" },
  { id: "readable", label: "Long readable", pattern: "DDDD, D MMMM YYYY [at] HH:mm" },
  { id: "us", label: "US short", pattern: "MM/DD/YYYY h:mm A" },
  { id: "eu", label: "EU short", pattern: "DD/MM/YYYY HH:mm" },
  { id: "weekday", label: "Day + ordinal", pattern: "ddd Do MMM YY" },
  { id: "unix", label: "Unix seconds", pattern: "X" },
  { id: "log", label: "Log line", pattern: "YYYY-MM-DD HH:mm:ss.SSS ZZ" },
];

export const COMMON_TIMEZONES: string[] = [
  "UTC", "Europe/London", "Europe/Paris", "Europe/Berlin", "Europe/Madrid", "Europe/Athens", "Europe/Moscow",
  "Africa/Cairo", "Africa/Lagos", "Africa/Johannesburg", "Asia/Dubai", "Asia/Karachi", "Asia/Kolkata", "Asia/Dhaka",
  "Asia/Bangkok", "Asia/Singapore", "Asia/Hong_Kong", "Asia/Shanghai", "Asia/Tokyo", "Asia/Seoul", "Australia/Sydney",
  "Pacific/Auckland", "America/Sao_Paulo", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles",
  "America/Anchorage", "Pacific/Honolulu",
];

/** Token reference list with live samples for a reference date. */
export function tokenReference(reference: Date, timeZone: string): TokenInfo[] {
  return DATE_TOKENS.map((entry) => ({
    token: entry.token,
    label: entry.label,
    sampleToday: formatDate(reference, entry.token, timeZone).output,
  }));
}

/* ------------------------------------------------------------------ */
/* Number formatting                                                   */
/* ------------------------------------------------------------------ */

export interface NumberFormatOptions {
  decimals: number;
  thousands: "locale" | "," | "." | " " | "_" | "none";
  decimalMark: "." | ",";
  locale: string;
  compact: boolean;
  prefix: string;
  suffix: string;
}

export const DEFAULT_NUMBER_OPTIONS: NumberFormatOptions = {
  decimals: 2,
  thousands: "locale",
  decimalMark: ".",
  locale: "en-GB",
  compact: false,
  prefix: "",
  suffix: "",
};

export function parseNumberInput(raw: string): { value: number; error: string | null } {
  const cleaned = raw.trim().replace(/[,_\s]/g, "").replace(/[$£€¥₹]/g, "");
  if (cleaned.length === 0) return { value: Number.NaN, error: "Enter a number to format." };
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(cleaned)) return { value: Number.NaN, error: `"${raw.trim()}" isn't a number.` };
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return { value: Number.NaN, error: "Enter a finite number." };
  return { value, error: null };
}

/** Format a number with thousands grouping, decimals, compact notation, prefixes and suffixes. */
export function formatNumberValue(raw: string, input: Partial<NumberFormatOptions> = {}): { output: string; error: string | null } {
  const options = { ...DEFAULT_NUMBER_OPTIONS, ...input };
  const parsed = parseNumberInput(raw);
  if (parsed.error) return { output: "", error: parsed.error };
  const decimals = Math.max(0, Math.min(10, Math.round(options.decimals)));
  // A tiny negative that rounds to zero shouldn't be printed as "-0.00".
  const roundsToZero = Math.abs(parsed.value) < 0.5 * 10 ** -decimals;
  const value = roundsToZero ? 0 : parsed.value;
  if (options.compact) {
    try {
      const formatted = new Intl.NumberFormat(options.locale || "en-GB", { notation: "compact", maximumFractionDigits: decimals }).format(value);
      return { output: `${options.prefix}${formatted}${options.suffix}`, error: null };
    } catch {
      return { output: "", error: `"${options.locale}" isn't a locale this browser knows.` };
    }
  }
  if (options.thousands === "locale") {
    try {
      const formatted = new Intl.NumberFormat(options.locale || "en-GB", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value);
      return { output: `${options.prefix}${formatted}${options.suffix}`, error: null };
    } catch {
      return { output: "", error: `"${options.locale}" isn't a locale this browser knows.` };
    }
  }
  const negative = value < 0;
  const abs = Math.abs(value);
  const fixed = abs.toFixed(decimals);
  const [wholeRaw, fractionRaw] = fixed.split(".");
  const grouped = options.thousands === "none" ? wholeRaw! : wholeRaw!.replace(/\B(?=(\d{3})+(?!\d))/g, options.thousands);
  const decimalPart = decimals > 0 ? `${options.decimalMark}${fractionRaw ?? ""}` : "";
  const sign = negative && (wholeRaw !== "0" || (fractionRaw ?? "").replace(/0/g, "").length > 0) ? "-" : "";
  return { output: `${sign}${options.prefix}${grouped}${decimalPart}${options.suffix}`, error: null };
}

/* ------------------------------------------------------------------ */
/* Byte sizes                                                          */
/* ------------------------------------------------------------------ */

const BINARY_UNITS = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
const DECIMAL_UNITS = ["B", "KB", "MB", "GB", "TB", "PB"];

/** Human-readable byte size in both IEC (1024) and SI (1000) units. */
export function formatByteSize(bytes: number, decimals = 2): { iec: string; si: string } {
  if (!Number.isFinite(bytes)) return { iec: "—", si: "—" };
  const places = Math.max(0, Math.min(6, Math.round(decimals)));
  const negative = bytes < 0;
  const abs = Math.abs(bytes);
  const format = (units: string[], base: number): string => {
    let value = abs;
    let unit = 0;
    while (value >= base && unit < units.length - 1) {
      value /= base;
      unit += 1;
    }
    const text = unit === 0 ? String(Math.round(value)) : value.toFixed(places).replace(/\.?0+$/, "");
    return `${negative ? "-" : ""}${text} ${units[unit]}`;
  };
  return { iec: format(BINARY_UNITS, 1024), si: format(DECIMAL_UNITS, 1000) };
}

/** Parse a size string like "1.5 MB", "512KiB", "2 GB" into bytes (decimal for KB/MB, binary for KiB/MiB). */
export function parseByteSize(raw: string): { bytes: number; error: string | null } {
  const match = /^\s*([-+]?(?:\d+\.?\d*|\.\d+))\s*([a-zA-Z]*)\s*$/.exec(raw);
  if (!match) return { bytes: Number.NaN, error: 'Use a number and optional unit, e.g. "1.5 MB" or "512 KiB".' };
  const value = Number(match[1]);
  const unit = (match[2] ?? "").toLowerCase();
  const table: Record<string, number> = {
    "": 1, b: 1,
    kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, pb: 1e15,
    kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4, pib: 1024 ** 5,
  };
  if (!(unit in table)) return { bytes: Number.NaN, error: `"${match[2]}" isn't a size unit I know (B, KB, MB, GB, TB, KiB, MiB, GiB, TiB).` };
  if (!Number.isFinite(value)) return { bytes: Number.NaN, error: "Enter a finite number." };
  return { bytes: value * table[unit]!, error: null };
}

/**
 * Round to N decimals half-up using the decimal string rather than binary
 * arithmetic, so 1.005 → 1.01 (not 1.00) and 3.14159 → 3.142.
 */
export function roundDecimalString(raw: string, decimals: number): { output: string; error: string | null } {
  const parsed = parseNumberInput(raw);
  if (parsed.error) return { output: "", error: parsed.error };
  const places = Math.max(0, Math.min(10, Math.round(decimals)));
  const negative = parsed.value < 0;
  const fixed = Math.abs(parsed.value).toFixed(places + 3);
  const [whole = "0", fraction = ""] = fixed.split(".");
  const guard = fraction.padEnd(places + 3, "0");
  const kept = guard.slice(0, places);
  const nextDigit = Number(guard[places] ?? "0");
  const scaled = BigInt(`${whole}${kept}` || "0") + (nextDigit >= 5 ? 1n : 0n);
  const digits = scaled.toString().padStart(places + 1, "0");
  const outWhole = digits.slice(0, digits.length - places) || "0";
  const outFraction = places > 0 ? `.${digits.slice(digits.length - places)}` : "";
  const isZero = scaled === 0n;
  return { output: `${negative && !isZero ? "-" : ""}${outWhole}${outFraction}`, error: null };
}
