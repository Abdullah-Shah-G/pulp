import { useState } from "react";
import { ChevronDown, FileArchive, LoaderCircle, SlidersHorizontal, Trash2 } from "lucide-react";
import type { BenchStats } from "../hooks/usePressBench";
import { formatBytes } from "../lib/format";
import type { CompressSettings, OutputFormat, SizeMode } from "../lib/types";

interface ConsoleProps {
  settings: CompressSettings;
  onChange: (patch: Partial<CompressSettings>) => void;
  stats: BenchStats;
  zipping: boolean;
  onDownloadAll: () => void;
  onClear: () => void;
}

const FORMATS: Array<{ value: OutputFormat; label: string }> = [
  { value: "keep", label: "Keep" },
  { value: "jpeg", label: "JPEG" },
  { value: "webp", label: "WebP" },
  { value: "png", label: "PNG" },
];

const EDGES: Array<{ value: number | null; label: string; short: string }> = [
  { value: null, label: "Original", short: "Original size" },
  { value: 2560, label: "2560", short: "2560 px" },
  { value: 1920, label: "1920", short: "1920 px" },
  { value: 1280, label: "1280", short: "1280 px" },
  { value: 800, label: "800", short: "800 px" },
];

const MODES: Array<{ value: SizeMode; label: string }> = [
  { value: "quality", label: "Quality" },
  { value: "target", label: "Target size" },
];

const FORMAT_HINTS: Record<OutputFormat, string> = {
  keep: "Keeps each photo's own format. PNG is lossless, so quality never applies to it.",
  jpeg: "Opens everywhere. No transparency — clear pixels are painted white.",
  webp: "Smaller than JPEG at the same quality, and keeps transparency.",
  png: "Lossless and large. Quality doesn't apply — switch to target size to shrink PNGs.",
};

