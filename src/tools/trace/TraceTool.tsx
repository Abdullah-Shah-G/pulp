import { useCallback, useEffect, useRef, useState } from "react";
import { Download, LoaderCircle, Spline, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { decodeImage, type DecodedImage } from "../../lib/decode";
import { downloadBlob, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { ACCEPT_IMAGE_FILES } from "../../lib/imageOps";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { traceGridSize, traceImageToSvg } from "../../lib/trace";
import { getTool } from "../registry";

const meta = getTool("image-trace")!;

const MIN_COLORS = 2;
const MAX_COLORS = 24;
const DEFAULT_COLORS = 6;
const MIN_DETAIL = 32;
const MAX_DETAIL = 256;
const DEFAULT_DETAIL = 128;
const MAX_PIXELS = 100_000_000;

interface SourceState {
  name: string;
  size: number;
  width: number;
  height: number;
  image: DecodedImage;
}

interface TraceOutput {
  url: string;
  blob: Blob;
  svg: string;
  palette: string[];
  paths: number;
  gridWidth: number;
  gridHeight: number;
  sourceWidth: number;
  sourceHeight: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong while tracing this image.";
}

/** A graphic sample drawn on a local canvas — flat shapes and a gradient to trace. */
async function createSampleTraceImage(): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = 360;
  canvas.height = 270;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available in this browser.");
  const sky = ctx.createLinearGradient(0, 0, 0, 270);
  sky.addColorStop(0, "#ffb454");
  sky.addColorStop(1, "#ff5a36");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 360, 270);
  ctx.fillStyle = "#0c100f";
  ctx.beginPath();
  ctx.moveTo(0, 270);
  ctx.lineTo(95, 95);
  ctx.lineTo(165, 175);
  ctx.lineTo(235, 70);
  ctx.lineTo(360, 270);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#f4f1e6";
  ctx.beginPath();
  ctx.arc(285, 58, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#6ee7c8";
  ctx.fillRect(24, 24, 74, 26);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => (result ? resolve(result) : reject(new Error("Couldn't render the sample."))), "image/png");
  });
  return new File([blob], "allforone-sample-trace.png", { type: "image/png", lastModified: Date.now() });
}

