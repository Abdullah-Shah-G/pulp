/**
 * Cron expression parser, plain-English explainer and next-run calculator.
 * Supports standard 5-field cron (minute hour day-of-month month day-of-week)
 * and 6-field cron with a leading seconds field (second minute hour dom month
 * dow), plus the common @hourly/@daily/@weekly/@monthly/@yearly aliases.
 * Pure logic, no DOM.
 */

export type CronFieldId = "second" | "minute" | "hour" | "dom" | "month" | "dow";

export interface CronFieldSpec {
  id: CronFieldId;
  label: string;
  min: number;
  max: number;
  names?: Record<string, number>;
  /** True when the field is a plain wildcard (not stepped or listed). */
  wildcard: boolean;
  /** Raw sorted values, or null when every value in the range is allowed (e.g. `*`). */
  values: number[] | null;
  text: string;
}

export interface ParsedCron {
  source: string;
  hasSeconds: boolean;
  fields: Record<CronFieldId, CronFieldSpec>;
  /** Human-readable summary sentence. */
  description: string;
  /** Per-field explanations for the UI table. */
  fieldNotes: Array<{ id: CronFieldId; label: string; raw: string; explanation: string }>;
  /** True when day-of-month or day-of-week is restricted (Vixie OR semantics then apply). */
  domRestricted: boolean;
  dowRestricted: boolean;
}

export interface CronParseResult {
  cron: ParsedCron | null;
  error: string | null;
}

const MONTH_NAMES: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
};

const DOW_NAMES: Record<string, number> = {
  SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6,
};

const FIELD_DEFS: Array<{ id: CronFieldId; label: string; min: number; max: number; names?: Record<string, number> }> = [
  { id: "second", label: "Second", min: 0, max: 59 },
  { id: "minute", label: "Minute", min: 0, max: 59 },
  { id: "hour", label: "Hour", min: 0, max: 23 },
  { id: "dom", label: "Day of month", min: 1, max: 31 },
  { id: "month", label: "Month", min: 1, max: 12, names: MONTH_NAMES },
  { id: "dow", label: "Day of week", min: 0, max: 7, names: DOW_NAMES },
];

const ALIASES: Record<string, string> = {
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
  "@monthly": "0 0 1 * *",
  "@weekly": "0 0 * * 0",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@hourly": "0 * * * *",
};

export const CRON_PRESETS: Array<{ id: string; label: string; expression: string }> = [
  { id: "every-15-min", label: "Every 15 minutes", expression: "*/15 * * * *" },
  { id: "weekdays-9am", label: "Weekdays at 09:00", expression: "0 9 * * 1-5" },
  { id: "weekday-daytime", label: "Weekdays, every hour 09–17", expression: "0 9-17 * * MON-FRI" },
  { id: "monthly-first", label: "1st of each month at 06:30", expression: "30 6 1 * *" },
  { id: "quarterly", label: "Quarter start at midnight", expression: "0 0 1 1,4,7,10 *" },
  { id: "feb29", label: "Leap day at midnight", expression: "0 0 29 2 *" },
  { id: "every-10s", label: "6-field: every 10 seconds", expression: "*/10 * * * * *" },
  { id: "alias-daily", label: "Alias: @daily", expression: "@daily" },
];

function fail<T>(error: string): T {
  return { cron: null, error } as T;
}

function parseValue(token: string, def: (typeof FIELD_DEFS)[number]): { value: number | null; error: string | null } {
  if (/^\d+$/.test(token)) {
    const value = Number(token);
    return { value, error: null };
  }
  const upper = token.toUpperCase();
  if (def.names && upper in def.names) return { value: def.names[upper]!, error: null };
  return { value: null, error: `"${token}" isn't a number${def.names ? " or known name" : ""} for ${def.label.toLowerCase()}.` };
}