function TargetSizeField({
  valueKb,
  onChange,
}: {
  valueKb: number;
  onChange: (patch: Partial<CompressSettings>) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const presets = [100, 300, 500, 1000];

  return (
    <div>
      <div className="relative">
        <input
          type="number"
          inputMode="numeric"
          min={10}
          max={10000}
          step={10}
          aria-label="Target size in kilobytes"
          className="field-dark"
          value={draft ?? String(valueKb)}
          onChange={(event) => {
            const raw = event.target.value;
            setDraft(raw);
            const parsed = Number(raw);
            if (raw.trim() !== "" && Number.isFinite(parsed) && parsed >= 10 && parsed <= 10000) {
              onChange({ targetKb: Math.round(parsed) });
            }
          }}
          onBlur={() => setDraft(null)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center font-mono text-[11px] uppercase tracking-[0.1em] text-mute">
          KB
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {presets.map((kb) => (
          <button
            key={kb}
            type="button"
            className="chip"
            onClick={() => {
              setDraft(null);
              onChange({ targetKb: kb });
            }}
          >
            {kb >= 1000 ? "1 MB" : `${kb} KB`}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function Console({
  settings,
  onChange,
  stats,
  zipping,
  onDownloadAll,
  onClear,
}: ConsoleProps) {
  const [open, setOpen] = useState(false);
  const qualityDisabled = settings.format === "png";
  const qualityValue = Math.round(settings.quality * 100);
  const grew = stats.savedBytes < 0;
  const savedLabel = grew
    ? `+${Math.max(1, Math.abs(stats.savedPercent))}%`
    : `${stats.savedPercent}%`;

  return (
    <section className="panel" aria-label="Press console">
      <div className="flex items-center justify-between gap-3 border-b border-rule-soft px-5 py-3">
        <h2 className="flex items-center gap-2 font-mono text-[10px] font-normal uppercase tracking-[0.2em] text-mute">
          <SlidersHorizontal size={12} aria-hidden="true" />
          Press console
        </h2>
        <p className="hidden font-mono text-[10px] uppercase tracking-[0.14em] text-mute md:block">
          Changes re-press every photo
        </p>
        <button
          type="button"
          className="btn btn-ghost px-2.5 py-1.5 text-[12px] md:hidden"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls="press-settings"
        >
          {open ? "Hide settings" : "Settings"}
          <ChevronDown
            size={14}
            className={open ? "rotate-180 transition-transform" : "transition-transform"}
            aria-hidden="true"
          />
        </button>
      </div>

      <div
        id="press-settings"
        className={`${open ? "grid" : "hidden"} gap-x-8 gap-y-6 px-5 py-5 md:grid md:grid-cols-3`}
      >
        <div>
          <p className="field-label" id="format-label">
            Output format
          </p>
          <div className="seg mt-2 grid-cols-4" role="group" aria-labelledby="format-label">
            {FORMATS.map((format) => (
              <button
                key={format.value}
                type="button"
                className="seg-btn"
                aria-pressed={settings.format === format.value}
                onClick={() => onChange({ format: format.value })}
              >
                {format.label}
              </button>
            ))}
          </div>
          <p className="hint">{FORMAT_HINTS[settings.format]}</p>
        </div>

        <div>
          <p className="field-label" id="edge-label">
            Longest edge · px
          </p>
          <div className="seg mt-2 grid-cols-5" role="group" aria-labelledby="edge-label">
            {EDGES.map((edge) => (
              <button
                key={edge.label}
                type="button"
                className="seg-btn"
                aria-pressed={settings.maxEdge === edge.value}
                title={edge.short}
                onClick={() => onChange({ maxEdge: edge.value })}
              >
                {edge.label}
              </button>
            ))}
          </div>
          <p className="hint">Never upscales. Original keeps the uploaded dimensions.</p>
        </div>

        <div>
          <p className="field-label" id="mode-label">
            Press mode
          </p>
          <div className="seg mt-2 grid-cols-2" role="group" aria-labelledby="mode-label">
            {MODES.map((mode) => (
              <button
                key={mode.value}
                type="button"
                className="seg-btn"
                aria-pressed={settings.mode === mode.value}
                onClick={() => onChange({ mode: mode.value })}
              >
                {mode.label}
              </button>
            ))}
          </div>

          {settings.mode === "quality" ? (
            <div className="mt-3">
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor="quality-range" className="text-[12px] text-paper-dim">
                  JPEG / WebP quality
                </label>
                <span className="flex items-baseline gap-1">
                  <span className="font-display text-[26px] font-extrabold leading-none tracking-[-0.03em] text-paper tabular-nums">
                    {qualityValue}
                  </span>
                  <span className="font-mono text-[10px] text-mute">/ 100</span>
                </span>
              </div>
              <input
                id="quality-range"
                type="range"
                min={10}
                max={100}
                step={1}
                value={qualityValue}
                disabled={qualityDisabled}
                onChange={(event) => onChange({ quality: Number(event.target.value) / 100 })}
                className={`range mt-1 ${qualityDisabled ? "opacity-40" : ""}`}
              />
              <p className="hint">
                {qualityDisabled
                  ? "PNG is lossless — pick another format or use target size."
                  : "Higher keeps more detail. PNG output ignores quality."}
              </p>
            </div>
          ) : (
            <div className="mt-3">
              <span className="text-[12px] text-paper-dim">Target size</span>
              <div className="mt-1">
                <TargetSizeField valueKb={settings.targetKb} onChange={onChange} />
              </div>
              <p className="hint">
                Finds the best quality that fits; PNGs shrink in dimensions instead.
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-4 border-t border-rule-soft bg-ink-2/70 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
          <div>
            <p className="field-label">Total before → after</p>
            <p className="mt-1 font-mono text-[15px] tabular-nums text-paper">
              {stats.ready > 0 ? (
                <>
                  {formatBytes(stats.originalBytes)} <span className="text-mute">→</span>{" "}
                  <span className="font-medium text-mint">{formatBytes(stats.outputBytes)}</span>
                </>
              ) : (
                <span className="text-mute">Waiting for the first result…</span>
              )}
            </p>
          </div>

          {stats.ready > 0 && (
            <div>
              <p className="field-label">{grew ? "Grew" : "Saved"}</p>
              <p
                className={`mt-1 font-display text-[24px] font-extrabold leading-none tracking-[-0.03em] tabular-nums ${
                  grew ? "text-amber" : "text-mint"
                }`}
              >
                {savedLabel}
              </p>
            </div>
          )}

          <div>
            <p className="field-label">Tray</p>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[12px] text-paper-dim">
              <span className="tabular-nums">
                {stats.total} {stats.total === 1 ? "photo" : "photos"}
              </span>
              {stats.pending > 0 && (
                <span className="inline-flex items-center gap-1 text-flame">
                  <LoaderCircle size={12} className="animate-spin" aria-hidden="true" />
                  Pressing {stats.pending}…
                </span>
              )}
              {stats.failed > 0 && (
                <span className="text-amber">
                  {stats.failed} failed
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn btn-primary flex-1 sm:flex-none"
            onClick={onDownloadAll}
            disabled={stats.ready === 0 || zipping}
          >
            {zipping ? (
              <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
            ) : (
              <FileArchive size={16} strokeWidth={2.2} aria-hidden="true" />
            )}
            {zipping ? "Zipping…" : stats.ready === 1 ? "Save photo" : "Download .zip"}
          </button>
          <button
            type="button"
            className="btn btn-secondary flex-1 sm:flex-none"
            onClick={onClear}
            disabled={stats.total === 0}
          >
            <Trash2 size={15} strokeWidth={2.2} aria-hidden="true" />
            Clear
          </button>
        </div>
      </div>
    </section>
  );
}
