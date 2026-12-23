import { useEffect, useMemo, useState } from "react";
import { CalendarClock, Clock, Timer } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolFrame from "../../components/ToolFrame";
import {
  describeTimestamp,
  formatLocalDateTime,
  formatRelative,
  isoUtc,
  localZoneLabel,
  parseLocalInput,
  parseTimestampInput,
  toLocalInputValue,
  unixSeconds,
} from "../../lib/timestamp";
import { getTool } from "../registry";

const meta = getTool("timestamp-converter")!;

function ResultRow({ label, value }: { label: string; value: string }) {
  return (
    <li className="flex items-center justify-between gap-3 px-4 py-2.5">
      <div className="min-w-0">
        <p className="font-mono text-[9.5px] uppercase tracking-[0.13em] text-mute">{label}</p>
        <p className="mt-0.5 break-all font-mono text-[12.5px] leading-relaxed text-paper">{value}</p>
      </div>
      <CopyButton text={value} label="Copy" className="btn btn-ghost shrink-0 px-2 py-1 text-[11px]" />
    </li>
  );
}

function PickedDateRows({ date, nowMs }: { date: Date; nowMs: number }) {
  const pickedMs = date.getTime();
  return (
    <>
      <div className="mx-4 rounded-[4px] border border-rule bg-[#070a09] p-4 sm:mx-5">
        <p className="field-label">Unix seconds</p>
        <p className="mt-2 break-all font-mono text-[clamp(1.75rem,5vw,2.6rem)] font-medium leading-none tabular-nums text-flame">
          {unixSeconds(pickedMs)}
        </p>
        <p className="mt-3 font-mono text-[11px] leading-relaxed text-mute">
          {formatLocalDateTime(date)} · {localZoneLabel(date)}
        </p>
      </div>

      <ul className="mt-4 divide-y divide-rule-soft border-t border-rule-soft">
        <ResultRow label="Unix seconds" value={unixSeconds(pickedMs)} />
        <ResultRow label="Unix milliseconds" value={String(pickedMs)} />
        <ResultRow label="ISO 8601 · UTC" value={date.toISOString()} />
        <ResultRow label="UTC string" value={date.toUTCString()} />
        <ResultRow label="Relative to now" value={formatRelative(pickedMs, nowMs)} />
      </ul>
    </>
  );
}

