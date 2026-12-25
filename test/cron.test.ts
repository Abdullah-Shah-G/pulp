import { describe, expect, it } from "vitest";
import { CRON_PRESETS, describeDuration, formatCronDate, nextCronRuns, parseCron } from "../src/lib/cron";

function labels(expression: string, from: Date, count = 5): string[] {
  const { cron, error } = parseCron(expression);
  expect(error, expression).toBeNull();
  return nextCronRuns(cron!, from, count).map((run) => run.label);
}

describe("parseCron — structure and errors", () => {
  it("parses a 5-field expression with wildcards, numbers, ranges, lists and steps", () => {
    const { cron, error } = parseCron("*/15 9-17 * * 1-5");
    expect(error).toBeNull();
    expect(cron!.hasSeconds).toBe(false);
    expect(cron!.fields.minute.values).toEqual([0, 15, 30, 45]);
    expect(cron!.fields.hour.values).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17]);
    expect(cron!.fields.dom.values).toBeNull();
    expect(cron!.fields.month.values).toBeNull();
    expect(cron!.fields.dow.values).toEqual([1, 2, 3, 4, 5]);
    expect(cron!.description).toBe("At minutes 0, 15, 30, 45 past hours 9, 10, 11, 12, 13, 14, 15, 16, 17 on Mon, Tue, Wed, Thu, Fri.");
  });

  it("parses 6-field expressions with seconds first", () => {
    const { cron, error } = parseCron("*/10 * * * * *");
    expect(error).toBeNull();
    expect(cron!.hasSeconds).toBe(true);
    expect(cron!.fields.second.values).toEqual([0, 10, 20, 30, 40, 50]);
    expect(cron!.description).toBe("At seconds 0, 10, 20, 30, 40, 50 of every minute every day.");
  });

  it("supports month and weekday names, 7 as Sunday, and aliases", () => {
    const named = parseCron("0 9 * JAN-MAR MON-FRI").cron!;
    expect(named.fields.month.values).toEqual([1, 2, 3]);
    expect(named.fields.dow.values).toEqual([1, 2, 3, 4, 5]);
    expect(parseCron("0 0 * * 7").cron!.fields.dow.values).toEqual([0]);
    expect(parseCron("@daily").cron!.description).toBe("At 00:00 every day.");
    expect(parseCron("@hourly").cron!.description).toBe("At minute 0 past every hour every day.");
    expect(parseCron("@yearly").cron!.description).toBe("At 00:00 on day-of-month 1 in January.");
  });

  it("normalises whitespace and explains each field", () => {
    const { cron } = parseCron("  0   9  *  *  1-5  ");
    expect(cron!.source).toBe("0 9 * * 1-5");
    expect(cron!.description).toBe("At 09:00 on Mon, Tue, Wed, Thu, Fri.");
    expect(cron!.fieldNotes.map((note) => note.id)).toEqual(["minute", "hour", "dom", "month", "dow"]);
    expect(cron!.fieldNotes[4]!.explanation).toBe("On Mon, Tue, Wed, Thu, Fri.");
    expect(cron!.fieldNotes[0]!.raw).toBe("0");
  });

  it("reports clear errors for bad field counts, ranges, steps and names", () => {
    expect(parseCron("").error).toMatch(/Type a cron expression/i);
    expect(parseCron("* * * *").error).toMatch(/needs 5 fields/i);
    expect(parseCron("* * * * * * *").error).toMatch(/needs 5 fields/i);
    expect(parseCron("60 * * * *").error).toMatch(/between 0 and 59/i);
    expect(parseCron("* 24 * * *").error).toMatch(/between 0 and 23/i);
    expect(parseCron("* * 0 * *").error).toMatch(/between 1 and 31/i);
    expect(parseCron("* * * 13 *").error).toMatch(/between 1 and 12/i);
    expect(parseCron("* * * * 8").error).toMatch(/between 0 and 7/i);
    expect(parseCron("*/0 * * * *").error).toMatch(/positive whole number/i);
    expect(parseCron("5-1 * * * *").error).toMatch(/counts backwards/i);
    expect(parseCron("1,,2 * * * *").error).toMatch(/empty item/i);
    expect(parseCron("* * * FOO *").error).toMatch(/isn't a number or known name/i);
    expect(parseCron("*/1/2 * * * *").error).toMatch(/more than one \//i);
  });
});

