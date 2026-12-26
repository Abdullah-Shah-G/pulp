import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, LoaderCircle, Maximize2, RotateCcw, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { decodeImage, type DecodedImage } from "../../lib/decode";
import { downloadBlob, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { ACCEPT_IMAGE_FILES, EXPORT_FORMATS, createCanvas, encodeCanvas, exportFormat, type ExportMime } from "../../lib/imageOps";
import { MAX_UPSCALED_PIXELS, nearestResize, planUpscale, smoothSteps, unsharpMask, upscaleName, type UpscaleMethod } from "../../lib/imageResize";
import { createSamplePhoto } from "../../lib/sample";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("image-upscale")!;

interface SourceState {
  name: string;
  size: number;
  image: DecodedImage;
  width: number;
  height: number;
}

interface UpscaleResult {
  url: string;
  blob: Blob;
  name: string;
  width: number;
  height: number;
}

const SCALES = [1.5, 2, 3, 4] as const;

const METHODS: Array<{ value: UpscaleMethod; label: string }> = [
  { value: "smooth", label: "Smooth" },
  { value: "sharp", label: "Smooth + sharpen" },
  { value: "nearest", label: "Nearest neighbour" },
];

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong while reading this image.";
}

/** Draw the source at `targetWidth × targetHeight` using the selected method into a fresh canvas. */
function resizeToCanvas(source: DecodedImage, targetWidth: number, targetHeight: number, method: UpscaleMethod, sharpenAmount: number): HTMLCanvasElement {
  if (method === "nearest") {
    // Get the source pixels at its native size, then resample with nearest neighbour.
    const native = createCanvas(source.width, source.height);
    const nativeContext = native.getContext("2d", { willReadFrequently: true });
    if (!nativeContext) throw new Error("The browser did not provide a 2D canvas context.");
    nativeContext.drawImage(source.source, 0, 0, source.width, source.height);
    const sourcePixels = nativeContext.getImageData(0, 0, source.width, source.height);
    const scaled = nearestResize(sourcePixels.data, source.width, source.height, targetWidth, targetHeight);
    const output = createCanvas(targetWidth, targetHeight);
    const context = output.getContext("2d");
    if (!context) throw new Error("The browser did not provide a 2D canvas context.");
    const imageData = context.createImageData(targetWidth, targetHeight);
    imageData.data.set(scaled);
    context.putImageData(imageData, 0, 0);
    return output;
  }

  // Smooth: draw in steps of at most 2× (each step high-quality bicubic) so large
  // factors keep more detail than one big drawImage.
  let current = createCanvas(source.width, source.height);
  const currentContext = current.getContext("2d");
  if (!currentContext) throw new Error("The browser did not provide a 2D canvas context.");
  currentContext.imageSmoothingEnabled = true;
  currentContext.imageSmoothingQuality = "high";
  currentContext.drawImage(source.source, 0, 0, source.width, source.height);
  const steps = smoothSteps(targetWidth / source.width);
  for (const step of steps) {
    const stepWidth = Math.max(1, Math.round(source.width * step));
    const stepHeight = Math.max(1, Math.round(source.height * step));
    const next = createCanvas(stepWidth, stepHeight);
    const context = next.getContext("2d");
    if (!context) throw new Error("The browser did not provide a 2D canvas context.");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(current, 0, 0, stepWidth, stepHeight);
    current = next;
  }
  if (current.width !== targetWidth || current.height !== targetHeight) {
    const exact = createCanvas(targetWidth, targetHeight);
    const context = exact.getContext("2d");
    if (!context) throw new Error("The browser did not provide a 2D canvas context.");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(current, 0, 0, targetWidth, targetHeight);
    current = exact;
  }
  if (method === "sharp" && sharpenAmount > 0) {
    const context = current.getContext("2d", { willReadFrequently: true });
    if (context) {
      const pixels = context.getImageData(0, 0, current.width, current.height);
      unsharpMask(pixels.data, current.width, current.height, sharpenAmount);
      context.putImageData(pixels, 0, 0);
    }
  }
  return current;
}