function expandField(raw: string, def: (typeof FIELD_DEFS)[number]): { spec: CronFieldSpec | null; error: string | null } {
  const text = raw.trim();
  if (text.length === 0) return { spec: null, error: `The ${def.label.toLowerCase()} field is empty — use * to allow every value.` };
  const star = text === "*";
  const values = new Set<number>();
  for (const part of text.split(",")) {
    const piece = part.trim();
    if (piece.length === 0) return { spec: null, error: `There's an empty item in the ${def.label.toLowerCase()} list "${text}".` };
    const [rangePart, stepPart, extra] = piece.split("/");
    if (extra !== undefined) return { spec: null, error: `"${piece}" has more than one / in the ${def.label.toLowerCase()} field.` };
    let step = 1;
    if (stepPart !== undefined) {
      if (!/^\d+$/.test(stepPart) || Number(stepPart) < 1) {
        return { spec: null, error: `The step in "${piece}" must be a positive whole number.` };
      }
      step = Number(stepPart);
    }
    let from: number;
    let to: number;
    if (rangePart === "*" || rangePart === "?") {
      from = def.min;
      to = def.max;
    } else if (rangePart!.includes("-")) {
      const [startText, endText, more] = rangePart!.split("-");
      if (more !== undefined) return { spec: null, error: `"${piece}" has more than one - in the ${def.label.toLowerCase()} field.` };
      const start = parseValue(startText ?? "", def);
      const end = parseValue(endText ?? "", def);
      if (start.error || end.error || start.value === null || end.value === null) {
        return { spec: null, error: start.error ?? end.error ?? `Couldn't read the range "${piece}".` };
      }
      from = start.value;
      to = end.value;
      if (from > to) return { spec: null, error: `The range "${piece}" counts backwards (${from} to ${to}); put the smaller value first.` };
    } else {
      const single = parseValue(rangePart ?? "", def);
      if (single.error || single.value === null) return { spec: null, error: single.error ?? `Couldn't read "${piece}".` };
      if (stepPart !== undefined) {
        from = single.value;
        to = def.max;
      } else {
        from = single.value;
        to = single.value;
      }
    }
    if (from < def.min || to > def.max) {
      return { spec: null, error: `${def.label} values must be between ${def.min} and ${def.max}${def.id === "dow" ? " (0 and 7 both mean Sunday)" : ""}; "${piece}" is outside that range.` };
    }
    for (let value = from; value <= to; value += step) values.add(def.id === "dow" && value === 7 ? 0 : value);
  }
  if (values.size === 0) return { spec: null, error: `The ${def.label.toLowerCase()} field "${text}" doesn't match any value.` };
  const sorted = [...values].sort((a, b) => a - b);
  const full = sorted.length === def.max - def.min + 1 || (def.id === "dow" && sorted.length === 7);
  let parsedValues: number[] | null;
  if (star && stepPartAbsent(text)) parsedValues = null;
  else if (full && /^(\*|0-7|\d+-\d+)$/.test(text) && stepPartAbsent(text)) parsedValues = null;
  else if (full && text.includes("/") && text.startsWith("*")) parsedValues = null;
  else parsedValues = sorted;
  return {
    spec: { id: def.id, label: def.label, min: def.min, max: def.max, names: def.names, wildcard: parsedValues === null, values: parsedValues, text },
    error: null,
  };
}

function stepPartAbsent(text: string): boolean {
  return !text.includes("/");
}

function pad(value: number): string {
  return value.toString().padStart(2, "0");
}

const WEEKDAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_LABELS = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function listText(values: number[]): string {
  return values.join(", ");
}

function fieldExplanation(spec: CronFieldSpec): string {
  const label = spec.label.toLowerCase();
  if (spec.values === null) return spec.text === "*" || spec.text === "?" ? `Every ${label}.` : `Every ${label} (the full range).`;
  const values = spec.values;
  if (values.length === 1) {
    const value = values[0]!;
    if (spec.id === "month") return `${MONTH_LABELS[value]} only.`;
    if (spec.id === "dow") return `${WEEKDAY_LABELS[value]} only.`;
    if (spec.id === "dom") return `On day ${value} of the month.`;
    if (spec.id === "hour") return `At ${pad(value)}:00 hour.`;
    return `At ${label} ${pad(value)}.`;
  }
  // Detect simple arithmetic progressions to explain steps naturally.
  const step = values.length > 1 ? values[1]! - values[0]! : 0;
  const arithmetic = step > 0 && values.every((value, index) => index === 0 || value - values[index - 1]! === step);
  const nameList = spec.id === "month" ? values.map((value) => MONTH_LABELS[value]).join(", ") : spec.id === "dow" ? values.map((value) => WEEKDAY_SHORT[value]).join(", ") : "";
  if (arithmetic && step > 1) {
    if (spec.id === "month") return `Every ${step} months (${nameList}).`;
    if (spec.id === "dow") return `On ${nameList}.`;
    return `Every ${step} ${label}s, starting at ${values[0]} (${listText(values)}).`;
  }
  if (spec.id === "month") return `In ${nameList}.`;
  if (spec.id === "dow") return `On ${nameList}.`;
  if (spec.id === "dom") return `On days ${listText(values)} of the month.`;
  return `At ${label}s ${listText(values)}.`;
}