describe("parseCron — natural-language descriptions", () => {
  it("describes fixed times, steps, ranges and lists in plain English", () => {
    expect(parseCron("30 6 * * *").cron!.description).toBe("At 06:30 every day.");
    expect(parseCron("0 0 1 * *").cron!.description).toBe("At 00:00 on day-of-month 1.");
    expect(parseCron("0 0 1 1,4,7,10 *").cron!.description).toBe("At 00:00 on day-of-month 1 in January, April, July, October.");
    expect(parseCron("* * * * 0").cron!.description).toBe("Every minute on Sunday.");
    expect(parseCron("0 9-17 * * MON-FRI").cron!.description).toBe("At minute 0 past hours 9, 10, 11, 12, 13, 14, 15, 16, 17 on Mon, Tue, Wed, Thu, Fri.");
    expect(parseCron("*/5 * * * *").cron!.description).toBe("At minutes 0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55 past every hour every day.");
    expect(parseCron("15 3 * * 0,6").cron!.description).toBe("At 03:15 on Sun, Sat.");
    expect(parseCron("0 0 1,15 * *").cron!.description).toBe("At 00:00 on day-of-month 1, 15.");
  });

  it("uses OR wording when both day-of-month and day-of-week are restricted", () => {
    const { cron } = parseCron("0 0 13 * 5");
    expect(cron!.domRestricted).toBe(true);
    expect(cron!.dowRestricted).toBe(true);
    expect(cron!.description).toBe("At 00:00 on day-of-month 13 or on Fri.");
  });

  it("describes 6-field second-level schedules", () => {
    expect(parseCron("0 30 14 * * *").cron!.description).toBe("At 14:30:00 every day.");
    expect(parseCron("* * * * * *").cron!.description).toBe("Every second every day.");
    expect(parseCron("30 * * * * *").cron!.description).toBe("At second 30 of every minute every day.");
    expect(parseCron("0 */5 * * * *").cron!.description).toBe("At 00 seconds past minutes 0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55 of every hour every day.");
  });

  it("every built-in preset parses cleanly and produces a sentence", () => {
    for (const preset of CRON_PRESETS) {
      const { cron, error } = parseCron(preset.expression);
      expect(error, preset.id).toBeNull();
      expect(cron!.description.length, preset.id).toBeGreaterThan(10);
      expect(cron!.description.endsWith("."), preset.id).toBe(true);
    }
  });
});

describe("nextCronRuns", () => {
  const reference = new Date(2026, 0, 2, 10, 7, 30); // Fri 2 Jan 2026 10:07:30 local

  it("finds upcoming every-15-minute times starting at the next quarter hour", () => {
    expect(labels("*/15 * * * *", reference, 4)).toEqual([
      "Fri, 2 Jan 2026 10:15",
      "Fri, 2 Jan 2026 10:30",
      "Fri, 2 Jan 2026 10:45",
      "Fri, 2 Jan 2026 11:00",
    ]);
  });

  it("finds weekday-only schedules and skips the weekend", () => {
    // 2 Jan 2026 is a Friday; next weekday 09:00 is Monday 5 Jan.
    expect(labels("0 9 * * 1-5", new Date(2026, 0, 2, 10, 0, 0), 3)).toEqual([
      "Mon, 5 Jan 2026 09:00",
      "Tue, 6 Jan 2026 09:00",
      "Wed, 7 Jan 2026 09:00",
    ]);
  });

  it("handles monthly and quarterly schedules across year boundaries", () => {
    expect(labels("30 6 1 * *", new Date(2026, 11, 20, 0, 0, 0), 3)).toEqual([
      "Fri, 1 Jan 2027 06:30",
      "Mon, 1 Feb 2027 06:30",
      "Mon, 1 Mar 2027 06:30",
    ]);
    expect(labels("0 0 1 1,4,7,10 *", new Date(2026, 11, 25, 12, 0, 0), 2)).toEqual([
      "Fri, 1 Jan 2027 00:00",
      "Thu, 1 Apr 2027 00:00",
    ]);
  });

  it("finds the next leap day for 29 February", () => {
    expect(labels("0 0 29 2 *", new Date(2026, 0, 1, 0, 0, 0), 2)).toEqual([
      "Tue, 29 Feb 2028 00:00",
      "Sun, 29 Feb 2032 00:00",
    ]);
  });

  it("applies Vixie OR semantics when both day-of-month and day-of-week are set", () => {
    // 13th of the month OR Friday: from Wed 7 Jan 2026, the next is Fri 9 Jan (Friday), then Tue 13 Jan.
    expect(labels("0 0 13 * 5", new Date(2026, 0, 7, 12, 0, 0), 3)).toEqual([
      "Fri, 9 Jan 2026 00:00",
      "Tue, 13 Jan 2026 00:00",
      "Fri, 16 Jan 2026 00:00",
    ]);
  });

  it("supports second-level schedules and excludes the reference instant itself", () => {
    const from = new Date(2026, 0, 2, 10, 7, 30, 500);
    expect(labels("*/10 * * * * *", from, 3)).toEqual([
      "Fri, 2 Jan 2026 10:07:40",
      "Fri, 2 Jan 2026 10:07:50",
      "Fri, 2 Jan 2026 10:08:00",
    ]);
    const exact = new Date(2026, 0, 2, 10, 7, 40, 0);
    expect(labels("*/10 * * * * *", exact, 1)).toEqual(["Fri, 2 Jan 2026 10:07:50"]);
  });

  it("returns no runs for impossible dates like 31 February", () => {
    expect(labels("0 0 31 2 *", reference, 3)).toEqual([]);
  });

  it("reports nice durations and formats dates", () => {
    expect(describeDuration(0)).toBe("less than a second");
    expect(describeDuration(45_000)).toBe("in 45 seconds");
    expect(describeDuration(3 * 60_000)).toBe("in 3 minutes");
    expect(describeDuration(2 * 3600_000 + 5 * 60_000)).toBe("in 2 hours 5 minutes");
    expect(describeDuration(3 * 86400_000 + 4 * 3600_000 + 59_000)).toBe("in 3 days 4 hours");
    expect(describeDuration(-1)).toBe("—");
    expect(formatCronDate(new Date(2026, 11, 25, 9, 5, 0))).toBe("Fri, 25 Dec 2026 09:05");
    expect(formatCronDate(new Date(2026, 11, 25, 9, 5, 7))).toBe("Fri, 25 Dec 2026 09:05:07");
  });
});