export default function UpscaleTool() {
  const [source, setSource] = useState<SourceState | null>(null);
  const [scale, setScale] = useState<number>(2);
  const [method, setMethod] = useState<UpscaleMethod>("smooth");
  const [sharpenAmount, setSharpenAmount] = useState(80);
  const [mime, setMime] = useState<ExportMime>("image/png");
  const [quality, setQuality] = useState(0.92);
  const [busy, setBusy] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<UpscaleResult | null>(null);
  const [previewNote, setPreviewNote] = useState<string | null>(null);

  const previewRef = useRef<HTMLCanvasElement>(null);
  const sourceRef = useRef<SourceState | null>(null);
  const resultRef = useRef<UpscaleResult | null>(null);

  const clearResult = useCallback(() => {
    if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    resultRef.current = null;
    setResult(null);
  }, []);

  useEffect(
    () => () => {
      sourceRef.current?.image.release();
      if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    },
    [],
  );

  const plan = useMemo(() => (source ? planUpscale(source.width, source.height, scale) : null), [source, scale]);

  const loadFile = useCallback(
    async (file: Blob & { name?: string }) => {
      const run = startToolRun(meta.slug, "reading an image");
      setError(null);
      clearResult();
      let decoded: DecodedImage | undefined;
      try {
        decoded = await decodeImage(file);
        run.guard();
        if (decoded.width * decoded.height > 60_000_000) {
          throw new Error("This image is larger than 60 megapixels. Resize it first, then upscale.");
        }
        sourceRef.current?.image.release();
        const next: SourceState = { name: file.name ?? "image", size: file.size, image: decoded, width: decoded.width, height: decoded.height };
        decoded = undefined;
        sourceRef.current = next;
        setSource(next);
      } catch (caught) {
        decoded?.release();
        if (isRunCancelled(caught) || run.cancelled) return;
        setError(errorMessage(caught));
      } finally {
        run.finish();
      }
    },
    [clearResult],
  );

  const handleFiles = useCallback(
    (files: File[]) => {
      const file = files[0];
      if (file) void loadFile(file);
    },
    [loadFile],
  );

  const handleSample = useCallback(async () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "preparing a sample photo");
    setSampleBusy(true);
    try {
      const file = await createSamplePhoto();
      run.guard();
      await loadFile(file);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  }, [loadFile, sampleBusy]);

  // Live preview: upscale a scaled-down copy of the source with the same method
  // so the preview stays quick even for 4× on a large photo.
  useEffect(() => {
    const preview = previewRef.current;
    if (!preview || !source || !plan) return;
    let cancelled = false;
    const maxPreviewWidth = 900;
    const previewScale = Math.min(plan.scale, maxPreviewWidth / source.width);
    const targetW = Math.max(1, Math.round(source.width * previewScale));
    const targetH = Math.max(1, Math.round(source.height * previewScale));
    preview.width = targetW;
    preview.height = targetH;
    const context = preview.getContext("2d");
    if (!context) return;
    setPreviewBusy(true);
    const handle = window.setTimeout(() => {
      if (cancelled) return;
      try {
        const fitted = resizeToCanvas(source.image, targetW, targetH, method, method === "sharp" ? sharpenAmount : 0);
        if (cancelled) return;
        context.clearRect(0, 0, targetW, targetH);
        context.drawImage(fitted, 0, 0);
        setPreviewNote(
          targetW < plan.width
            ? `Preview rendered at ${previewScale.toFixed(2)}× (${targetW} × ${targetH} px) — full ${plan.width} × ${plan.height} px when you save.`
            : `Preview is the full ${plan.width} × ${plan.height} px result, fitted for display.`,
        );
      } catch (caught) {
        if (!cancelled) setPreviewNote(caught instanceof Error ? caught.message : "Couldn't render the preview.");
      } finally {
        if (!cancelled) setPreviewBusy(false);
      }
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [source, plan, method, sharpenAmount]);

  const handleExport = async () => {
    if (!source || !plan || busy) return;
    const run = startToolRun(meta.slug, "upscaling the image");
    setBusy(true);
    setError(null);
    try {
      await new Promise((resolve) => setTimeout(resolve, 20));
      run.guard();
      const canvas = resizeToCanvas(source.image, plan.width, plan.height, method, method === "sharp" ? sharpenAmount : 0);
      run.guard();
      let output = canvas;
      if (mime === "image/jpeg") {
        output = createCanvas(plan.width, plan.height);
        const flat = output.getContext("2d");
        if (!flat) throw new Error("The browser did not provide a 2D canvas context.");
        flat.fillStyle = "#ffffff";
        flat.fillRect(0, 0, output.width, output.height);
        flat.drawImage(canvas, 0, 0);
      }
      const blob = await encodeCanvas(output, mime, quality);
      run.guard();
      clearResult();
      const next: UpscaleResult = {
        url: URL.createObjectURL(blob),
        blob,
        name: upscaleName(safeStem(source.name, "image"), plan.scale, exportFormat(mime).extension),
        width: output.width,
        height: output.height,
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

  const clearSource = () => {
    sourceRef.current?.image.release();
    sourceRef.current = null;
    setSource(null);
    setError(null);
    setPreviewNote(null);
    clearResult();
  };

  const format = exportFormat(mime);
  const megapixels = plan ? (plan.width * plan.height) / 1_000_000 : 0;

  return (
    <ToolFrame meta={meta}>
      {!source || !plan ? (
        <div className="mx-auto max-w-2xl">
          <ToolDrop
            accept={ACCEPT_IMAGE_FILES}
            onFiles={handleFiles}
            title="Drop a photo to upscale"
            hint="1.5× · 2× · 3× · 4× (up to 8× custom) · smooth bicubic steps, unsharp mask or nearest neighbour · up to 60 MP in"
            onSample={() => void handleSample()}
            sampleLabel="Try it with a sample photo"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            Upscaling interpolates existing pixels — it does not invent detail or use AI. Nothing is uploaded.
          </p>
          {error && (
            <Notice tone="error" className="mt-4">
              {error}
            </Notice>
          )}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(300px,0.8fr)]">
          <section className="panel overflow-hidden" aria-label="Upscale preview">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-semibold text-paper" title={source.name}>
                  {source.name}
                </p>
                <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {source.width} × {source.height} px ({((source.width * source.height) / 1_000_000).toFixed(1)} MP) · {formatBytes(source.size)}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="btn btn-ghost px-2.5 py-1.5"
                  onClick={() => {
                    setScale(2);
                    setMethod("smooth");
                    setSharpenAmount(80);
                    clearResult();
                  }}
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  Reset
                </button>
                <button type="button" className="btn btn-ghost px-2.5 py-1.5" onClick={clearSource} aria-label="Choose a different photo" title="Choose a different photo" data-testid="upscale-reset">
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="relative flex min-h-[300px] items-center justify-center bg-[#050807] p-4 sm:p-6">
              <canvas ref={previewRef} className="block h-auto max-h-[620px] w-auto max-w-full rounded-[3px] [image-rendering:auto]" aria-label="Upscaled preview" data-testid="upscale-preview" />
              {previewBusy && (
                <span className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-[2px] border border-rule bg-ink/90 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.1em] text-amber">
                  <LoaderCircle size={11} className="animate-spin" aria-hidden="true" /> Rendering preview
                </span>
              )}
            </div>
            <p className="border-t border-rule-soft px-4 py-2.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-mute" data-testid="upscale-preview-note">
              {previewNote ?? "Preparing preview…"}
            </p>
          </section>

          <aside className="flex flex-col gap-4">
            <section className="panel p-4 sm:p-5">
              <div className="flex items-center gap-2">
                <Maximize2 size={15} className="text-flame" aria-hidden="true" />
                <p className="field-label">Upscale</p>
              </div>

              <p className="field-label mt-3">Scale</p>
              <div className="seg mt-2 grid-cols-4" role="group" aria-label="Upscale factor">
                {SCALES.map((option) => (
                  <button key={option} type="button" className="seg-btn" aria-pressed={scale === option} onClick={() => setScale(option)} data-testid={`upscale-scale-${String(option).replace(".", "_")}`}>
                    {option}×
                  </button>
                ))}
              </div>
              <div className="mt-3">
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor="upscale-custom" className="text-[12.5px] text-paper-dim">
                    Custom scale
                  </label>
                  <span className="font-mono text-[12px] tabular-nums text-paper" data-testid="upscale-scale-value">
                    {plan.scale.toFixed(2).replace(/\.?0+$/, "")}×
                  </span>
                </div>
                <input
                  id="upscale-custom"
                  type="range"
                  min={1}
                  max={8}
                  step={0.25}
                  value={Math.max(1, Math.min(8, scale))}
                  onChange={(event) => setScale(Number(event.currentTarget.value))}
                  className="range mt-1"
                  data-testid="upscale-custom"
                />
              </div>

              <p className="field-label mt-4">Method</p>
              <div className="seg mt-2 grid-cols-3" role="group" aria-label="Upscale method">
                {METHODS.map((option) => (
                  <button key={option.value} type="button" className="seg-btn" aria-pressed={method === option.value} onClick={() => setMethod(option.value)} data-testid={`upscale-method-${option.value}`}>
                    {option.label}
                  </button>
                ))}
              </div>
              {method === "sharp" && (
                <div className="mt-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <label htmlFor="upscale-sharpen" className="text-[12.5px] text-paper-dim">
                      Unsharp amount
                    </label>
                    <span className="font-mono text-[12px] tabular-nums text-paper">{sharpenAmount}%</span>
                  </div>
                  <input id="upscale-sharpen" type="range" min={0} max={200} step={5} value={sharpenAmount} onChange={(event) => setSharpenAmount(Number(event.currentTarget.value))} className="range mt-1" data-testid="upscale-sharpen" />
                </div>
              )}
              <p className="hint mt-2">
                {method === "nearest"
                  ? "Nearest neighbour copies the closest source pixel — crisp hard edges for pixel art, icons and screenshots."
                  : method === "sharp"
                    ? "Multi-step high-quality canvas scaling followed by a 3×3 unsharp mask — crisp edges, but it can add halos if pushed too far."
                    : "Multi-step high-quality canvas scaling in steps of at most 2× (bicubic interpolation). Smooth, slightly soft at large factors."}
              </p>

              <div className="mt-4 rounded-[3px] border border-rule bg-ink-2/50 px-3 py-2.5 text-[12px] leading-relaxed text-paper-dim" data-testid="upscale-plan">
                <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">Output</p>
                <p className="mt-1 text-paper" data-testid="upscale-output-dims">
                  {plan.width} × {plan.height} px · {megapixels.toFixed(1)} MP
                </p>
                <p className="mt-0.5 font-mono text-[10.5px] text-mute">
                  {source.width} × {source.height} → {plan.width} × {plan.height} ({plan.scale.toFixed(2).replace(/\.?0+$/, "")}×)
                </p>
                {plan.clamped && (
                  <p className="mt-1.5 text-amber" data-testid="upscale-clamped">
                    Capped at {(MAX_UPSCALED_PIXELS / 1_000_000).toFixed(0)} MP output: {plan.requestedScale}× would be {Math.round(source.width * plan.requestedScale)} × {Math.round(source.height * plan.requestedScale)} px, so this runs at {plan.scale.toFixed(2).replace(/\.?0+$/, "")}× instead.
                  </p>
                )}
              </div>

              <p className="field-label mt-5">Export format</p>
              <div className="seg mt-2 grid-cols-3" role="group" aria-label="Export format">
                {EXPORT_FORMATS.map((entry) => (
                  <button key={entry.mime} type="button" className="seg-btn" aria-pressed={mime === entry.mime} onClick={() => setMime(entry.mime)} data-testid={`upscale-format-${entry.mime.split("/")[1]}`}>
                    {entry.label}
                  </button>
                ))}
              </div>
              <div className="mt-4">
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor="upscale-quality" className="text-[12px] text-paper-dim">
                    Quality
                  </label>
                  <span className="font-mono text-[12px] tabular-nums text-paper">{format.lossless ? "Lossless" : `${Math.round(quality * 100)} / 100`}</span>
                </div>
                <input id="upscale-quality" type="range" min={10} max={100} step={1} value={Math.round(quality * 100)} disabled={format.lossless} onChange={(event) => setQuality(Number(event.target.value) / 100)} className={`range mt-1 ${format.lossless ? "opacity-40" : ""}`} />
              </div>

              <button type="button" className="btn btn-primary mt-5 w-full" onClick={() => void handleExport()} disabled={busy} data-testid="upscale-save">
                {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <Download size={16} strokeWidth={2.3} aria-hidden="true" />}
                {busy ? "Upscaling…" : `Save ${plan.width} × ${plan.height} ${format.label}`}
              </button>
            </section>

            {error && <Notice tone="error">{error}</Notice>}

            {result && (
              <section className="panel overflow-hidden" aria-label="Upscaled result" data-testid="upscale-saved">
                <img loading="lazy" decoding="async" src={result.url} alt="Upscaled result" className="max-h-56 w-full bg-[#050807] object-contain" />
                <div className="flex items-center justify-between gap-3 border-t border-rule-soft px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-[11px] text-paper-dim" title={result.name}>
                      {result.name}
                    </p>
                    <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute" data-testid="upscale-saved-detail">
                      {result.width} × {result.height} px · {formatBytes(result.blob.size)}
                    </p>
                  </div>
                  <button type="button" className="btn btn-secondary px-3 py-2 text-[12.5px]" onClick={() => downloadBlob(result.blob, result.name)}>
                    <Download size={14} aria-hidden="true" />
                    Save again
                  </button>
                </div>
              </section>
            )}

            <Notice tone="warn">
              <p className="font-medium">Honest notes</p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
                <li>
                  <strong className="font-semibold text-paper">This is interpolation, not AI.</strong> Smooth and Smooth + sharpen resample existing pixels with the
                  browser&apos;s bicubic filter (in ≤2× steps) and an optional unsharp mask; no new detail is invented, and very low-resolution sources still look soft.
                </li>
                <li>Nearest neighbour keeps hard edges for pixel art and icons; photos look blocky with it.</li>
                <li>Output is capped at {MAX_UPSCALED_PIXELS / 1_000_000} megapixels (and 8×) so the tab stays responsive; lower the scale to stay under it.</li>
                <li>Caps: up to 60 MP input; JPEG flattens transparency onto white. Everything runs in this tab.</li>
              </ul>
            </Notice>
          </aside>
        </div>
      )}
    </ToolFrame>
  );
}
