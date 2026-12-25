import { useMemo, useState } from "react";
import { Binary, Ratio, Sparkles } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolFrame from "../../components/ToolFrame";
import {
  BASES,
  formatIntegerBase,
  fromRoman,
  getBase,
  parseIntegerBase,
  scaleAspect,
  simplifyAspect,
  toRoman,
  type BaseId,
} from "../../lib/bases";
import { getTool } from "../registry";

const meta = getTool("base-converter")!;

type Tab = "bases" | "roman" | "aspect";

const NUMBER_SAMPLE: Record<BaseId, string> = {
  bin: "0b1010_1100",
  oct: "0o254",
  dec: "172",
  hex: "0xAC",
  b32: "5C",
  b36: "4S",
};

const ROMAN_SAMPLES = ["2026", "MCMXCIV", "XLII", "IX"];

export default function BasesTool() {
  const [tab, setTab] = useState<Tab>("bases");
  const [fromBase, setFromBase] = useState<BaseId>("dec");
  const [numberText, setNumberText] = useState("172");
  const [uppercase, setUppercase] = useState(true);
  const [grouped, setGrouped] = useState(false);
  const [prefixed, setPrefixed] = useState(false);

  const [romanInput, setRomanInput] = useState("2026");
  const [widthText, setWidthText] = useState("1920");
  const [heightText, setHeightText] = useState("1080");
  const [scaleWidth, setScaleWidth] = useState("1280");

  const fromDef = getBase(fromBase);
  const parsed = useMemo(() => parseIntegerBase(numberText, fromDef.radix), [fromDef.radix, numberText]);
  const baseValues = useMemo(() => {
    if (parsed.value === null) return null;
    return BASES.map((base) => ({
      ...base,
      value: formatIntegerBase(parsed.value!, base.radix, {
        uppercase: base.radix === 16 || base.radix === 36 ? uppercase : false,
        group: grouped && (base.radix === 2 || base.radix === 10 || base.radix === 16),
        prefix: prefixed && base.prefix.length > 0,
      }),
    }));
  }, [grouped, parsed.value, prefixed, uppercase]);

  const roman = useMemo(() => {
    const trimmed = romanInput.trim();
    if (trimmed.length === 0) return { value: null as number | null, roman: "", error: null as string | null };
    if (/^[0-9]+$/.test(trimmed)) {
      const numeric = Number(trimmed);
      const converted = toRoman(numeric);
      return { value: numeric, roman: converted.roman, error: converted.error };
    }
    const parsedRoman = fromRoman(trimmed);
    if (parsedRoman.value === null) return { value: null, roman: "", error: parsedRoman.error };
    return { value: parsedRoman.value, roman: toRoman(parsedRoman.value).roman, error: null };
  }, [romanInput]);

  const aspect = useMemo(() => {
    const width = Number(widthText.replace(/,/g, ""));
    const height = Number(heightText.replace(/,/g, ""));
    const simplified = simplifyAspect(width, height);
    const targetWidth = Number(scaleWidth.replace(/,/g, ""));
    const scaled = simplified.ratio && Number.isFinite(targetWidth) && targetWidth > 0 ? scaleAspect(width, height, targetWidth) : null;
    return { simplified, scaled };
  }, [heightText, scaleWidth, widthText]);

  const applyNumberSample = () => {
    const sample = NUMBER_SAMPLE[fromBase];
    setNumberText(sample);
  };

  return (
    <ToolFrame meta={meta}>
      <div className="flex flex-col gap-5">
        <section className="panel p-3 sm:p-4" aria-label="Converter mode">
          <div className="seg grid-cols-3" role="group" aria-label="Converter">
            <button type="button" className="seg-btn px-2 py-2.5" aria-pressed={tab === "bases"} onClick={() => setTab("bases")} data-testid="bases-tab-bases">
              <Binary size={13} className="mr-1 inline" aria-hidden="true" /> Number bases
            </button>
            <button type="button" className="seg-btn px-2 py-2.5" aria-pressed={tab === "roman"} onClick={() => setTab("roman")} data-testid="bases-tab-roman">
              Roman numerals
            </button>
            <button type="button" className="seg-btn px-2 py-2.5" aria-pressed={tab === "aspect"} onClick={() => setTab("aspect")} data-testid="bases-tab-aspect">
              <Ratio size={13} className="mr-1 inline" aria-hidden="true" /> Aspect ratio
            </button>
          </div>
        </section>

        {tab === "bases" && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,0.95fr)_minmax(320px,1.05fr)]">
            <section className="panel p-4 sm:p-6" aria-label="Number base input">
              <label htmlFor="base-input" className="field-label block">
                Value
              </label>
              <div className="mt-2 flex flex-wrap gap-2">
                <input
                  id="base-input"
                  type="text"
                  value={numberText}
                  onChange={(event) => setNumberText(event.target.value)}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="e.g. 172 or 0xAC"
                  className={`input-dark min-w-0 flex-1 font-mono text-[clamp(1.15rem,3vw,1.5rem)] tabular-nums ${parsed.error ? "border-flame" : ""}`}
                  data-testid="bases-input"
                />
                <select
                  aria-label="Input base"
                  value={fromBase}
                  onChange={(event) => {
                    setFromBase(event.currentTarget.value as BaseId);
                    setNumberText(NUMBER_SAMPLE[event.currentTarget.value as BaseId]);
                  }}
                  className="input-dark w-44 text-[12.5px]"
                  data-testid="bases-from"
                >
                  {BASES.map((base) => (
                    <option key={base.id} value={base.id}>
                      {base.label}
                    </option>
                  ))}
                </select>
              </div>
              {parsed.fractional ? (
                <p className="mt-2 text-[12px] text-amber" data-testid="bases-fractional">
                  Fractions aren&apos;t converted exactly between bases. Use the decimal value {numberText.trim()} with the Unit converter for
                  fractional arithmetic, or type a whole number here.
                </p>
              ) : parsed.error ? (
                <p className="mt-2 text-[12px] text-flame" data-testid="bases-error">
                  {parsed.error}
                </p>
              ) : (
                <p className="hint mt-2">Whole numbers only, in any base from 2 to 36. Underscores and spaces are ignored as digit grouping; a matching 0b / 0o / 0x prefix is accepted.</p>
              )}

              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2">
                <label className="flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                  <input type="checkbox" className="checkbox" checked={uppercase} onChange={(event) => setUppercase(event.target.checked)} data-testid="bases-uppercase" />
                  Uppercase hex / base 36
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                  <input type="checkbox" className="checkbox" checked={grouped} onChange={(event) => setGrouped(event.target.checked)} data-testid="bases-grouped" />
                  Group binary/hex/dec digits
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                  <input type="checkbox" className="checkbox" checked={prefixed} onChange={(event) => setPrefixed(event.target.checked)} data-testid="bases-prefixed" />
                  0b / 0o / 0x prefixes
                </label>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" className="btn btn-ghost px-2.5 py-1.5 text-[12px]" onClick={applyNumberSample} data-testid="bases-sample">
                  Reset to sample for this base
                </button>
                <button type="button" className="btn btn-ghost px-2.5 py-1.5 text-[12px]" onClick={() => setNumberText("")} data-testid="bases-clear">
                  Clear
                </button>
              </div>
            </section>

            <section className="panel overflow-hidden" aria-label="Converted bases">
              <div className="flex items-center justify-between gap-2 border-b border-rule-soft px-4 py-2.5">
                <p className="field-label">Every base at once</p>
                <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-mute">exact BigInt math</span>
              </div>
              {baseValues ? (
                <div className="divide-y divide-rule-soft" data-testid="bases-results">
                  {baseValues.map((base) => (
                    <div key={base.id} className="flex items-start justify-between gap-3 px-4 py-2.5" data-testid={`bases-result-${base.id}`}>
                      <div className="min-w-0">
                        <p className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-mute">
                          {base.label}
                        </p>
                        <p className="mt-1 break-all font-mono text-[13px] text-paper">{base.value}</p>
                      </div>
                      <CopyButton text={base.value} label="Copy" className="btn btn-ghost shrink-0 px-2 py-1 text-[11px]" />
                    </div>
                  ))}
                </div>
              ) : (
                <p className="px-4 py-10 text-center text-[12.5px] text-mute" data-testid="bases-empty">
                  {parsed.error ? "Fix the value on the left and every base will appear here." : "Type a whole number to see it in binary, octal, decimal, hexadecimal, base 32 and base 36."}
                </p>
              )}
            </section>
          </div>
        )}

        {tab === "roman" && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.85fr)]">
            <section className="panel p-4 sm:p-6" aria-label="Roman numeral converter">
              <label htmlFor="roman-input" className="field-label block">
                Number or Roman numeral
              </label>
              <input
                id="roman-input"
                type="text"
                value={romanInput}
                onChange={(event) => setRomanInput(event.target.value)}
                spellCheck={false}
                autoComplete="off"
                placeholder="e.g. 2026 or MMXXVI"
                className={`input-dark mt-2 w-full font-mono text-[clamp(1.15rem,3vw,1.5rem)] ${roman.error ? "border-flame" : ""}`}
                data-testid="roman-input"
              />
              <p className="hint mt-2">Type digits (1–3,999,999) to get a Roman numeral, or Roman letters to get the number. Case doesn&apos;t matter; only the standard subtractive forms are accepted.</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {ROMAN_SAMPLES.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    className="rounded-[3px] border border-rule bg-ink-2/50 px-2.5 py-1 font-mono text-[11px] text-paper-dim hover:border-mute"
                    onClick={() => setRomanInput(sample)}
                    data-testid={`roman-sample-${sample}`}
                  >
                    {sample}
                  </button>
                ))}
              </div>

              {roman.error && (
                <p className="mt-3 text-[12px] text-flame" data-testid="roman-error">
                  {roman.error}
                </p>
              )}

              {roman.value !== null && !roman.error && (
                <div className="mt-4 grid gap-3 sm:grid-cols-2" data-testid="roman-results">
                  <div className="rounded-[3px] border border-rule bg-ink-2/45 px-3 py-3">
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">Roman numeral</p>
                    <p className="mt-1 break-all font-mono text-[20px] tracking-[0.06em] text-paper" data-testid="roman-output">
                      {roman.roman}
                    </p>
                    <div className="mt-2">
                      <CopyButton text={roman.roman} label="Copy Roman" className="btn btn-ghost px-2 py-1 text-[11px]" />
                    </div>
                  </div>
                  <div className="rounded-[3px] border border-rule bg-ink-2/45 px-3 py-3">
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">Number</p>
                    <p className="mt-1 break-all font-mono text-[20px] text-mint" data-testid="roman-number">
                      {roman.value.toLocaleString("en-GB")}
                    </p>
                    <div className="mt-2">
                      <CopyButton text={String(roman.value)} label="Copy number" className="btn btn-ghost px-2 py-1 text-[11px]" />
                    </div>
                  </div>
                </div>
              )}
            </section>

            <aside className="flex flex-col gap-4">
              <section className="panel p-4 sm:p-5" aria-label="Roman numeral chart">
                <p className="field-label">Quick chart</p>
                <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[12px]">
                  {[
                    ["I", "1"], ["V", "5"], ["X", "10"], ["L", "50"], ["C", "100"], ["D", "500"], ["M", "1,000"],
                    ["IV · IX", "4 · 9 — subtract before V or X"],
                    ["XL · XC", "40 · 90 — subtract before L or C"],
                    ["CD · CM", "400 · 900 — subtract before D or M"],
                    ["I\u0304", "1,000 × the letter (overline)"],
                  ].map(([symbols, meaning]) => (
                    <div key={symbols} className="contents">
                      <dt className="whitespace-nowrap font-mono text-[11px] text-mint">{symbols}</dt>
                      <dd className="leading-snug text-paper-dim">{meaning}</dd>
                    </div>
                  ))}
                </dl>
              </section>
              <Notice tone="warn">
                <p className="font-medium">Honest note</p>
                <p className="mt-1 text-paper-dim">
                  There is no Roman zero, and years beyond 3,999 use an overline (combining macron) that some fonts render badly. The
                  converter accepts only canonical forms — IIII and VV are rejected with the standard spelling shown instead.
                </p>
              </Notice>
            </aside>
          </div>
        )}

        {tab === "aspect" && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.85fr)]">
            <section className="panel p-4 sm:p-6" aria-label="Aspect ratio calculator">
              <p className="field-label">Original size</p>
              <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
                <div>
                  <label htmlFor="aspect-width" className="field-label block">
                    Width
                  </label>
                  <input
                    id="aspect-width"
                    type="text"
                    inputMode="decimal"
                    value={widthText}
                    onChange={(event) => setWidthText(event.target.value)}
                    className="input-dark mt-1.5 w-full font-mono text-[15px]"
                    data-testid="aspect-width"
                  />
                </div>
                <span className="pb-2.5 text-[16px] text-mute" aria-hidden="true">×</span>
                <div>
                  <label htmlFor="aspect-height" className="field-label block">
                    Height
                  </label>
                  <input
                    id="aspect-height"
                    type="text"
                    inputMode="decimal"
                    value={heightText}
                    onChange={(event) => setHeightText(event.target.value)}
                    className="input-dark mt-1.5 w-full font-mono text-[15px]"
                    data-testid="aspect-height"
                  />
                </div>
              </div>

              {aspect.simplified.error ? (
                <p className="mt-3 text-[12px] text-flame" data-testid="aspect-error">
                  {aspect.simplified.error}
                </p>
              ) : aspect.simplified.ratio ? (
                <div className="mt-4 grid gap-3 sm:grid-cols-3" data-testid="aspect-results">
                  <div className="rounded-[3px] border border-rule bg-ink-2/45 px-3 py-3">
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">Reduced ratio</p>
                    <p className="mt-1 font-mono text-[24px] text-paper" data-testid="aspect-ratio">
                      {aspect.simplified.ratio.width}:{aspect.simplified.ratio.height}
                    </p>
                  </div>
                  <div className="rounded-[3px] border border-rule bg-ink-2/45 px-3 py-3">
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">Decimal</p>
                    <p className="mt-1 font-mono text-[20px] text-mint" data-testid="aspect-decimal">
                      {aspect.simplified.ratio.decimal.toFixed(4).replace(/0+$/, "").replace(/\.$/, "")}
                    </p>
                  </div>
                  <div className="rounded-[3px] border border-rule bg-ink-2/45 px-3 py-3">
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">Common name</p>
                    <p className="mt-1 text-[14px] leading-snug text-paper" data-testid="aspect-label">
                      {aspect.simplified.ratio.label}
                    </p>
                  </div>
                </div>
              ) : null}

              <div className="mt-5 border-t border-rule-soft pt-4">
                <label htmlFor="aspect-scale" className="field-label block">
                  Scale to a new width
                </label>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input
                    id="aspect-scale"
                    type="text"
                    inputMode="decimal"
                    value={scaleWidth}
                    onChange={(event) => setScaleWidth(event.target.value)}
                    className="input-dark w-36 font-mono text-[14px]"
                    data-testid="aspect-scale"
                  />
                  <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-mute">px wide</span>
                  <span className="text-mute" aria-hidden="true">→</span>
                  <span className="font-mono text-[15px] text-mint" data-testid="aspect-scaled">
                    {aspect.scaled ? `${aspect.scaled.width.toLocaleString("en-GB")} × ${(Math.round(aspect.scaled.height * 100) / 100).toLocaleString("en-GB")}` : "—"}
                  </span>
                </div>
                {aspect.scaled && !Number.isInteger(aspect.scaled.height) && (
                  <p className="hint mt-1.5">Height isn&apos;t a whole pixel; use the fractional value or pick a nearby width.</p>
                )}
              </div>
            </section>

            <aside className="flex flex-col gap-4">
              <section className="panel p-4 sm:p-5" aria-label="Common aspect ratios">
                <p className="field-label">Common ratios</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {[
                    ["16:9", 1920, 1080],
                    ["4:3", 1600, 1200],
                    ["3:2", 1500, 1000],
                    ["1:1", 1080, 1080],
                    ["21:9", 2520, 1080],
                    ["4:5", 1080, 1350],
                    ["9:16", 1080, 1920],
                    ["A4", 210, 297],
                  ].map(([label, w, h]) => (
                    <button
                      key={label as string}
                      type="button"
                      className="rounded-[3px] border border-rule bg-ink-2/50 px-2.5 py-1.5 font-mono text-[11px] text-paper-dim hover:border-mute"
                      onClick={() => {
                        setWidthText(String(w));
                        setHeightText(String(h));
                      }}
                      data-testid={`aspect-preset-${String(label).replace(":", "-")}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </section>
              <Notice tone="info">
                <p className="font-medium">How it works</p>
                <p className="mt-1 text-paper-dim">
                  Both sides are scaled to integers, divided by their greatest common divisor and shown reduced. Decimal inputs are
                  supported. Scaling keeps the exact ratio and prints the new height (rounded to 2 decimals, flagged when it
                  isn&apos;t a whole pixel).
                </p>
              </Notice>
            </aside>
          </div>
        )}

        <Notice tone="info">
          <p className="font-medium">Why use this alongside the Unit converter?</p>
          <p className="mt-1 text-paper-dim">
            The Unit converter covers length, mass, temperature, data, area, speed and time. This page adds the base-2-to-36
            number conversions (exact for arbitrarily large integers via BigInt), Roman numerals and image aspect ratios — all
            offline in this tab.
          </p>
        </Notice>

        <div className="flex items-center justify-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-mute">
          <Sparkles size={12} aria-hidden="true" />
          Converted on this device · nothing typed here leaves the tab
        </div>
      </div>
    </ToolFrame>
  );
}