export default function TimestampTool() {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [tsInput, setTsInput] = useState(() => String(Math.floor(Date.now() / 1000)));
  const [dateInput, setDateInput] = useState(() => toLocalInputValue(new Date()));

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const parsed = useMemo(() => {
    if (tsInput.trim().length === 0) return { kind: "empty" as const };
    try {
      return { kind: "ok" as const, value: parseTimestampInput(tsInput) };
    } catch (caught) {
      return { kind: "error" as const, message: caught instanceof Error ? caught.message : "Couldn't read that date." };
    }
  }, [tsInput]);

  const pickedDate = useMemo(() => parseLocalInput(dateInput), [dateInput]);

  const applyNowSeconds = () => setTsInput(String(Math.floor(Date.now() / 1000)));
  const applyNowDate = () => {
    const now = new Date();
    setDateInput(toLocalInputValue(now));
    setNowMs(now.getTime());
  };

  const breakdown = parsed.kind === "ok" ? describeTimestamp(parsed.value.epochMs, nowMs) : null;
  const localString = parsed.kind === "ok" ? formatLocalDateTime(parsed.value.date) : "";
  const localZone = parsed.kind === "ok" ? localZoneLabel(parsed.value.date) : "";

  return (
    <ToolFrame meta={meta}>
      <div className="flex flex-col gap-5">
        <section className="panel flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3" aria-label="Current time">
          <div className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
              <Clock size={15} aria-hidden="true" />
            </span>
            <div>
              <p className="field-label">Right now</p>
              <p className="mt-0.5 font-mono text-[11px] uppercase tracking-[0.1em] text-mute">
                {new Date(nowMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })} ·{" "}
                {localZoneLabel(new Date(nowMs))}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-[12px] tabular-nums text-paper-dim">
            <span>
              <span className="text-mute">Unix s </span>
              {unixSeconds(nowMs)}
            </span>
            <span className="hidden sm:inline">
              <span className="text-mute">Unix ms </span>
              {nowMs}
            </span>
            <span className="hidden md:inline">
              <span className="text-mute">UTC </span>
              {isoUtc(nowMs)}
            </span>
          </div>
        </section>

        <div className="grid gap-5 lg:grid-cols-2">
          <section className="panel flex flex-col overflow-hidden" aria-label="Timestamp to date">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-3">
              <div className="flex items-center gap-2">
                <Timer size={15} className="text-flame" aria-hidden="true" />
                <p className="field-label">Timestamp → date</p>
              </div>
              <button type="button" className="btn btn-secondary px-2.5 py-1.5 text-[12px]" onClick={applyNowSeconds}>
                Use now
              </button>
            </div>

            <div className="p-4 sm:p-5">
              <label htmlFor="ts-input" className="text-[12px] text-paper-dim">
                Unix timestamp or date text
              </label>
              <input
                id="ts-input"
                type="text"
                value={tsInput}
                onChange={(event) => setTsInput(event.target.value)}
                placeholder="1700000000 or 2024-03-01T12:00:00Z"
                spellCheck={false}
                autoComplete="off"
                className="input-dark mt-1.5 font-mono text-[14px]"
              />
              <p className="hint">
                Seconds (10 digits), milliseconds (13 digits), decimals like <code>1700000000.5</code>, ISO 8601 strings or
                readable dates like <code>2024-03-01 12:00</code>.
              </p>
            </div>

            {parsed.kind === "empty" && (
              <div className="flex flex-1 items-center justify-center px-6 pb-10 pt-4 text-center text-[13.5px] text-mute">
                Paste a timestamp above, or press “Use now”.
              </div>
            )}

            {parsed.kind === "error" && (
              <div className="px-4 pb-5 sm:px-5">
                <Notice tone="error">{parsed.message}</Notice>
              </div>
            )}

            {parsed.kind === "ok" && breakdown && (
              <>
                <div className="mx-4 rounded-[4px] border border-rule bg-[#070a09] p-4 sm:mx-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="tag tag-mint">Read as {parsed.value.label}</span>
                    <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">{localZone}</span>
                  </div>
                  <p className="mt-3 break-words font-display text-[clamp(1.35rem,3.2vw,1.9rem)] font-bold leading-tight tracking-[-0.02em] text-paper">
                    {localString}
                  </p>
                  <p className="mt-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-mute">
                    {breakdown.dayOfWeek} · ISO week {breakdown.weekNumber} · {breakdown.relative}
                  </p>
                </div>

                <ul className="mt-4 divide-y divide-rule-soft border-t border-rule-soft">
                  <ResultRow label="Unix seconds" value={breakdown.epochSeconds} />
                  <ResultRow label="Unix milliseconds" value={String(breakdown.epochMs)} />
                  <ResultRow label="ISO 8601 · UTC" value={breakdown.isoUtc} />
                  <ResultRow label="UTC string" value={parsed.value.date.toUTCString()} />
                  <ResultRow label="Relative to now" value={breakdown.relative} />
                </ul>
              </>
            )}
          </section>

          <section className="panel flex flex-col overflow-hidden" aria-label="Date to timestamp">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-3">
              <div className="flex items-center gap-2">
                <CalendarClock size={15} className="text-flame" aria-hidden="true" />
                <p className="field-label">Date → timestamp</p>
              </div>
              <button type="button" className="btn btn-secondary px-2.5 py-1.5 text-[12px]" onClick={applyNowDate}>
                Use now
              </button>
            </div>

            <div className="p-4 sm:p-5">
              <label htmlFor="ts-date" className="text-[12px] text-paper-dim">
                Local date &amp; time ({localZoneLabel(new Date())})
              </label>
              <input
                id="ts-date"
                type="datetime-local"
                step={1}
                value={dateInput}
                onChange={(event) => setDateInput(event.target.value)}
                className="input-dark mt-1.5 font-mono text-[14px] [color-scheme:dark]"
              />
              <p className="hint">
                The picker uses this device&apos;s time zone. To convert a UTC or ISO date with an explicit zone, type it
                in the panel on the left instead.
              </p>
            </div>

            {pickedDate === null ? (
              <div className="flex flex-1 items-center justify-center px-6 pb-10 pt-4 text-center text-[13.5px] text-mute">
                Pick a date and time above to see its Unix timestamps.
              </div>
            ) : (
              <PickedDateRows date={pickedDate} nowMs={nowMs} />
            )}
          </section>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Notice tone="info">
            <p className="font-medium">How numbers are read</p>
            <p className="mt-1 text-paper-dim">
              Plain integers with 11 or more digits (like 1700000000000) are treated as milliseconds; shorter ones are
              seconds. Decimals are always seconds with sub-second precision. Negative values are dates before 1970.
            </p>
          </Notice>
          <Notice tone="warn">
            <p className="font-medium">Time zones matter</p>
            <p className="mt-1 text-paper-dim">
              A Unix timestamp is the same instant everywhere. ISO strings ending in <code>Z</code> are UTC; strings
              without a zone, and the date picker, use your device&apos;s local time ({localZoneLabel(new Date())} right
              now). Dates outside roughly years 1000–9999 may show as Invalid Date in some browsers.
            </p>
          </Notice>
        </div>
      </div>
    </ToolFrame>
  );
}