function timeOfDayPhrase(second: number[] | null, minute: number[] | null, hour: number[] | null, hasSeconds: boolean): string {
  if (hasSeconds) {
    if (hour !== null && minute !== null) {
      const hourText = hour.length === 1 ? pad(hour[0]!) : listText(hour);
      const minuteText = minute.length === 1 ? pad(minute[0]!) : listText(minute);
      if (second !== null && second.length === 1) return `At ${hourText}:${minuteText}:${pad(second[0]!)}`;
      return second === null ? `Every second during ${hourText}:${minuteText}` : `At seconds ${listText(second)} during ${hourText}:${minuteText}`;
    }
    if (hour === null && minute === null) {
      if (second === null) return "Every second";
      if (second.length === 1) return `At second ${pad(second[0]!)} of every minute`;
      return `At seconds ${listText(second)} of every minute`;
    }
    if (hour === null && minute !== null) {
      const minuteText = minute.length === 1 ? `minute ${pad(minute[0]!)}` : `minutes ${listText(minute)}`;
      if (second === null) return `Every second during ${minuteText} of every hour`;
      if (second.length === 1) return `At ${pad(second[0]!)} seconds past ${minuteText} of every hour`;
      return `At seconds ${listText(second)} past ${minuteText} of every hour`;
    }
    // Hour fixed, minute wildcard.
    const hourText = hour!.length === 1 ? `hour ${pad(hour![0]!)}` : `hours ${listText(hour!)}`;
    if (second === null) return `Every second during ${hourText}`;
    if (second.length === 1) return `At ${pad(second[0]!)} seconds past every minute during ${hourText}`;
    return `At seconds ${listText(second)} of every minute during ${hourText}`;
  }
  if (hour === null && minute === null) return "Every minute";
  if (hour === null) return minute!.length === 1 ? `At minute ${minute![0]!} past every hour` : `At minutes ${listText(minute!)} past every hour`;
  if (minute === null) return `Every minute during ${hour.length === 1 ? `hour ${hour[0]!}` : `hours ${listText(hour)}`}`;
  if (hour.length === 1 && minute.length === 1) return `At ${pad(hour[0]!)}:${pad(minute[0]!)}`;
  return `At minute${minute.length === 1 ? "" : "s"} ${listText(minute)} past hour${hour.length === 1 ? "" : "s"} ${listText(hour)}`;
}

function buildDescription(fields: Record<CronFieldId, CronFieldSpec>, hasSeconds: boolean): string {
  const second = fields.second.values;
  const minute = fields.minute.values;
  const hour = fields.hour.values;
  const dom = fields.dom.values;
  const month = fields.month.values;
  const dow = fields.dow.values;

  let sentence = timeOfDayPhrase(hasSeconds ? second : [0], minute, hour, hasSeconds);

  // Day-of-month / day-of-week.
  const domRestricted = dom !== null;
  const dowRestricted = dow !== null;
  if (domRestricted && dowRestricted) {
    sentence += ` on day-of-month ${listText(dom!)} or on ${dow!.map((value) => WEEKDAY_SHORT[value]).join(", ")}`;
  } else if (domRestricted) {
    sentence += ` on day-of-month ${listText(dom!)}`;
  } else if (dowRestricted) {
    sentence += ` on ${dow!.length === 1 ? WEEKDAY_LABELS[dow![0]!] : dow!.map((value) => WEEKDAY_SHORT[value]).join(", ")}`;
  } else if (month === null) {
    sentence += " every day";
  }
  if (month !== null) sentence += ` in ${month.map((value) => MONTH_LABELS[value]).join(", ")}`;
  if (!sentence.endsWith(".")) sentence += ".";
  return sentence;
}

/** Parse a cron expression into field sets, explanations and a sentence. */
export function parseCron(input: string): CronParseResult {
  const trimmed = input.trim().replace(/\s+/g, " ");
  if (trimmed.length === 0) return fail("Type a cron expression, or pick a preset.");
  const alias = ALIASES[trimmed.toLowerCase()];
  const expression = alias ?? trimmed;
  const tokens = expression.split(" ");
  if (tokens.length !== 5 && tokens.length !== 6) {
    return fail(
      tokens.length < 5
        ? `Cron needs 5 fields (minute hour day month weekday${" or 6 with seconds first"}) — found ${tokens.length}.`
        : `Cron needs 5 fields (minute hour day month weekday) or 6 with seconds first — found ${tokens.length}.`,
    );
  }
  const hasSeconds = tokens.length === 6;
  const defs = hasSeconds ? FIELD_DEFS : FIELD_DEFS.slice(1);
  const specs = {} as Record<CronFieldId, CronFieldSpec>;
  for (let index = 0; index < defs.length; index += 1) {
    const def = defs[index]!;
    const result = expandField(tokens[index]!, def);
    if (result.error || !result.spec) return fail(result.error ?? `Couldn't read the ${def.label.toLowerCase()} field.`);
    specs[def.id] = result.spec;
  }
  if (!hasSeconds) specs.second = { id: "second", label: "Second", min: 0, max: 59, wildcard: true, values: null, text: "0" };
  const fields = specs;
  const domRestricted = fields.dom.values !== null;
  const dowRestricted = fields.dow.values !== null;
  const fieldNotes = defs.map((def) => ({ id: def.id, label: def.label, raw: tokens[defs.indexOf(def)]!, explanation: fieldExplanation(fields[def.id]) }));
  return {
    cron: {
      source: trimmed,
      hasSeconds,
      fields,
      description: buildDescription(fields, hasSeconds),
      fieldNotes,
      domRestricted,
      dowRestricted,
    },
    error: null,
  };
}

