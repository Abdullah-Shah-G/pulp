import { useMemo, useState } from "react";
import { ArrowLeftRight, Blend, Check, Contrast, Pipette, SwatchBook, X } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolFrame from "../../components/ToolFrame";
import {
  buildGradient,
  contrastReport,
  formatHsl,
  formatOklch,
  formatRgb,
  hexToRgb,
  hslToRgb,
  parseColor,
  readableTextColor,
  rgbToHex,
  rgbToHsl,
  type Hsl,
  type Rgb,
} from "../../lib/color";
import { getTool } from "../registry";
import ImageSampler from "./ImageSampler";

const meta = getTool("color-tools")!;

const DEFAULT_HEX = "#ff5a36";
const DEFAULT_RGB: Rgb = { r: 255, g: 90, b: 54 };
const DEFAULT_FG = "#f4f1e6";
const DEFAULT_BG = "#0c100f";

const SWATCHES = [
  "#ff5a36",
  "#ffb454",
  "#6ee7c8",
  "#f4f1e6",
  "#cfcab8",
  "#8f9b93",
  "#2c3833",
  "#0c100f",
  "#e11d48",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#14b8a6",
  "#3b82f6",
  "#6366f1",
  "#a855f7",
];

function mixRgb(a: Rgb, b: Rgb, amount: number): Rgb {
  return {
    r: Math.round(a.r + (b.r - a.r) * amount),
    g: Math.round(a.g + (b.g - a.g) * amount),
    b: Math.round(a.b + (b.b - a.b) * amount),
  };
}

function SliderRow({
  id,
  label,
  value,
  max,
  suffix,
  onChange,
  trackStyle,
}: {
  id: string;
  label: string;
  value: number;
  max: number;
  suffix?: string;
  onChange: (value: number) => void;
  trackStyle?: string;
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-[12px] text-paper-dim">
          {label}
        </label>
        <div className="flex items-center gap-1.5">
          <input
            type="number"
            min={0}
            max={max}
            step={1}
            value={Math.round(value)}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (Number.isFinite(next)) onChange(Math.min(max, Math.max(0, next)));
            }}
            aria-label={`${label} value`}
            className="input-dark w-[4.2rem] px-1.5 py-0.5 text-center font-mono text-[12px] tabular-nums"
          />
          {suffix && <span className="w-3 font-mono text-[11px] text-mute">{suffix}</span>}
        </div>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={max}
        step={1}
        value={Math.round(value)}
        onChange={(event) => onChange(Number(event.target.value))}
        className="range mt-0.5"
        style={trackStyle ? { accentColor: trackStyle } : undefined}
      />
    </div>
  );
}

