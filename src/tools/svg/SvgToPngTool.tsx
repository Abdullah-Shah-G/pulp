import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, ImageDown, LoaderCircle, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadBlob, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { createCanvas } from "../../lib/imageOps";
import { parseSvgInfo, type SvgInfo } from "../../lib/svgInfo";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("svg-to-png")!;
const WIDTH_PRESETS = [256, 512, 1024, 2048];
const MAX_SIDE = 4096;

const SAMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect x="22" y="22" width="468" height="468" rx="104" fill="#121816"/>
  <rect x="96" y="96" width="320" height="320" rx="56" fill="none" stroke="#ff5a36" stroke-width="46"/>
  <rect x="186" y="186" width="140" height="140" rx="26" fill="#f4f1e6"/>
  <circle cx="256" cy="256" r="24" fill="#6ee7c8"/>
  <text x="256" y="458" text-anchor="middle" font-family="Arial, sans-serif" font-size="36" font-weight="700" fill="#f4f1e6">ALL FOR ONE</text>
</svg>`;

interface SvgSource {
  name: string;
  size: number;
  markup: string;
  url: string;
  info: SvgInfo;
}

interface RasterResult {
  url: string;
  blob: Blob;
  name: string;
  width: number;
  height: number;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("This SVG could not be loaded. Check that it is valid XML."));
    image.src = url;
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "This SVG could not be rasterised.";
}

export default function SvgToPngTool() {
  const [source, setSource] = useState<SvgSource | null>(null);
  const [width, setWidth] = useState(1024);
  const [background, setBackground] = useState<"transparent" | "paper" | "ink" | "custom">("transparent");
  const [customColor, setCustomColor] = useState("#ff5a36");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RasterResult | null>(null);
  const sourceRef = useRef<SvgSource | null>(null);
  const resultRef = useRef<RasterResult | null>(null);

  const releaseResult = useCallback(() => {
    if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    resultRef.current = null;
    setResult(null);
  }, []);

  useEffect(
    () => () => {
      if (sourceRef.current) URL.revokeObjectURL(sourceRef.current.url);
      if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    },
    [],
  );

  const adoptSvg = useCallback(
    (name: string, size: number, markup: string) => {
      if (!/<svg\b/i.test(markup)) {
        setError("That file doesn't contain an <svg> element.");
        return;
      }
      const info = parseSvgInfo(markup);
      if (!info) {
        setError("This SVG has no readable <svg> root element.");
        return;
      }
      if (sourceRef.current) URL.revokeObjectURL(sourceRef.current.url);
      releaseResult();
      const url = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml" }));
      const next: SvgSource = { name, size, markup, url, info };
      sourceRef.current = next;
      setSource(next);
      setError(null);
      const suggested = Math.round(Math.min(MAX_SIDE, Math.max(64, info.intrinsicWidth)));
      setWidth(suggested >= 64 ? suggested : 1024);
    },
    [releaseResult],
  );

  const handleFiles = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      setError("That SVG is larger than 20 MB — that is unusual for vector art.");
      return;
    }
    const run = startToolRun(meta.slug, "reading an SVG");
    try {
      const markup = await file.text();
      run.guard();
      adoptSvg(file.name, file.size, markup);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
    }
  };

  const loadSample = () => {
    adoptSvg("allforone-sample.svg", new Blob([SAMPLE_SVG]).size, SAMPLE_SVG);
  };

  const height = useMemo(() => {
    if (!source) return 1;
    return Math.max(1, Math.round(width / source.info.aspect));
  }, [source, width]);

  const widthValid = Number.isFinite(width) && width >= 16 && width <= MAX_SIDE && height <= MAX_SIDE;

  const fillColour =
    background === "paper" ? "#f4f1e6" : background === "ink" ? "#0c100f" : background === "custom" ? customColor : null;

  const clearSource = () => {
    if (sourceRef.current) URL.revokeObjectURL(sourceRef.current.url);
    sourceRef.current = null;
    setSource(null);
    setError(null);
    releaseResult();
  };

  const rasterise = async () => {
    if (!source || busy || !widthValid) return;
    const run = startToolRun(meta.slug, "rasterising the SVG");
    setBusy(true);
    setError(null);
    try {
      const image = await loadImage(source.url);
      run.guard();
      const canvas = createCanvas(width, height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("The browser did not provide a 2D canvas context.");
      if (fillColour) {
        context.fillStyle = fillColour;
        context.fillRect(0, 0, width, height);
      }
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, width, height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      run.guard();
      if (!blob) throw new Error("The browser could not encode this PNG.");
      releaseResult();
      const next: RasterResult = {
        url: URL.createObjectURL(blob),
        blob,
        name: `${safeStem(source.name, "image")}-${width}px.png`,
        width,
        height,
      };
      resultRef.current = next;
      setResult(next);
      downloadBlob(blob, next.name);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  return (
    <ToolFrame meta={meta}>
      {!source ? (
        <div className="mx-auto max-w-2xl">
          <ToolDrop
            accept="image/svg+xml,.svg"
            onFiles={(files) => void handleFiles(files)}
            title="Drop an SVG to rasterise"
            hint=".svg · up to 20 MB"
            icon={<ImageDown size={18} strokeWidth={2.2} aria-hidden="true" />}
            onSample={loadSample}
            sampleLabel="Try a sample SVG"
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            SVG scripts never run, and external images or web fonts inside the SVG are not fetched — inline them
            first.
          </p>
          {error && (
            <Notice tone="error" className="mt-4">
              {error}
            </Notice>
          )}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(300px,0.8fr)]">
          <section className="panel overflow-hidden" aria-label="SVG preview">
            <div className="flex items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-semibold text-paper" title={source.name}>
                  {source.name}
                </p>
                <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {Math.round(source.info.intrinsicWidth)} × {Math.round(source.info.intrinsicHeight)} ·{" "}
                  {formatBytes(source.size)}
                  {source.info.hasViewBox ? " · viewBox" : ""}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost px-2.5 py-1.5"
                onClick={clearSource}
                aria-label="Choose a different SVG"
                title="Choose a different SVG"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <div
              className="flex min-h-[280px] items-center justify-center overflow-hidden bg-[#050807] p-6"
              style={{
                backgroundImage:
                  "linear-gradient(45deg, rgba(244,241,230,0.06) 25%, transparent 25%, transparent 75%, rgba(244,241,230,0.06) 75%), linear-gradient(45deg, rgba(244,241,230,0.06) 25%, transparent 25%, transparent 75%, rgba(244,241,230,0.06) 75%)",
                backgroundSize: "22px 22px",
                backgroundPosition: "0 0, 11px 11px",
              }}
            >
              <img loading="lazy" decoding="async"
                src={source.url}
                alt="SVG preview"
                className="max-h-[480px] max-w-full object-contain"
                draggable={false}
              />
            </div>
          </section>

          <aside className="flex flex-col gap-4">
            <section className="panel p-4 sm:p-5">
              <p className="field-label">Output width · px</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {WIDTH_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className="chip px-3 py-1.5"
                    aria-pressed={width === preset}
                    onClick={() => setWidth(preset)}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <input
                type="number"
                min={16}
                max={MAX_SIDE}
                step={1}
                value={Number.isFinite(width) ? width : ""}
                onChange={(event) => setWidth(Math.round(Number(event.target.value)))}
                aria-label="Output width in pixels"
                className="input-dark mt-2.5 font-mono tabular-nums"
              />
              <p className="hint">
                {widthValid
                  ? `Output: ${width} × ${height} px`
                  : `Width and height must stay between 16 and ${MAX_SIDE} px.`}
              </p>

              <p className="field-label mt-5">Background</p>
              <div className="seg mt-2 grid-cols-4" role="group" aria-label="Background">
                {(
                  [
                    ["transparent", "None"],
                    ["paper", "Paper"],
                    ["ink", "Ink"],
                    ["custom", "Custom"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className="seg-btn"
                    aria-pressed={background === value}
                    onClick={() => setBackground(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {background === "custom" && (
                <div className="mt-2.5 flex items-center gap-2.5">
                  <input
                    type="color"
                    value={customColor}
                    onChange={(event) => setCustomColor(event.target.value)}
                    aria-label="Custom background colour"
                    className="h-9 w-12 cursor-pointer rounded-[3px] border border-rule bg-ink p-1"
                  />
                  <input
                    type="text"
                    value={customColor}
                    onChange={(event) => setCustomColor(event.target.value)}
                    aria-label="Custom background hex colour"
                    className="input-dark font-mono uppercase"
                    spellCheck={false}
                  />
                </div>
              )}
              {background === "transparent" && (
                <p className="hint">Transparent PNGs look great in apps; pick Paper for a solid, printable background.</p>
              )}

              <button
                type="button"
                className="btn btn-primary mt-5 w-full"
                onClick={() => void rasterise()}
                disabled={busy || !widthValid}
              >
                {busy ? (
                  <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Download size={16} strokeWidth={2.3} aria-hidden="true" />
                )}
                {busy ? "Rasterising…" : `Rasterise & save PNG (${width} × ${height})`}
              </button>
            </section>

            {error && <Notice tone="error">{error}</Notice>}

            {result && (
              <section className="panel overflow-hidden" aria-label="PNG result">
                <div
                  className="flex max-h-56 items-center justify-center bg-[#050807] p-4"
                  style={{
                    backgroundImage:
                      "linear-gradient(45deg, rgba(244,241,230,0.06) 25%, transparent 25%, transparent 75%, rgba(244,241,230,0.06) 75%), linear-gradient(45deg, rgba(244,241,230,0.06) 25%, transparent 25%, transparent 75%, rgba(244,241,230,0.06) 75%)",
                    backgroundSize: "18px 18px",
                    backgroundPosition: "0 0, 9px 9px",
                  }}
                >
                  <img loading="lazy" decoding="async" src={result.url} alt="Rasterised PNG" className="max-h-48 max-w-full object-contain" />
                </div>
                <div className="flex items-center justify-between gap-3 border-t border-rule-soft px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-[11px] text-paper-dim" title={result.name}>
                      {result.name}
                    </p>
                    <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                      {result.width} × {result.height} px · {formatBytes(result.blob.size)}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary px-3 py-2 text-[12.5px]"
                    onClick={() => downloadBlob(result.blob, result.name)}
                  >
                    <Download size={14} aria-hidden="true" />
                    Save again
                  </button>
                </div>
              </section>
            )}
          </aside>
        </div>
      )}
    </ToolFrame>
  );
}