function matches(values: number[] | null, value: number): boolean {
  return values === null || values.includes(value);
}

function dayMatches(cron: ParsedCron, date: Date): boolean {
  const month = date.getMonth() + 1;
  if (!matches(cron.fields.month.values, month)) return false;
  const dom = date.getDate();
  const dow = date.getDay();
  const domOk = matches(cron.fields.dom.values, dom);
  const dowOk = matches(cron.fields.dow.values, dow);
  if (cron.domRestricted && cron.dowRestricted) return domOk || dowOk; // Vixie cron OR semantics
  if (cron.domRestricted) return domOk;
  if (cron.dowRestricted) return dowOk;
  return true;
}

export interface CronRun {
  date: Date;
  /** Local-time formatted string like "Mon, 4 Jan 2027 09:00". */
  label: string;
  /** Milliseconds from the reference date. */
  inMs: number;
}

export function formatCronDate(date: Date, includeSeconds = false): string {
  const seconds = includeSeconds || date.getSeconds() !== 0 || date.getMilliseconds() !== 0 ? `:${pad(date.getSeconds())}` : "";
  return `${WEEKDAY_SHORT[date.getDay()]}, ${date.getDate()} ${MONTH_LABELS[date.getMonth() + 1]!.slice(0, 3)} ${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}${seconds}`;
}

const MAX_SEARCH_DAYS = 366 * 8;

/**
 * Compute up to `count` upcoming fire times in local time after `from`.
 * Iterates day by day, then hours/minutes/seconds, so sparse schedules such as
 * leap-day crons are still fast. Returns an empty array for impossible dates
 * (e.g. 31 February) within the search window.
 */
export function nextCronRuns(cron: ParsedCron, from: Date, count = 5): CronRun[] {
  const runs: CronRun[] = [];
  if (count <= 0) return runs;
  const fields = cron.fields;
  const secondValues = cron.hasSeconds ? fields.second.values ?? range(0, 59) : [0];
  const minuteValues = fields.minute.values ?? range(0, 59);
  const hourValues = fields.hour.values ?? range(0, 23);
  const start = new Date(from.getTime());
  // Start at the next whole second/minute strictly after `from` (or at from if it lands exactly and has no seconds precision).
  start.setMilliseconds(0);
  if (!cron.hasSeconds) {
    start.setSeconds(0, 0);
    start.setMinutes(start.getMinutes() + 1);
  }
  const day = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  for (let offset = 0; offset < MAX_SEARCH_DAYS && runs.length < count; offset += 1) {
    const candidateDay = new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset);
    if (!dayMatches(cron, candidateDay)) continue;
    for (const hour of hourValues) {
      for (const minute of minuteValues) {
        for (const second of secondValues) {
          const candidate = new Date(candidateDay.getFullYear(), candidateDay.getMonth(), candidateDay.getDate(), hour, minute, second, 0);
          // DST spring-forward can normalise a non-existent local time to another hour; require the fields still match.
          if (candidate.getHours() !== hour || candidate.getMinutes() !== minute || candidate.getSeconds() !== second) continue;
          if (candidate.getTime() <= from.getTime()) continue;
          if (candidate.getTime() < start.getTime()) continue;
          runs.push({ date: candidate, label: formatCronDate(candidate, cron.hasSeconds), inMs: candidate.getTime() - from.getTime() });
          if (runs.length >= count) return runs;
        }
      }
    }
  }
  return runs;
}

function range(from: number, to: number): number[] {
  const out: number[] = [];
  for (let value = from; value <= to; value += 1) out.push(value);
  return out;
}

/** Human-friendly "in 2 days 3 hours" duration from milliseconds. */
export function describeDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} day${days === 1 ? "" : "s"}`);
  if (hours > 0) parts.push(`${hours} hour${hours === 1 ? "" : "s"}`);
  if (minutes > 0 && days === 0) parts.push(`${minutes} minute${minutes === 1 ? "" : "s"}`);
  if (seconds > 0 && days === 0 && hours === 0) parts.push(`${seconds} second${seconds === 1 ? "" : "s"}`);
  if (parts.length === 0) return "less than a second";
  return `in ${parts.slice(0, 2).join(" ")}`;
}
