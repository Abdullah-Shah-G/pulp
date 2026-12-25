import { useMemo, useState } from "react";
import { CalendarClock, Clock, Hash, Ruler, Sparkles } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolFrame from "../../components/ToolFrame";
import {
  COMMON_TIMEZONES,
  DATE_PRESETS,
  DATE_TOKENS,
  DEFAULT_NUMBER_OPTIONS,
  formatByteSize,
  formatDate,
  formatNumberValue,
  parseByteSize,
  roundDecimalString,
  tokenReference,
  type NumberFormatOptions,
} from "../../lib/formatters";
import { getTool } from "../registry";

const meta = getTool("formatters")!;

type Tab = "date" | "number" | "round" | "bytes";

const DEFAULT_DATE_PATTERN = "YYYY-MM-DD HH:mm:ss Z";

function toLocalInputValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function browserTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone && COMMON_TIMEZONES.includes(zone) ? zone : zone || "UTC";
  } catch {
    return "UTC";
  }
}

export default function FormattersTool() {
  const [tab, setTab] = useState<Tab>("date");

  // Date formatter
  const [dateInput, setDateInput] = useState(() => toLocalInputValue(new Date()));
  const [dateMode, setDateMode] = useState<"local" | "utc" | "unix">("local");
  const [unixInput, setUnixInput] = useState(() => String(Math.floor(Date.now() / 1000)));
  const [pattern, setPattern] = useState(DEFAULT_DATE_PATTERN);
  const [patternPreset, setPatternPreset] = useState("");
  const [timeZone, setTimeZone] = useState("UTC");

  // Number formatter
  const [numberInput, setNumberInput] = useState("1234567.891");
  const [numberOptions, setNumberOptions] = useState<NumberFormatOptions>({ ...DEFAULT_NUMBER_OPTIONS, locale: "en-GB" });
  const [expanded, setExpanded] = useState(false);

  // Rounding
  const [roundInput, setRoundInput] = useState("3.14159");
  const [roundPlaces, setRoundPlaces] = useState(2);

  // Bytes
  const [byteInput, setByteInput] = useState("1572864");
  const [byteDecimals, setByteDecimals] = useState(2);

  const currentZone = browserTimeZone();

  const referenceDate = useMemo(() => {
    if (dateMode === "utc") return new Date(`${dateInput.length === 16 ? `${dateInput}:00` : dateInput}Z`);
    if (dateMode === "unix") {
      const numeric = Number(unixInput.trim());
      // Treat small numbers as seconds and very large numbers as milliseconds.
      return new Date(numeric >= 1e12 ? numeric : numeric * 1000);
    }
    return new Date(dateInput);
  }, [dateInput, dateMode, unixInput]);

  const formatted = useMemo(() => formatDate(referenceDate, pattern, timeZone), [pattern, referenceDate, timeZone]);
  const tokens = useMemo(() => tokenReference(referenceDate, timeZone), [referenceDate, timeZone]);
  const utcIso = useMemo(() => {
    if (Number.isNaN(referenceDate.getTime())) return "";
    const utc = formatDate(referenceDate, "YYYY-MM-DD[T]HH:mm:ss.SSSZ", "UTC").output;
    return utc.replace("+00:00", "Z");
  }, [referenceDate]);
  const localOutput = useMemo(() => formatDate(referenceDate, "YYYY-MM-DD HH:mm:ss Z", currentZone), [referenceDate, currentZone]);

  const numberOut = useMemo(() => formatNumberValue(numberInput, numberOptions), [numberInput, numberOptions]);
  const rounded = useMemo(() => roundDecimalString(roundInput, roundPlaces), [roundInput, roundPlaces]);
  const byteFallback = useMemo(() => {
    const trimmed = byteInput.trim();
    if (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(trimmed)) return { bytes: Number(trimmed), label: "bytes", error: null as string | null };
    return parseByteSize(trimmed);
  }, [byteInput]);
  const byteOut = useMemo(() => formatByteSize(byteFallback.bytes, byteDecimals), [byteDecimals, byteFallback.bytes]);

  const setNumberOption = <K extends keyof NumberFormatOptions>(key: K, value: NumberFormatOptions[K]) => setNumberOptions((current) => ({ ...current, [key]: value }));

  return (
    <ToolFrame meta={meta}>
      <div className="flex flex-col gap-5">
        <section className="panel p-3 sm:p-4" aria-label="Formatter type">
          <div className="seg grid-cols-2 sm:grid-cols-4" role="group" aria-label="Formatter">
            <button type="button" className="seg-btn px-2 py-2.5" aria-pressed={tab === "date"} onClick={() => setTab("date")} data-testid="fmt-tab-date">
              <CalendarClock size={13} className="mr-1 inline" aria-hidden="true" /> Date &amp; time
            </button>
            <button type="button" className="seg-btn px-2 py-2.5" aria-pressed={tab === "number"} onClick={() => setTab("number")} data-testid="fmt-tab-number">
              <Hash size={13} className="mr-1 inline" aria-hidden="true" /> Number
            </button>
            <button type="button" className="seg-btn px-2 py-2.5" aria-pressed={tab === "round"} onClick={() => setTab("round")} data-testid="fmt-tab-round">
              Round decimal
            </button>
            <button type="button" className="seg-btn px-2 py-2.5" aria-pressed={tab === "bytes"} onClick={() => setTab("bytes")} data-testid="fmt-tab-bytes">
              <Ruler size={13} className="mr-1 inline" aria-hidden="true" /> Byte size
            </button>
          </div>
        </section>

        {tab === "date" && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(310px,0.95fr)]">
            <div className="flex flex-col gap-4">
              <section className="panel p-4 sm:p-5" aria-label="Date formatter input">
                <div className="flex items-center gap-2">
                  <Clock size={15} className="text-flame" aria-hidden="true" />
                  <p className="field-label">Date &amp; format</p>
                </div>

                <div className="mt-4">
                  <p className="field-label">Input</p>
                  <div className="seg mt-2 grid-cols-3" role="group" aria-label="Date input mode">
                    <button type="button" className="seg-btn" aria-pressed={dateMode === "local"} onClick={() => { setDateMode("local"); setDateInput(toLocalInputValue(new Date())); }} data-testid="date-mode-local">
                      Local time
                    </button>
                    <button type="button" className="seg-btn" aria-pressed={dateMode === "utc"} onClick={() => { setDateMode("utc"); setDateInput(toLocalInputValue(new Date()).slice(0, 19)); }} data-testid="date-mode-utc">
                      UTC
                    </button>
                    <button type="button" className="seg-btn" aria-pressed={dateMode === "unix"} onClick={() => { setDateMode("unix"); setUnixInput(String(Math.floor(Date.now() / 1000))); }} data-testid="date-mode-unix">
                      Unix time
                    </button>
                  </div>
                  {dateMode === "unix" ? (
                    <input
                      type="text"
                      inputMode="numeric"
                      value={unixInput}
                      onChange={(event) => setUnixInput(event.target.value)}
                      aria-label="Unix timestamp"
                      className="input-dark mt-2 w-full font-mono text-[14px]"
                      data-testid="date-unix"
                    />
                  ) : (
                    <input
                      type="datetime-local"
                      step={1}
                      value={dateInput}
                      onChange={(event) => setDateInput(event.target.value)}
                      aria-label={dateMode === "utc" ? "Date and time in UTC" : "Date and time in local time"}
                      className="input-dark mt-2 w-full font-mono text-[14px]"
                      data-testid="date-input"
                    />
                  )}
                  <p className="hint mt-1.5">
                    {dateMode === "local" ? `Read as ${currentZone} time.` : dateMode === "utc" ? "Read as UTC (no offset in the field)." : "Seconds by default; values ≥ 1,000,000,000,000 are treated as milliseconds."}
                  </p>
                </div>

                <div className="mt-4">
                  <label htmlFor="date-pattern" className="field-label block">
                    Pattern
                  </label>
                  <input
                    id="date-pattern"
                    type="text"
                    value={pattern}
                    onChange={(event) => {
                      setPattern(event.target.value);
                      setPatternPreset("");
                    }}
                    spellCheck={false}
                    className="input-dark mt-1.5 w-full font-mono text-[13.5px]"
                    data-testid="date-pattern"
                  />
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {DATE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        aria-pressed={patternPreset === preset.id}
                        onClick={() => {
                          setPattern(preset.pattern);
                          setPatternPreset(preset.id);
                        }}
                        data-testid={`date-preset-${preset.id}`}
                        className={`rounded-[3px] border px-2 py-1 font-mono text-[10px] uppercase tracking-[0.06em] transition ${
                          patternPreset === preset.id ? "border-flame bg-flame/10 text-paper" : "border-rule bg-ink-2/50 text-paper-dim hover:border-mute"
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="date-zone" className="field-label block">
                      Output timezone
                    </label>
                    <select id="date-zone" value={timeZone} onChange={(event) => setTimeZone(event.target.value)} className="input-dark mt-1.5 w-full text-[12.5px]" data-testid="date-zone">
                      <option value={currentZone}>This device ({currentZone})</option>
                      {COMMON_TIMEZONES.filter((zone) => zone !== currentZone).map((zone) => (
                        <option key={zone} value={zone}>
                          {zone}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <p className="field-label">ISO 8601 (UTC)</p>
                    <div className="mt-1.5 flex items-center gap-2 rounded-[3px] border border-rule bg-ink-2/45 px-2.5 py-2">
                      <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-paper" data-testid="date-iso">
                        {utcIso || "—"}
                      </code>
                      <CopyButton text={utcIso} label="Copy" className="btn btn-ghost shrink-0 px-2 py-1 text-[11px]" />
                    </div>
                  </div>
                </div>

                <div className="mt-4 rounded-[3px] border border-mint/35 bg-mint/5 px-3 py-3" data-testid="date-output-box">
                  <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">Formatted output</p>
                  {formatted.error ? (
                    <p className="mt-1 text-[12.5px] text-flame" data-testid="date-error">
                      {formatted.error}
                    </p>
                  ) : (
                    <>
                      <p className="mt-1 break-words font-mono text-[15px] leading-relaxed text-paper" data-testid="date-output">
                        {formatted.output || "(empty pattern)"}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <CopyButton text={formatted.output} label="Copy output" className="btn btn-ghost px-2 py-1 text-[11px]" />
                        <span className="font-mono text-[10px] text-mute">same instant in {currentZone}: {localOutput.output}</span>
                      </div>
                    </>
                  )}
                </div>
              </section>

              <Notice tone="info">
                <p className="font-medium">How the date formatter works</p>
                <p className="mt-1 text-paper-dim">
                  Patterns use strftime-style tokens: <code className="font-mono text-[11.5px] text-paper">YYYY MM DD HH mm ss</code> for padded
                  numbers, <code className="font-mono text-[11.5px] text-paper">M D H h m s</code> unpadded,{" "}
                  <code className="font-mono text-[11.5px] text-paper">MMMM MMM DDDD DDD dddd ddd</code> for names,{" "}
                  <code className="font-mono text-[11.5px] text-paper">Do Mo</code> for ordinals (1st, 2nd…),{" "}
                  <code className="font-mono text-[11.5px] text-paper">SSS</code> for milliseconds, <code className="font-mono text-[11.5px] text-paper">A a</code> for AM/PM,{" "}
                  <code className="font-mono text-[11.5px] text-paper">Z ZZ</code> for the UTC offset, <code className="font-mono text-[11.5px] text-paper">X x</code> for Unix
                  seconds/milliseconds, <code className="font-mono text-[11.5px] text-paper">Q</code> quarter, <code className="font-mono text-[11.5px] text-paper">WW W</code> ISO
                  week and <code className="font-mono text-[11.5px] text-paper">daY da</code> day of year. Wrap literal letters in square brackets like{" "}
                  <code className="font-mono text-[11.5px] text-paper">[at]</code> to print them verbatim; ordinary prose words such as{" "}
                  <code className="font-mono text-[11.5px] text-paper">at</code> and <code className="font-mono text-[11.5px] text-paper">Today</code> are also left alone.
                  Timezone offsets are computed by your browser&apos;s Intl database, including daylight saving.
                </p>
              </Notice>
            </div>

            <aside className="flex flex-col gap-4">
              <section className="panel p-4 sm:p-5" aria-label="Token reference">
                <p className="field-label">Token reference (live)</p>
                <div className="mt-3 grid max-h-[30rem] grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1.5 overflow-auto pr-1 text-[12px]">
                  {tokens.map((token) => (
                    <div key={token.token} className="contents" data-testid={`date-token-${token.token}`}>
                      <code className="rounded-[2px] border border-rule bg-[#050807] px-1.5 py-0.5 font-mono text-[11px] text-mint">{token.token}</code>
                      <span className="min-w-0 leading-snug text-paper-dim">{token.label}</span>
                      <span className="max-w-[9rem] truncate text-right font-mono text-[11px] text-paper" title={token.sampleToday}>
                        {token.sampleToday}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[11.5px] text-mute">{DATE_TOKENS.length} tokens · samples shown in {timeZone}</p>
              </section>
            </aside>
          </div>
        )}

        {tab === "number" && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(310px,0.95fr)]">
            <section className="panel p-4 sm:p-5" aria-label="Number formatter">
              <div className="flex items-center gap-2">
                <Hash size={15} className="text-flame" aria-hidden="true" />
                <p className="field-label">Number formatter</p>
              </div>
              <label htmlFor="num-input" className="field-label mt-4 block">
                Number
              </label>
              <input
                id="num-input"
                type="text"
                inputMode="decimal"
                value={numberInput}
                onChange={(event) => setNumberInput(event.target.value)}
                spellCheck={false}
                className="input-dark mt-1.5 w-full font-mono text-[clamp(1.1rem,3vw,1.35rem)]"
                data-testid="num-input"
              />
              {numberOut.error ? (
                <p className="mt-2 text-[12px] text-flame" data-testid="num-error">
                  {numberOut.error}
                </p>
              ) : (
                <div className="mt-3 rounded-[3px] border border-mint/35 bg-mint/5 px-3 py-3">
                  <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">Formatted</p>
                  <p className="mt-1 break-all font-mono text-[clamp(1.2rem,3.5vw,1.7rem)] text-paper" data-testid="num-output">
                    {numberOut.output}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <CopyButton text={numberOut.output} label="Copy" className="btn btn-ghost px-2 py-1 text-[11px]" />
                    <CopyButton text={numberInput} label="Copy raw" className="btn btn-ghost px-2 py-1 text-[11px]" />
                  </div>
                </div>
              )}

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="num-decimals" className="field-label">
                    Decimal places
                  </label>
                  <input
                    id="num-decimals"
                    type="number"
                    min={0}
                    max={10}
                    value={numberOptions.decimals}
                    onChange={(event) => setNumberOption("decimals", Math.max(0, Math.min(10, Number(event.target.value) || 0)))}
                    className="input-dark mt-1.5 w-full font-mono text-[13px]"
                    data-testid="num-decimals"
                  />
                </div>
                <div>
                  <label htmlFor="num-thousands" className="field-label">
                    Thousands separator
                  </label>
                  <select id="num-thousands" value={numberOptions.thousands} onChange={(event) => setNumberOption("thousands", event.target.value as NumberFormatOptions["thousands"])} className="input-dark mt-1.5 w-full text-[12.5px]" data-testid="num-thousands">
                    <option value="locale">Locale default</option>
                    <option value=",">Comma (1,234)</option>
                    <option value=".">Dot (1.234)</option>
                    <option value=" ">Space (1 234)</option>
                    <option value="_">Underscore (1_234)</option>
                    <option value="none">None (1234)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="num-decimal-mark" className="field-label">
                    Decimal mark
                  </label>
                  <select id="num-decimal-mark" value={numberOptions.decimalMark} onChange={(event) => setNumberOption("decimalMark", event.target.value as NumberFormatOptions["decimalMark"])} className="input-dark mt-1.5 w-full text-[12.5px]" data-testid="num-decimal-mark">
                    <option value=".">Dot ( . )</option>
                    <option value=",">Comma ( , )</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="num-locale" className="field-label">
                    Locale
                  </label>
                  <input
                    id="num-locale"
                    type="text"
                    value={numberOptions.locale}
                    onChange={(event) => setNumberOption("locale", event.target.value)}
                    spellCheck={false}
                    className="input-dark mt-1.5 w-full font-mono text-[12.5px]"
                    data-testid="num-locale"
                  />
                </div>
                <div>
                  <label htmlFor="num-prefix" className="field-label">
                    Prefix
                  </label>
                  <input id="num-prefix" type="text" value={numberOptions.prefix} onChange={(event) => setNumberOption("prefix", event.target.value)} className="input-dark mt-1.5 w-full font-mono text-[12.5px]" data-testid="num-prefix" />
                </div>
                <div>
                  <label htmlFor="num-suffix" className="field-label">
                    Suffix
                  </label>
                  <input id="num-suffix" type="text" value={numberOptions.suffix} onChange={(event) => setNumberOption("suffix", event.target.value)} className="input-dark mt-1.5 w-full font-mono text-[12.5px]" data-testid="num-suffix" />
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2">
                <label className="flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                  <input type="checkbox" className="checkbox" checked={numberOptions.compact} onChange={(event) => setNumberOption("compact", event.target.checked)} data-testid="num-compact" />
                  Compact notation (1.2M, 1.2K)
                </label>
                <button type="button" className="btn btn-ghost px-2.5 py-1.5 text-[12px]" onClick={() => setExpanded((value) => !value)}>
                  {expanded ? "Hide" : "Show"} every locale
                </button>
              </div>

              {expanded && (
                <div className="mt-3 grid gap-2 sm:grid-cols-2" data-testid="num-locale-table">
                  {["en-GB", "en-US", "de-DE", "fr-FR", "es-ES", "hi-IN", "ja-JP", "pt-BR"].map((locale) => (
                    <div key={locale} className="flex items-baseline justify-between gap-3 rounded-[3px] border border-rule bg-ink-2/40 px-3 py-2">
                      <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-mute">{locale}</span>
                      <span className="truncate font-mono text-[12.5px] text-paper">{formatNumberValue(numberInput, { ...numberOptions, locale, thousands: "locale", compact: false }).output}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <aside className="flex flex-col gap-4">
              <Notice tone="info">
                <p className="font-medium">Separators and locales</p>
                <p className="mt-1 text-paper-dim">
                  <strong className="font-semibold text-paper">Locale default</strong> uses the browser&apos;s Intl data (for example en-GB gives 1,234.56 and de-DE gives 1.234,56).
                  Choosing an explicit separator overrides the locale so you can produce exactly the format a CSV import or invoice template expects. Compact notation uses
                  Intl short compact units (1.2M, 1.2K) and respects the locale too. Large values beyond 2^53 lose integer precision in JavaScript numbers — don&apos;t use this
                  for exact 64-bit IDs.
                </p>
              </Notice>
            </aside>
          </div>
        )}

        {tab === "round" && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(310px,0.95fr)]">
            <section className="panel p-4 sm:p-5" aria-label="Round decimal">
              <p className="field-label">Decimal rounding (half up)</p>
              <div className="mt-3 grid gap-4 sm:grid-cols-[minmax(0,1fr)_140px]">
                <div>
                  <label htmlFor="round-input" className="field-label block">
                    Number
                  </label>
                  <input id="round-input" type="text" inputMode="decimal" value={roundInput} onChange={(event) => setRoundInput(event.target.value)} spellCheck={false} className="input-dark mt-1.5 w-full font-mono text-[clamp(1.1rem,3vw,1.35rem)]" data-testid="round-input" />
                </div>
                <div>
                  <label htmlFor="round-places" className="field-label block">
                    Decimal places
                  </label>
                  <input id="round-places" type="number" min={0} max={10} value={roundPlaces} onChange={(event) => setRoundPlaces(Math.max(0, Math.min(10, Number(event.target.value) || 0)))} className="input-dark mt-1.5 w-full font-mono text-[15px]" data-testid="round-places" />
                </div>
              </div>
              {rounded.error ? (
                <p className="mt-3 text-[12px] text-flame" data-testid="round-error">{rounded.error}</p>
              ) : (
                <div className="mt-4 rounded-[3px] border border-mint/35 bg-mint/5 px-3 py-3">
                  <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">Rounded</p>
                  <p className="mt-1 font-mono text-[clamp(1.2rem,3.5vw,1.7rem)] text-paper" data-testid="round-output">{rounded.output}</p>
                  <div className="mt-2">
                    <CopyButton text={rounded.output} label="Copy" className="btn btn-ghost px-2 py-1 text-[11px]" />
                  </div>
                </div>
              )}
            </section>
            <aside className="flex flex-col gap-4">
              <Notice tone="info">
                <p className="font-medium">Why not just Math.round?</p>
                <p className="mt-1 text-paper-dim">
                  Binary floating point can&apos;t always represent decimals exactly, so naive rounding turns 1.005 into 1.00 and 2.675 into 2.67. This tool rounds the decimal
                  string digit by digit (half up, away from zero for negatives): 1.005 → 1.01, 2.675 → 2.68, −2.5 → −3. It handles up to 10 decimal places and negative zero
                  is shown as 0.
                </p>
              </Notice>
            </aside>
          </div>
        )}

        {tab === "bytes" && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(310px,0.95fr)]">
            <section className="panel p-4 sm:p-5" aria-label="Byte size formatter">
              <div className="flex items-center gap-2">
                <Ruler size={15} className="text-flame" aria-hidden="true" />
                <p className="field-label">Byte size</p>
              </div>
              <label htmlFor="byte-input" className="field-label mt-4 block">
                Size or byte count
              </label>
              <input id="byte-input" type="text" value={byteInput} onChange={(event) => setByteInput(event.target.value)} spellCheck={false} placeholder='e.g. 1572864 or "1.5 MB"' className="input-dark mt-1.5 w-full font-mono text-[clamp(1.1rem,3vw,1.35rem)]" data-testid="byte-input" />
              <p className="hint mt-1.5">A plain number is treated as bytes. With a unit: KB/MB/GB/TB are decimal (1000), KiB/MiB/GiB/TiB are binary (1024).</p>
              <div className="mt-4 flex items-center gap-3">
                <label htmlFor="byte-decimals" className="field-label">
                  Decimal places
                </label>
                <input id="byte-decimals" type="number" min={0} max={6} value={byteDecimals} onChange={(event) => setByteDecimals(Math.max(0, Math.min(6, Number(event.target.value) || 0)))} className="input-dark w-20 font-mono text-[13px]" data-testid="byte-decimals" />
              </div>
              {byteFallback.error ? (
                <p className="mt-3 text-[12px] text-flame" data-testid="byte-error">{byteFallback.error}</p>
              ) : (
                <div className="mt-4 grid gap-3 sm:grid-cols-2" data-testid="byte-output-box">
                  <div className="rounded-[3px] border border-mint/35 bg-mint/5 px-3 py-3">
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">Binary (IEC, 1024)</p>
                    <p className="mt-1 font-mono text-[22px] text-paper" data-testid="byte-iec">{byteOut.iec}</p>
                  </div>
                  <div className="rounded-[3px] border border-rule bg-ink-2/45 px-3 py-3">
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">Decimal (SI, 1000)</p>
                    <p className="mt-1 font-mono text-[22px] text-paper" data-testid="byte-si">{byteOut.si}</p>
                  </div>
                  <div className="sm:col-span-2 rounded-[3px] border border-rule bg-ink-2/45 px-3 py-2.5 font-mono text-[12px] text-paper-dim" data-testid="byte-exact">
                    {Number.isFinite(byteFallback.bytes) ? `${Math.round(byteFallback.bytes).toLocaleString("en-GB")} bytes exactly` : "—"}
                    {byteOut.iec !== "—" ? ` · ${byteOut.iec} = ${byteOut.si}` : ""}
                  </div>
                </div>
              )}
            </section>
            <aside className="flex flex-col gap-4">
              <Notice tone="info">
                <p className="font-medium">IEC vs SI</p>
                <p className="mt-1 text-paper-dim">
                  Drive makers and network speeds use decimal units (1 MB = 1,000,000 bytes); operating systems often show binary units (1 MiB = 1,048,576 bytes) while calling
                  them &quot;MB&quot;. Both results are shown side by side so you can tell why a &quot;1 GB&quot; file fits differently on two systems.
                </p>
              </Notice>
            </aside>
          </div>
        )}

        <div className="flex items-center justify-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-mute">
          <Sparkles size={12} aria-hidden="true" />
          Formatted on this device · uses your browser&apos;s Intl data
        </div>
      </div>
    </ToolFrame>
  );
}
