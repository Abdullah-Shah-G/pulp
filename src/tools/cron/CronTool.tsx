import { useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, CheckCircle2, Clock, Sparkles } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolFrame from "../../components/ToolFrame";
import { CRON_PRESETS, describeDuration, nextCronRuns, parseCron } from "../../lib/cron";
import { getTool } from "../registry";

const meta = getTool("cron-explainer")!;

const DEFAULT_EXPRESSION = "*/15 9-17 * * MON-FRI";

export function CronTool() {
  const [expression, setExpression] = useState(DEFAULT_EXPRESSION);
  const [presetId, setPresetId] = useState("");
  const [now] = useState(() => new Date());

  const parsed = useMemo(() => parseCron(expression), [expression]);
  const runs = useMemo(() => (parsed.cron ? nextCronRuns(parsed.cron, now, 8) : []), [now, parsed.cron]);
  const copyJson = () =>
    JSON.stringify(
      {
        expression: parsed.cron?.source ?? expression,
        hasSeconds: parsed.cron?.hasSeconds ?? false,
        description: parsed.cron?.description ?? null,
        fields: parsed.cron?.fieldNotes ?? [],
        nextRuns: runs.map((run) => ({ at: run.date.toISOString(), local: run.label })),
      },
      null,
      2,
    );

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.08fr)_minmax(310px,0.92fr)]">
        <div className="flex flex-col gap-4">
          <section className="panel overflow-hidden" aria-label="Cron expression">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                  <CalendarClock size={15} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="field-label">Cron expression</p>
                  <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                    5 fields (min hour day month weekday) · 6 fields with seconds first · @aliases
                  </p>
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-[2px] border px-2 py-1 font-mono text-[10px] uppercase tracking-[0.08em] ${
                  parsed.error ? "border-flame/50 bg-flame/10 text-flame" : "border-mint/40 bg-mint/10 text-mint"
                }`}
                data-testid="cron-status"
              >
                {parsed.error ? "Invalid" : parsed.cron?.hasSeconds ? "Valid · seconds" : "Valid"}
              </span>
            </div>
            <div className="flex flex-col gap-3 p-4">
              <input
                type="text"
                value={expression}
                onChange={(event) => {
                  setExpression(event.target.value);
                  setPresetId("");
                }}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                aria-label="Cron expression"
                placeholder="*/15 9-17 * * MON-FRI"
                className={`input-dark w-full font-mono text-[15px] ${parsed.error ? "border-flame" : ""}`}
                data-testid="cron-input"
              />

              {parsed.error ? (
                <Notice tone="error">
                  <p className="flex items-start gap-2 text-[12.5px] leading-relaxed">
                    <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <span data-testid="cron-error">{parsed.error}</span>
                  </p>
                </Notice>
              ) : (
                parsed.cron && (
                  <div className="rounded-[3px] border border-mint/35 bg-mint/5 px-3 py-3" data-testid="cron-description-box">
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">In plain English</p>
                    <p className="mt-1 text-[14px] leading-relaxed text-paper" data-testid="cron-description">
                      {parsed.cron.description}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <CopyButton text={parsed.cron.description} label="Copy sentence" className="btn btn-ghost px-2 py-1 text-[11px]" />
                      <CopyButton text={copyJson()} label="Copy JSON" className="btn btn-ghost px-2 py-1 text-[11px]" />
                    </div>
                  </div>
                )
              )}

              <div>
                <p className="field-label">Field breakdown</p>
                {parsed.cron ? (
                  <div className="mt-2 grid gap-2" data-testid="cron-fields">
                    {parsed.cron.fieldNotes.map((note) => (
                      <div key={note.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-[3px] border border-rule bg-ink-2/40 px-3 py-2" data-testid={`cron-field-${note.id}`}>
                        <span className="w-24 shrink-0 font-mono text-[9.5px] uppercase tracking-[0.1em] text-mute">{note.label}</span>
                        <code className="rounded-[2px] border border-rule bg-[#050807] px-1.5 py-0.5 font-mono text-[11.5px] text-mint">{note.raw}</code>
                        <span className="min-w-0 flex-1 text-[12px] leading-snug text-paper-dim">{note.explanation}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-[12px] text-mute">Each of the fields is explained here once the expression is valid.</p>
                )}
              </div>

              <Notice tone="info">
                <p className="font-medium">How the fields are read</p>
                <p className="mt-1 text-paper-dim">
                  <span className="font-mono text-[11.5px] text-paper">minute hour day-of-month month day-of-week</span>, or six fields with{" "}
                  <span className="font-mono text-[11.5px] text-paper">second</span> first. Use <span className="font-mono text-[11.5px] text-paper">*</span>{" "}
                  for every value, <span className="font-mono text-[11.5px] text-paper">a-b</span> for a range, <span className="font-mono text-[11.5px] text-paper">a,b,c</span>{" "}
                  for a list, and <span className="font-mono text-[11.5px] text-paper">*/n</span> for every nth value. Month names (JAN–DEC) and
                  weekday names (SUN–SAT) work too; 0 and 7 both mean Sunday. When both day-of-month and weekday are restricted, the schedule
                  fires when <em>either</em> matches (classic Vixie cron behaviour).
                </p>
              </Notice>
            </div>
          </section>
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="Presets">
            <div className="flex items-center gap-2">
              <Sparkles size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Presets</p>
            </div>
            <div className="mt-3 flex flex-col gap-1.5" role="group" aria-label="Cron presets">
              {CRON_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={presetId === preset.id}
                  onClick={() => {
                    setPresetId(preset.id);
                    setExpression(preset.expression);
                  }}
                  data-testid={`cron-preset-${preset.id}`}
                  className={`flex items-center justify-between gap-2 rounded-[3px] border px-3 py-2 text-left transition ${
                    presetId === preset.id ? "border-flame bg-flame/10" : "border-rule bg-ink-2/50 hover:border-mute"
                  }`}
                >
                  <span className="text-[12px] font-medium text-paper">{preset.label}</span>
                  <code className="shrink-0 font-mono text-[10.5px] text-mint">{preset.expression}</code>
                </button>
              ))}
            </div>
          </section>

          <section className="panel p-4 sm:p-5" aria-label="Next runs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock size={15} className="text-flame" aria-hidden="true" />
                <p className="field-label">Next 8 runs</p>
              </div>
              <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-mute">local time · from {now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
            </div>
            {parsed.cron ? (
              runs.length > 0 ? (
                <ol className="mt-3 flex flex-col gap-1.5" data-testid="cron-runs">
                  {runs.map((run, index) => (
                    <li key={run.date.getTime()} className="flex items-baseline justify-between gap-2 rounded-[3px] border border-rule bg-ink-2/40 px-3 py-2" data-testid={`cron-run-${index}`}>
                      <span className="font-mono text-[12px] text-paper">{run.label}</span>
                      <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.06em] text-mute">{describeDuration(run.inMs)}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="mt-3 rounded-[3px] border border-amber/40 bg-amber/10 px-3 py-2.5 text-[12px] leading-relaxed text-amber" data-testid="cron-no-runs">
                  This expression is valid but never fires within the next 8 years — for example 31 February doesn&apos;t exist in any month.
                </p>
              )
            ) : (
              <p className="mt-3 text-[12.5px] text-mute">Fix the expression to see its upcoming fire times.</p>
            )}
            <p className="mt-3 text-[11.5px] leading-relaxed text-mute">
              Times are calculated in this device&apos;s local time zone with daylight-saving transitions taken into account; a server running
              in UTC may fire at a different local hour. Durations are measured from the moment this page loaded.
            </p>
          </section>

          <section className="panel p-4 sm:p-5" aria-label="Cron syntax">
            <p className="field-label">Field ranges</p>
            <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[12px]">
              {[
                ["second", "0–59 (6-field only)"],
                ["minute", "0–59"],
                ["hour", "0–23"],
                ["day of month", "1–31"],
                ["month", "1–12 or JAN–DEC"],
                ["day of week", "0–7 or SUN–SAT (0, 7 = Sunday)"],
              ].map(([field, range]) => (
                <div key={field} className="contents">
                  <dt className="whitespace-nowrap font-mono text-[11px] text-mint">{field}</dt>
                  <dd className="leading-snug text-paper-dim">{range}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 inline-flex items-center gap-1.5 text-[11.5px] text-paper-dim">
              <CheckCircle2 size={12} className="text-mint" aria-hidden="true" /> @hourly @daily @weekly @monthly @yearly are supported.
            </p>
          </section>

          <Notice tone="warn">
            <p className="font-medium">Honest notes</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
              <li>This explains standard cron and Quartz-style 6-field schedules with seconds first; it doesn&apos;t know your scheduler&apos;s quirks (e.g. AWS EventBridge or GitHub Actions cron use UTC and may have minimum intervals or disabled schedules).</li>
              <li>Day names and month names are matched case-insensitively; the special strings <code className="font-mono text-[11px]">@reboot</code> and <code className="font-mono text-[11px]">? </code> only work in some schedulers and aren&apos;t expanded here beyond treating ? as *.</li>
              <li>Next-run previews search up to 8 years ahead in local time.</li>
            </ul>
          </Notice>
        </aside>
      </div>
    </ToolFrame>
  );
}

export default CronTool;