export default function ColorTool() {
  const [rgb, setRgb] = useState<Rgb>(DEFAULT_RGB);
  const [hexText, setHexText] = useState(DEFAULT_HEX);
  const [fgText, setFgText] = useState(DEFAULT_FG);
  const [bgText, setBgText] = useState(DEFAULT_BG);
  const [gradientType, setGradientType] = useState<"linear" | "radial">("linear");
  const [gradientTo, setGradientTo] = useState("#6ee7c8");
  const [gradientViaOn, setGradientViaOn] = useState(false);
  const [gradientVia, setGradientVia] = useState("#ffb454");
  const [gradientAngle, setGradientAngle] = useState(135);

  const hex = rgbToHex(rgb);
  const hexValid = parseColor(hexText) !== null && hexToRgb(hexText) !== null;
  const hsl = useMemo(() => rgbToHsl(rgb), [rgb]);
  const textOnColor = readableTextColor(rgb);

  const updateFromRgb = (next: Rgb) => {
    setRgb(next);
    setHexText(rgbToHex(next));
  };

  const updateFromHsl = (patch: Partial<Hsl>) => {
    updateFromRgb(hslToRgb({ ...hsl, ...patch }));
  };

  const handleHexText = (value: string) => {
    setHexText(value);
    const parsed = parseColor(value);
    if (parsed) setRgb(parsed);
  };

  const handleNativeColor = (value: string) => {
    const parsed = hexToRgb(value);
    if (parsed) updateFromRgb(parsed);
  };

  const fgParsed = parseColor(fgText);
  const bgParsed = parseColor(bgText);
  const fg = fgParsed ?? { r: 244, g: 241, b: 230 };
  const bg = bgParsed ?? { r: 12, g: 16, b: 15 };
  const report = contrastReport(fg, bg);
  const fgHex = rgbToHex(fg);
  const bgHex = rgbToHex(bg);
  const contrastValid = fgParsed !== null && bgParsed !== null;

  const white: Rgb = { r: 255, g: 255, b: 255 };
  const black: Rgb = { r: 0, g: 0, b: 0 };
  const tints = Array.from({ length: 9 }, (_, index) => mixRgb(rgb, white, (index + 1) / 10));
  const shades = Array.from({ length: 9 }, (_, index) => mixRgb(rgb, black, (index + 1) / 10));

  const checks: Array<{ label: string; note: string; pass: boolean }> = [
    { label: "Normal text · AA", note: "4.5 : 1 or more, below 24px", pass: report.normalAA },
    { label: "Normal text · AAA", note: "7 : 1 or more, below 24px", pass: report.normalAAA },
    { label: "Large text · AA", note: "3 : 1 or more, 24px+ or 18.66px bold", pass: report.largeAA },
    { label: "Large text · AAA", note: "4.5 : 1 or more, large text", pass: report.largeAAA },
  ];

  const gradientToParsed = parseColor(gradientTo);
  const gradientViaParsed = parseColor(gradientVia);
  const gradientCss = buildGradient({
    from: hex,
    to: gradientToParsed ? rgbToHex(gradientToParsed) : gradientTo.trim(),
    via: gradientViaOn && gradientViaParsed ? rgbToHex(gradientViaParsed) : null,
    angle: gradientAngle,
    type: gradientType,
  });

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(320px,0.95fr)]">
        <div className="flex flex-col gap-4">
          <section className="panel overflow-hidden" aria-label="Colour picker">
            <div
              className="flex min-h-[9.5rem] flex-col items-start justify-between gap-3 px-5 py-4"
              style={{ backgroundColor: hex, color: textOnColor }}
            >
              <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] opacity-80">
                Current colour · text on it reads {textOnColor}
              </span>
              <span className="break-all font-display text-[clamp(1.7rem,5vw,2.5rem)] font-extrabold leading-none tracking-[-0.03em]">
                {hex}
              </span>
            </div>

            <div className="p-4 sm:p-5">
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-[11rem] flex-1">
                  <label htmlFor="color-hex" className="field-label block">
                    Hex
                  </label>
                  <input
                    id="color-hex"
                    type="text"
                    value={hexText}
                    onChange={(event) => handleHexText(event.target.value)}
                    onBlur={() => {
                      if (hexToRgb(hexText)) setHexText(hex);
                    }}
                    placeholder="#ff5a36"
                    spellCheck={false}
                    autoComplete="off"
                    className={`input-dark mt-1.5 font-mono text-[15px] uppercase ${hexValid ? "" : "border-flame"}`}
                  />
                </div>
                <div>
                  <label htmlFor="color-native" className="field-label block">
                    Picker
                  </label>
                  <input
                    id="color-native"
                    type="color"
                    value={hex}
                    onChange={(event) => handleNativeColor(event.target.value)}
                    className="mt-1.5 h-[2.65rem] w-16 cursor-pointer rounded-[3px] border border-rule bg-ink p-1"
                    aria-label="Pick a colour"
                  />
                </div>
                <CopyButton
                  text={hex}
                  label="Copy HEX"
                  className="btn btn-primary px-3.5 py-2 text-[13px]"
                />
              </div>
              {!hexValid && (
                <p className="hint text-amber">
                  Enter a hex colour like #ff5a36 or #f53. The picker keeps the last valid colour.
                </p>
              )}

              <div className="mt-4 flex flex-wrap gap-1.5" aria-label="Preset colours">
                {SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    className="h-7 w-7 rounded-[3px] border border-rule transition hover:scale-110"
                    style={{ backgroundColor: swatch }}
                    onClick={() => updateFromRgb(hexToRgb(swatch)!)}
                    title={swatch}
                    aria-label={`Use ${swatch}`}
                    aria-pressed={hex === swatch}
                  />
                ))}
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div className="rounded-[3px] border border-rule-soft p-3">
                  <p className="field-label mb-2">HEX</p>
                  <code className="block font-mono text-[13px] text-paper">{hex}</code>
                  <p className="field-label mb-2 mt-4">RGB</p>
                  <code className="block break-all font-mono text-[13px] text-paper">{formatRgb(rgb)}</code>
                  <p className="field-label mb-2 mt-4">HSL</p>
                  <code className="block break-all font-mono text-[13px] text-paper">{formatHsl(hsl)}</code>
                  <p className="field-label mb-2 mt-4">OKLCH</p>
                  <code className="block break-all font-mono text-[13px] text-paper" data-testid="color-oklch">
                    {formatOklch(rgb)}
                  </code>
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    <CopyButton text={formatRgb(rgb)} label="RGB" className="btn btn-secondary px-2.5 py-1.5 text-[11.5px]" />
                    <CopyButton text={formatHsl(hsl)} label="HSL" className="btn btn-secondary px-2.5 py-1.5 text-[11.5px]" />
                    <CopyButton
                      text={formatOklch(rgb)}
                      label="OKLCH"
                      className="btn btn-secondary px-2.5 py-1.5 text-[11.5px]"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-3">
                  <div>
                    <p className="field-label mb-1.5">RGB channels</p>
                    <div className="flex flex-col gap-1.5">
                      <SliderRow
                        id="color-r"
                        label="Red"
                        value={rgb.r}
                        max={255}
                        onChange={(value) => updateFromRgb({ ...rgb, r: value })}
                      />
                      <SliderRow
                        id="color-g"
                        label="Green"
                        value={rgb.g}
                        max={255}
                        onChange={(value) => updateFromRgb({ ...rgb, g: value })}
                      />
                      <SliderRow
                        id="color-b"
                        label="Blue"
                        value={rgb.b}
                        max={255}
                        onChange={(value) => updateFromRgb({ ...rgb, b: value })}
                      />
                    </div>
                  </div>
                  <div>
                    <p className="field-label mb-1.5">HSL channels</p>
                    <div className="flex flex-col gap-1.5">
                      <SliderRow
                        id="color-h"
                        label="Hue"
                        value={hsl.h}
                        max={360}
                        suffix="°"
                        onChange={(value) => updateFromHsl({ h: value })}
                      />
                      <SliderRow
                        id="color-s"
                        label="Saturation"
                        value={hsl.s}
                        max={100}
                        suffix="%"
                        onChange={(value) => updateFromHsl({ s: value })}
                      />
                      <SliderRow
                        id="color-l"
                        label="Lightness"
                        value={hsl.l}
                        max={100}
                        suffix="%"
                        onChange={(value) => updateFromHsl({ l: value })}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section className="panel p-4 sm:p-5" aria-label="Tints and shades">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="field-label">Tints &amp; shades</p>
                <p className="hint mt-0.5">Click a step to mix the current colour toward white or black.</p>
              </div>
              <SwatchBook size={16} className="shrink-0 text-mute" aria-hidden="true" />
            </div>
            <div className="mt-3">
              <p className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.13em] text-mute">Lighter · 10% → 90% white</p>
              <div className="grid grid-cols-9 gap-1">
                {tints.map((tint, index) => {
                  const tintHex = rgbToHex(tint);
                  return (
                    <button
                      key={`tint-${index}`}
                      type="button"
                      className="h-9 rounded-[3px] border border-rule transition hover:scale-105"
                      style={{ backgroundColor: tintHex }}
                      onClick={() => updateFromRgb(tint)}
                      title={`${tintHex} · ${(index + 1) * 10}% white`}
                      aria-label={`Tint ${tintHex}`}
                    />
                  );
                })}
              </div>
              <p className="mb-1.5 mt-3 font-mono text-[10px] uppercase tracking-[0.13em] text-mute">Darker · 10% → 90% black</p>
              <div className="grid grid-cols-9 gap-1">
                {shades.map((shade, index) => {
                  const shadeHex = rgbToHex(shade);
                  return (
                    <button
                      key={`shade-${index}`}
                      type="button"
                      className="h-9 rounded-[3px] border border-rule transition hover:scale-105"
                      style={{ backgroundColor: shadeHex }}
                      onClick={() => updateFromRgb(shade)}
                      title={`${shadeHex} · ${(index + 1) * 10}% black`}
                      aria-label={`Shade ${shadeHex}`}
                    />
                  );
                })}
              </div>
            </div>
          </section>

          <ImageSampler onPick={updateFromRgb} />
        </div>

        <div className="flex flex-col gap-4">
          <section className="panel overflow-hidden" aria-label="Contrast checker">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-3">
              <div className="flex items-center gap-2">
                <Contrast size={15} className="text-flame" aria-hidden="true" />
                <p className="field-label">WCAG contrast checker</p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="btn btn-ghost px-2.5 py-1.5 text-[11.5px]"
                  onClick={() => {
                    setFgText(hex);
                    setBgText(hex);
                  }}
                >
                  Reset
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="contrast-fg" className="text-[12px] text-paper-dim">
                    Text colour
                  </label>
                  <div className="mt-1.5 flex items-center gap-2">
                    <input
                      id="contrast-fg-picker"
                      type="color"
                      value={fgHex}
                      onChange={(event) => setFgText(event.target.value)}
                      className="h-9 w-11 shrink-0 cursor-pointer rounded-[3px] border border-rule bg-ink p-1"
                      aria-label="Text colour picker"
                    />
                    <input
                      id="contrast-fg"
                      type="text"
                      value={fgText}
                      onChange={(event) => setFgText(event.target.value)}
                      spellCheck={false}
                      autoComplete="off"
                      className={`input-dark font-mono text-[12.5px] uppercase ${fgParsed ? "" : "border-flame"}`}
                    />
                  </div>
                  <button
                    type="button"
                    className="mt-1.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-mute transition hover:text-flame"
                    onClick={() => setFgText(hex)}
                  >
                    <Pipette size={11} className="mr-1 inline" aria-hidden="true" />
                    Use current colour as text
                  </button>
                </div>
                <div>
                  <label htmlFor="contrast-bg" className="text-[12px] text-paper-dim">
                    Background colour
                  </label>
                  <div className="mt-1.5 flex items-center gap-2">
                    <input
                      id="contrast-bg-picker"
                      type="color"
                      value={bgHex}
                      onChange={(event) => setBgText(event.target.value)}
                      className="h-9 w-11 shrink-0 cursor-pointer rounded-[3px] border border-rule bg-ink p-1"
                      aria-label="Background colour picker"
                    />
                    <input
                      id="contrast-bg"
                      type="text"
                      value={bgText}
                      onChange={(event) => setBgText(event.target.value)}
                      spellCheck={false}
                      autoComplete="off"
                      className={`input-dark font-mono text-[12.5px] uppercase ${bgParsed ? "" : "border-flame"}`}
                    />
                  </div>
                  <button
                    type="button"
                    className="mt-1.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-mute transition hover:text-flame"
                    onClick={() => setBgText(hex)}
                  >
                    <Pipette size={11} className="mr-1 inline" aria-hidden="true" />
                    Use current colour as background
                  </button>
                </div>
              </div>

              <div className="mt-3 flex justify-center">
                <button
                  type="button"
                  className="btn btn-secondary px-3 py-1.5 text-[12px]"
                  onClick={() => {
                    setFgText(bgHex);
                    setBgText(fgHex);
                  }}
                  title="Swap text and background colours"
                >
                  <ArrowLeftRight size={13} aria-hidden="true" />
                  Swap text &amp; background
                </button>
              </div>

              <div
                className="mt-4 rounded-[4px] border border-rule p-4 sm:p-5"
                style={{ backgroundColor: bgHex, color: fgHex }}
                aria-label="Contrast preview"
              >
                <p className="font-display text-[clamp(1.5rem,4vw,2.1rem)] font-extrabold leading-tight tracking-[-0.02em]">
                  Large heading 24px+
                </p>
                <p className="mt-2 text-[16px] leading-relaxed">
                  Normal body text at 16 pixels. The quick brown fox jumps over the lazy dog — 0123456789.
                </p>
                <p className="mt-2 text-[13px] font-semibold uppercase tracking-[0.08em]">
                  Small bold label · 13px
                </p>
              </div>

              <div className="mt-4 rounded-[4px] border border-rule bg-[#070a09] p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="field-label">Contrast ratio</p>
                  <p className="font-mono text-[clamp(1.5rem,4vw,2rem)] font-medium leading-none tabular-nums text-paper">
                    {contrastValid ? `${report.ratio.toFixed(2)} : 1` : "—"}
                  </p>
                </div>
                {!contrastValid && (
                  <p className="mt-1.5 text-[12px] text-amber">
                    One of the colours isn&apos;t a hex value, so the preview is using the last valid pair.
                  </p>
                )}
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {checks.map((check) => (
                    <li
                      key={check.label}
                      className={`flex items-start gap-2 rounded-[3px] border px-2.5 py-2 ${
                        check.pass ? "border-mint/40 bg-mint/10" : "border-rule-soft bg-ink"
                      }`}
                    >
                      <span
                        className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full ${
                          check.pass ? "bg-mint text-ink" : "bg-rule text-mute"
                        }`}
                        aria-hidden="true"
                      >
                        {check.pass ? <Check size={11} strokeWidth={3} /> : <X size={10} strokeWidth={2.5} />}
                      </span>
                      <span className="min-w-0">
                        <span className={`block text-[12.5px] font-medium ${check.pass ? "text-mint" : "text-paper-dim"}`}>
                          {check.label}
                        </span>
                        <span className="block text-[11px] leading-snug text-mute">
                          {check.pass ? "Pass" : "Fail"} · {check.note}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="hint">
                  WCAG 2 compares relative luminance: (lighter + 0.05) ÷ (darker + 0.05). AA is the usual legal target; AAA
                  is stricter. Disabled controls and decorative graphics are exempt.
                </p>
              </div>
            </div>
          </section>

          <section className="panel p-4 sm:p-5" aria-label="Gradient generator">
            <div className="flex items-start gap-2.5">
              <Blend size={16} className="mt-0.5 shrink-0 text-flame" aria-hidden="true" />
              <div>
                <p className="field-label">CSS gradient generator</p>
                <p className="hint mt-0.5">Starts from the current colour. Copy the CSS straight into a stylesheet.</p>
              </div>
            </div>

            <div
              className="mt-3 h-28 rounded-[4px] border border-rule"
              style={{ backgroundImage: gradientCss }}
              data-testid="gradient-preview"
              aria-label="Gradient preview"
            />

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <p className="field-label">From (current colour)</p>
                <div className="mt-1.5 flex items-center gap-2">
                  <span
                    className="inline-block h-9 w-11 shrink-0 rounded-[3px] border border-rule"
                    style={{ backgroundColor: hex }}
                    aria-hidden="true"
                  />
                  <code className="font-mono text-[12.5px] uppercase text-paper">{hex}</code>
                </div>
              </div>
              <div>
                <label htmlFor="gradient-to" className="field-label">
                  To
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    id="gradient-to-picker"
                    type="color"
                    value={gradientToParsed ? rgbToHex(gradientToParsed) : "#6ee7c8"}
                    onChange={(event) => setGradientTo(event.target.value)}
                    className="h-9 w-11 shrink-0 cursor-pointer rounded-[3px] border border-rule bg-ink p-1"
                    aria-label="Gradient end colour picker"
                  />
                  <input
                    id="gradient-to"
                    type="text"
                    value={gradientTo}
                    onChange={(event) => setGradientTo(event.target.value)}
                    spellCheck={false}
                    autoComplete="off"
                    className={`input-dark font-mono text-[12.5px] uppercase ${gradientToParsed ? "" : "border-flame"}`}
                  />
                </div>
              </div>
            </div>
            {!gradientToParsed && (
              <p className="hint text-amber">Enter a valid hex colour for the end stop; the preview keeps the last valid CSS value.</p>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-[12.5px] text-paper-dim">
                <input
                  type="checkbox"
                  checked={gradientViaOn}
                  onChange={(event) => setGradientViaOn(event.target.checked)}
                  className="h-4 w-4 accent-[#ff5a36]"
                />
                Middle stop
              </label>
              {gradientViaOn && (
                <>
                  <input
                    id="gradient-via-picker"
                    type="color"
                    value={gradientViaParsed ? rgbToHex(gradientViaParsed) : "#ffb454"}
                    onChange={(event) => setGradientVia(event.target.value)}
                    className="h-8 w-11 shrink-0 cursor-pointer rounded-[3px] border border-rule bg-ink p-1"
                    aria-label="Gradient middle colour picker"
                  />
                  <code className="font-mono text-[12px] uppercase text-paper-dim">
                    {gradientViaParsed ? rgbToHex(gradientViaParsed) : "—"} · 50%
                  </code>
                </>
              )}
              <div className="seg ml-auto grid-cols-2" role="group" aria-label="Gradient type">
                <button
                  type="button"
                  className="seg-btn"
                  aria-pressed={gradientType === "linear"}
                  onClick={() => setGradientType("linear")}
                >
                  Linear
                </button>
                <button
                  type="button"
                  className="seg-btn"
                  aria-pressed={gradientType === "radial"}
                  onClick={() => setGradientType("radial")}
                >
                  Radial
                </button>
              </div>
            </div>

            {gradientType === "linear" && (
              <div className="mt-3">
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="gradient-angle" className="field-label">
                    Angle
                  </label>
                  <span className="font-mono text-[10.5px] tabular-nums text-mute">{gradientAngle}°</span>
                </div>
                <input
                  id="gradient-angle"
                  type="range"
                  min={0}
                  max={360}
                  step={1}
                  value={gradientAngle}
                  onChange={(event) => setGradientAngle(Number(event.currentTarget.value))}
                  className="range mt-1.5"
                />
              </div>
            )}

            <div className="mt-3 rounded-[3px] border border-rule bg-[#070a09] px-3 py-2.5">
              <code className="block break-all font-mono text-[11.5px] leading-relaxed text-paper" data-testid="gradient-css">
                {gradientCss}
              </code>
            </div>
            <CopyButton text={gradientCss} label="Copy CSS" className="btn btn-secondary mt-2 px-3 py-1.5 text-[12px]" />
          </section>

          <Notice tone="info">
            Conversions are exact sRGB ↔ HSL maths and run in this tab; OKLCH uses the CSS Color 4 reference matrices (D65
            white). Alpha isn&apos;t included: 8-digit hex, <code>rgba()</code> and <code>hsla()</code> inputs are read for
            their colour with alpha dropped. Tints and shades mix in sRGB space, the same way design tools usually do, and
            palette extraction uses median cut over the opaque pixels of an image resized to at most 1400 px.
          </Notice>
        </div>
      </div>
    </ToolFrame>
  );
}