export default function TraceTool() {
  const [source, setSource] = useState<SourceState | null>(null);
  const [colors, setColors] = useState(DEFAULT_COLORS);
  const [detail, setDetail] = useState(DEFAULT_DETAIL);
  const [result, setResult] = useState<TraceOutput | null>(null);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sourceRef = useRef<SourceState | null>(null);
  const resultRef = useRef<TraceOutput | null>(null);

  const clearResult = useCallback(() => {
    if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    resultRef.current = null;
    setResult(null);
  }, []);

  const releaseSource = useCallback(() => {
    sourceRef.current?.image.release();
    sourceRef.current = null;
  }, []);

  useEffect(
    () => () => {
      releaseSource();
      if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    },
    [releaseSource],
  );

  const traceWith = useCallback(async (src: SourceState, colorCount: number, maxSide: number) => {
    const run = startToolRun(meta.slug, "tracing an image to SVG");
    setBusy(true);
    setError(null);
    try {
      const grid = traceGridSize(src.width, src.height, maxSide);
      const canvas = document.createElement("canvas");
      canvas.width = grid.width;
      canvas.height = grid.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Canvas is not available in this browser.");
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.clearRect(0, 0, grid.width, grid.height);
      ctx.drawImage(src.image.source, 0, 0, grid.width, grid.height);
      run.guard();

      // Give the browser a frame to paint the busy state before the CPU-bound trace.
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      run.guard();

      const pixels = ctx.getImageData(0, 0, grid.width, grid.height).data;
      const traced = traceImageToSvg(pixels, grid.width, grid.height, { colors: colorCount });
      run.guard();

      const blob = new Blob([traced.svg], { type: "image/svg+xml" });
      const url = URL.createObjectURL(blob);
      if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
      const next: TraceOutput = {
        url,
        blob,
        svg: traced.svg,
        palette: traced.palette,
        paths: traced.paths,
        gridWidth: grid.width,
        gridHeight: grid.height,
        sourceWidth: src.width,
        sourceHeight: src.height,
      };
      resultRef.current = next;
      setResult(next);
      canvas.width = 0;
      canvas.height = 0;
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  }, []);

  const loadSource = useCallback(
    async (file: Blob & { name?: string }) => {
      const run = startToolRun(meta.slug, "reading an image");
      setError(null);
      clearResult();
      let decoded: DecodedImage | undefined;
      try {
        decoded = await decodeImage(file);
        run.guard();
        if (decoded.width * decoded.height > MAX_PIXELS) {
          throw new Error("This image is larger than 100 megapixels. Resize it first, then trace.");
        }
        releaseSource();
        const next: SourceState = {
          name: file.name ?? "image",
          size: file.size,
          width: decoded.width,
          height: decoded.height,
          image: decoded,
        };
        decoded = undefined;
        sourceRef.current = next;
        setSource(next);
        run.finish();
        await traceWith(next, colors, detail);
      } catch (caught) {
        decoded?.release();
        if (isRunCancelled(caught) || run.cancelled) return;
        setError(errorMessage(caught));
      } finally {
        run.finish();
      }
    },
    [clearResult, colors, detail, releaseSource, traceWith],
  );

  const handleSample = useCallback(async () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "preparing a sample image");
    setSampleBusy(true);
    try {
      const file = await createSampleTraceImage();
      run.guard();
      run.finish();
      await loadSource(file);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  }, [loadSource, sampleBusy]);

  const chooseAnother = () => {
    clearResult();
    releaseSource();
    setSource(null);
    setError(null);
  };

  const changeColors = (next: number) => {
    const clamped = Math.min(MAX_COLORS, Math.max(MIN_COLORS, next));
    setColors(clamped);
    if (sourceRef.current && !busy) void traceWith(sourceRef.current, clamped, detail);
  };

  const changeDetail = (next: number) => {
    const clamped = Math.min(MAX_DETAIL, Math.max(MIN_DETAIL, next));
    setDetail(clamped);
    if (sourceRef.current && !busy) void traceWith(sourceRef.current, colors, clamped);
  };

  const download = () => {
    if (!result || !source) return;
    downloadBlob(result.blob, `${safeStem(source.name, "image")}-trace.svg`);
  };

  return (
    <ToolFrame meta={meta}>
      {!source ? (
        <div className="mx-auto max-w-2xl">
          <ToolDrop
            accept={ACCEPT_IMAGE_FILES}
            onFiles={(files) => {
              const file = files[0];
              if (file) void loadSource(file);
            }}
            title="Drop an image to trace"
            hint="JPEG · PNG · WebP · GIF · BMP · AVIF · SVG · stays on this device"
            onSample={() => void handleSample()}
            sampleLabel="Try it with a sample graphic"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            Quantises the image to a small palette and traces flat-colour shapes into a scalable SVG. Up to 100
            megapixels in, traced on a grid of at most {MAX_DETAIL} px.
          </p>
          {error && (
            <Notice tone="error" className="mt-4">
              {error}
            </Notice>
          )}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(300px,0.85fr)]">
          <div className="flex flex-col gap-4">
            <section className="panel overflow-hidden" aria-label="Traced SVG preview">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                    <Spline size={15} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-semibold text-paper" title={source.name}>
                      {source.name}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                      {source.width} × {source.height} px · {formatBytes(source.size)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost shrink-0 px-2.5 py-1.5"
                  onClick={chooseAnother}
                  aria-label="Choose a different image"
                  title="Choose a different image"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
              <div
                className="flex min-h-[260px] items-center justify-center p-4 sm:p-6"
                style={{
                  backgroundColor: "#070a09",
                  backgroundImage:
                    "linear-gradient(45deg, #121816 25%, transparent 25%), linear-gradient(-45deg, #121816 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #121816 75%), linear-gradient(-45deg, transparent 75%, #121816 75%)",
                  backgroundSize: "18px 18px",
                  backgroundPosition: "0 0, 0 9px, 9px -9px, -9px 0",
                }}
              >
                {result ? (
                  <img loading="lazy" decoding="async"
                    src={result.url}
                    alt="Traced SVG preview"
                    data-testid="trace-preview"
                    className="block h-auto max-h-[560px] w-auto max-w-full rounded-[2px]"
                  />
                ) : (
                  <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-mute">
                    <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                    Tracing…
                  </span>
                )}
              </div>
            </section>

            {result && (
              <section className="panel overflow-hidden" aria-label="SVG export">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="field-label">Traced SVG</p>
                    <p className="mt-1 font-mono text-[11.5px] text-paper-dim">
                      {result.gridWidth} × {result.gridHeight} grid · {result.palette.length}{" "}
                      {result.palette.length === 1 ? "colour" : "colours"} · {result.paths}{" "}
                      {result.paths === 1 ? "shape" : "shapes"} · {formatBytes(result.blob.size)}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary shrink-0 px-3 py-2 text-[12.5px]"
                    onClick={download}
                  >
                    <Download size={14} aria-hidden="true" />
                    Save SVG
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 border-t border-rule-soft px-4 py-3" aria-label="Traced palette">
                  {result.palette.map((color) => (
                    <span
                      key={color}
                      className="inline-flex items-center gap-1.5 rounded-full border border-rule px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-paper-dim"
                    >
                      <span
                        className="inline-block h-3 w-3 rounded-[2px] border border-rule"
                        style={{ backgroundColor: color }}
                        aria-hidden="true"
                      />
                      {color}
                    </span>
                  ))}
                </div>
              </section>
            )}
          </div>

          <aside className="flex flex-col gap-4">
            <section className="panel p-4 sm:p-5">
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor="trace-colors" className="field-label">
                  Colours
                </label>
                <span className="font-mono text-[10.5px] tabular-nums text-mute">{colors}</span>
              </div>
              <input
                id="trace-colors"
                type="range"
                min={MIN_COLORS}
                max={MAX_COLORS}
                step={1}
                value={colors}
                onChange={(event) => changeColors(Number(event.currentTarget.value))}
                disabled={busy}
                className="range mt-1.5"
              />
              <p className="mt-1.5 text-[12px] leading-relaxed text-paper-dim">
                Fewer colours make a logo-like poster; more keep detail at the cost of extra paths. {MIN_COLORS}–
                {MAX_COLORS}.
              </p>

              <div className="mt-4 flex items-baseline justify-between gap-3">
                <label htmlFor="trace-detail" className="field-label">
                  Trace grid
                </label>
                <span className="font-mono text-[10.5px] tabular-nums text-mute">{detail} px</span>
              </div>
              <input
                id="trace-detail"
                type="range"
                min={MIN_DETAIL}
                max={MAX_DETAIL}
                step={16}
                value={detail}
                onChange={(event) => changeDetail(Number(event.currentTarget.value))}
                disabled={busy}
                className="range mt-1.5"
              />
              <p className="mt-1.5 text-[12px] leading-relaxed text-paper-dim">
                Longest side of the pixel grid that gets traced. Larger grids capture finer edges; the SVG stays sharp at
                any size.
              </p>

              <div className="mt-4 flex items-center justify-between gap-3 border-t border-rule-soft pt-3">
                <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {busy ? "Tracing on this device…" : "Traced on this device"}
                </span>
                {busy && <LoaderCircle size={14} className="animate-spin text-flame" aria-hidden="true" />}
              </div>
              {error && (
                <Notice tone="error" className="mt-3">
                  {error}
                </Notice>
              )}
            </section>

            <Notice tone="warn">
              <p className="font-medium">A trace, not magic</p>
              <p className="mt-1 text-paper-dim">
                Each colour layer is traced from pixel boundaries, so edges are crisp flat shapes — not smooth curves,
                gradients, fonts or layers. Text becomes blobs at this palette size, and transparent pixels stay
                transparent. Best for logos, icons, pixel art and bold illustrations; photos turn poster-like. For a
                smooth image, use the Image converter or Image press.
              </p>
            </Notice>
          </aside>
        </div>
      )}
    </ToolFrame>
  );
}
