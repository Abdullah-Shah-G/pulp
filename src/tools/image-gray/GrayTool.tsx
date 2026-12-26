import { useCallback, useEffect, useRef, useState } from "react";
import { Contrast, Download, LoaderCircle, RotateCcw, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { decodeImage, type DecodedImage } from "../../lib/decode";
import { downloadBlob, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { DEFAULT_GRAY_SETTINGS, applyGray, type GrayPreset, type GraySettings } from "../../lib/imageEffects";
import { ACCEPT_IMAGE_FILES, EXPORT_FORMATS, createCanvas, encodeCanvas, exportFormat, type ExportMime } from "../../lib/imageOps";
import { createSamplePhoto } from "../../lib/sample";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("image-gray")!;

interface SourceState {
  name: string;
  size: number;
  image: DecodedImage;
  width: number;
  height: number;
}

interface GrayResult {
  url: string;
  blob: Blob;
  name: string;
  width: number;
  height: number;
}

const PRESETS: Array<{ value: GrayPreset; label: string; hint: string }> = [
  { value: "grayscale", label: "Grayscale", hint: "Rec. 709 luminance — neutral black and white" },
  { value: "sepia", label: "Sepia", hint: "Warm, faded brown-toned monochrome" },
  { value: "invert", label: "Invert", hint: "Negative colours" },
  { value: "threshold", label: "Threshold", hint: "Pure black or white at the cut-off — high-contrast scans and text" },
  { value: "cool", label: "Cool", hint: "Blue-tinted monochrome" },
  { value: "warm", label: "Warm", hint: "Yellow-tinted monochrome" },
];

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong while reading this image.";
}

export default function GrayTool() {
  const [source, setSource] = useState<SourceState | null>(null);
  const [settings, setSettings] = useState<GraySettings>(DEFAULT_GRAY_SETTINGS);
  const [compare, setCompare] = useState(100);
  const [mime, setMime] = useState<ExportMime>("image/png");
  const [quality, setQuality] = useState(0.92);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GrayResult | null>(null);

  const previewRef = useRef<HTMLCanvasElement>(null);
  const sourceRef = useRef<SourceState | null>(null);
  const resultRef = useRef<GrayResult | null>(null);
  const workRef = useRef<HTMLCanvasElement | null>(null);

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

  const loadFile = useCallback(
    async (file: Blob & { name?: string }) => {
      const run = startToolRun(meta.slug, "reading an image");
      setError(null);
      clearResult();
      let decoded: DecodedImage | undefined;
      try {
        decoded = await decodeImage(file);
        run.guard();
        if (decoded.width * decoded.height > 100_000_000) {
          throw new Error("This image is larger than 100 megapixels. Resize it first, then convert it.");
        }
        sourceRef.current?.image.release();
        const next: SourceState = { name: file.name ?? "image", size: file.size, image: decoded, width: decoded.width, height: decoded.height };
        decoded = undefined;
        sourceRef.current = next;
        setSource(next);
        setSettings(DEFAULT_GRAY_SETTINGS);
        setCompare(100);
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

  // Redraw the preview whenever the photo, settings or compare split change.
  useEffect(() => {
    const preview = previewRef.current;
    if (!preview || !source) return;
    const scale = Math.min(1, 960 / source.width, 620 / source.height);
    const width = Math.max(1, Math.round(source.width * scale));
    const height = Math.max(1, Math.round(source.height * scale));
    preview.width = width;
    preview.height = height;
    const context = preview.getContext("2d", { willReadFrequently: true });
    if (!context) return;
    context.clearRect(0, 0, width, height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(source.image.source, 0, 0, width, height);

    let processed = workRef.current;
    if (!processed) {
      processed = document.createElement("canvas");
      workRef.current = processed;
    }
    processed.width = width;
    processed.height = height;
    const work = processed.getContext("2d", { willReadFrequently: true });
    if (!work) return;
    work.clearRect(0, 0, width, height);
    work.imageSmoothingEnabled = true;
    work.imageSmoothingQuality = "high";
    work.drawImage(source.image.source, 0, 0, width, height);
    const pixels = work.getImageData(0, 0, width, height);
    applyGray(pixels.data, width, height, settings);
    work.putImageData(pixels, 0, 0);

    // compare = 0 shows only the original "before"; 100 shows only the processed "after".
    // The processed layer covers the left `split` pixels and a thin flame divider marks the seam.
    const split = Math.round((compare / 100) * width);
    if (split > 0) {
      if (split >= width) {
        context.clearRect(0, 0, width, height);
        context.drawImage(processed, 0, 0);
      } else {
        context.drawImage(processed, 0, 0, split, height, 0, 0, split, height);
        context.fillStyle = "#ff5a36";
        context.fillRect(Math.max(0, split - 1), 0, 2, height);
      }
    }
  }, [source, settings, compare]);

  const update = (patch: Partial<GraySettings>) => setSettings((previous) => ({ ...previous, ...patch }));

  const handleExport = async () => {
    if (!source || busy) return;
    const run = startToolRun(meta.slug, "saving the grayscale image");
    setBusy(true);
    setError(null);
    try {
      const canvas = createCanvas(source.width, source.height);
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("The browser did not provide a 2D canvas context.");
      context.drawImage(source.image.source, 0, 0, source.width, source.height);
      const pixels = context.getImageData(0, 0, source.width, source.height);
      applyGray(pixels.data, source.width, source.height, settings);
      context.putImageData(pixels, 0, 0);

      let output = canvas;
      if (mime === "image/jpeg") {
        output = createCanvas(source.width, source.height);
        const flat = output.getContext("2d");
        if (!flat) throw new Error("The browser did not provide a 2D canvas context.");
        flat.fillStyle = "#ffffff";
        flat.fillRect(0, 0, output.width, output.height);
        flat.drawImage(canvas, 0, 0);
      }

      const blob = await encodeCanvas(output, mime, quality);
      run.guard();
      clearResult();
      const next: GrayResult = {
        url: URL.createObjectURL(blob),
        blob,
        name: `${safeStem(source.name, "image")}-${settings.preset}.${exportFormat(mime).extension}`,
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
    clearResult();
  };

  const format = exportFormat(mime);
  const activePreset = PRESETS.find((preset) => preset.value === settings.preset)!;
  const isDefault = settings.preset === "grayscale" && settings.brightness === 0 && settings.contrast === 0 && settings.vignette === 0 && settings.threshold === 128;

  return (
    <ToolFrame meta={meta}>
      {!source ? (
        <div className="mx-auto max-w-2xl">
          <ToolDrop
            accept={ACCEPT_IMAGE_FILES}
            onFiles={handleFiles}
            title="Drop a photo to make it grayscale"
            hint="Grayscale · sepia · invert · threshold · cool · warm · JPEG/PNG/WebP · up to 100 MP"
            onSample={() => void handleSample()}
            sampleLabel="Try it with a sample photo"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            Presets preview live with a before/after split and are applied at full resolution when you save. Nothing is uploaded.
          </p>
          {error && (
            <Notice tone="error" className="mt-4">
              {error}
            </Notice>
          )}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(300px,0.8fr)]">
          <section className="panel overflow-hidden" aria-label="Grayscale preview">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-semibold text-paper" title={source.name}>
                  {source.name}
                </p>
                <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {source.width} × {source.height} px · {formatBytes(source.size)}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="btn btn-ghost px-2.5 py-1.5"
                  onClick={() => {
                    setSettings(DEFAULT_GRAY_SETTINGS);
                    setCompare(100);
                    clearResult();
                  }}
                  disabled={isDefault && compare === 100}
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  Reset
                </button>
                <button
                  type="button"
                  className="btn btn-ghost px-2.5 py-1.5"
                  onClick={clearSource}
                  aria-label="Choose a different photo"
                  title="Choose a different photo"
                  data-testid="gray-reset"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="flex min-h-[300px] items-center justify-center bg-[#050807] p-4 sm:p-6">
              <canvas ref={previewRef} className="block h-auto max-h-[620px] w-auto max-w-full rounded-[3px]" aria-label="Grayscale preview with comparison split" data-testid="gray-preview" />
            </div>
            <div className="border-t border-rule-soft px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor="gray-compare" className="text-[12px] text-paper-dim">
                  Before / after split
                </label>
                <span className="font-mono text-[11.5px] tabular-nums text-paper">{compare}% after</span>
              </div>
              <input
                id="gray-compare"
                type="range"
                min={0}
                max={100}
                step={1}
                value={compare}
                onChange={(event) => setCompare(Number(event.currentTarget.value))}
                className="range mt-1"
                data-testid="gray-compare"
                aria-label="Before and after comparison split"
              />
              <div className="flex justify-between font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                <span>Before</span>
                <span>After</span>
              </div>
            </div>
          </section>

          <aside className="flex flex-col gap-4">
            <section className="panel p-4 sm:p-5">
              <div className="flex items-center gap-2">
                <Contrast size={15} className="text-flame" aria-hidden="true" />
                <p className="field-label">Look</p>
              </div>
              <div className="seg mt-2 grid-cols-3" role="group" aria-label="Grayscale preset">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    className="seg-btn"
                    aria-pressed={settings.preset === preset.value}
                    onClick={() => update({ preset: preset.value })}
                    data-testid={`gray-preset-${preset.value}`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <p className="hint mt-2" data-testid="gray-preset-hint">
                {activePreset.hint}.
              </p>

              <div className="mt-4 space-y-4">
                {settings.preset !== "threshold" && (
                  <>
                    <div>
                      <div className="flex items-baseline justify-between gap-3">
                        <label htmlFor="gray-brightness" className="text-[12.5px] text-paper-dim">
                          Brightness
                        </label>
                        <span className="font-mono text-[12px] tabular-nums text-paper">
                          {settings.brightness > 0 ? "+" : ""}
                          {settings.brightness}
                        </span>
                      </div>
                      <input id="gray-brightness" type="range" min={-100} max={100} step={1} value={settings.brightness} onChange={(event) => update({ brightness: Number(event.target.value) })} className="range mt-1" data-testid="gray-brightness" />
                    </div>
                    <div>
                      <div className="flex items-baseline justify-between gap-3">
                        <label htmlFor="gray-contrast" className="text-[12.5px] text-paper-dim">
                          Contrast
                        </label>
                        <span className="font-mono text-[12px] tabular-nums text-paper">
                          {settings.contrast > 0 ? "+" : ""}
                          {settings.contrast}
                        </span>
                      </div>
                      <input id="gray-contrast" type="range" min={-100} max={100} step={1} value={settings.contrast} onChange={(event) => update({ contrast: Number(event.target.value) })} className="range mt-1" data-testid="gray-contrast" />
                    </div>
                  </>
                )}
                {settings.preset === "threshold" && (
                  <div>
                    <div className="flex items-baseline justify-between gap-3">
                      <label htmlFor="gray-threshold" className="text-[12.5px] text-paper-dim">
                        Cut-off (pixels darker than this turn black)
                      </label>
                      <span className="font-mono text-[12px] tabular-nums text-paper">{settings.threshold}</span>
                    </div>
                    <input id="gray-threshold" type="range" min={1} max={254} step={1} value={settings.threshold} onChange={(event) => update({ threshold: Number(event.target.value) })} className="range mt-1" data-testid="gray-threshold" />
                  </div>
                )}
                <div>
                  <div className="flex items-baseline justify-between gap-3">
                    <label htmlFor="gray-vignette" className="text-[12.5px] text-paper-dim">
                      Vignette
                    </label>
                    <span className="font-mono text-[12px] tabular-nums text-paper">{settings.vignette}%</span>
                  </div>
                  <input id="gray-vignette" type="range" min={0} max={100} step={1} value={settings.vignette} onChange={(event) => update({ vignette: Number(event.target.value) })} className="range mt-1" data-testid="gray-vignette" />
                  <p className="hint mt-1">Darkens the corners a little — 0 leaves them untouched.</p>
                </div>
              </div>

              <p className="field-label mt-5">Export format</p>
              <div className="seg mt-2 grid-cols-3" role="group" aria-label="Export format">
                {EXPORT_FORMATS.map((entry) => (
                  <button
                    key={entry.mime}
                    type="button"
                    className="seg-btn"
                    aria-pressed={mime === entry.mime}
                    onClick={() => setMime(entry.mime)}
                    data-testid={`gray-format-${entry.mime.split("/")[1]}`}
                  >
                    {entry.label}
                  </button>
                ))}
              </div>

              <div className="mt-4">
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor="gray-quality" className="text-[12px] text-paper-dim">
                    Quality
                  </label>
                  <span className="font-mono text-[12px] tabular-nums text-paper">{format.lossless ? "Lossless" : `${Math.round(quality * 100)} / 100`}</span>
                </div>
                <input
                  id="gray-quality"
                  type="range"
                  min={10}
                  max={100}
                  step={1}
                  value={Math.round(quality * 100)}
                  disabled={format.lossless}
                  onChange={(event) => setQuality(Number(event.target.value) / 100)}
                  className={`range mt-1 ${format.lossless ? "opacity-40" : ""}`}
                />
              </div>

              <button type="button" className="btn btn-primary mt-5 w-full" onClick={() => void handleExport()} disabled={busy} data-testid="gray-save">
                {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <Download size={16} strokeWidth={2.3} aria-hidden="true" />}
                {busy ? "Rendering…" : `Save as ${format.label}`}
              </button>
              <p className="mt-2 text-center font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                Full resolution · {source.width} × {source.height} px
              </p>
            </section>

            {error && <Notice tone="error">{error}</Notice>}

            {result && (
              <section className="panel overflow-hidden" aria-label="Grayscale result" data-testid="gray-saved">
                <img loading="lazy" decoding="async" src={result.url} alt="Grayscale result" className="max-h-56 w-full bg-[#050807] object-contain" />
                <div className="flex items-center justify-between gap-3 border-t border-rule-soft px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-[11px] text-paper-dim" title={result.name}>
                      {result.name}
                    </p>
                    <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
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
                <li>Presets are palette maths on each pixel (luma, sepia matrix, inversion, a fixed threshold). There is no AI or colour recovery.</li>
                <li>Threshold produces pure black/white from the luma cut-off; brightness, contrast and vignette are ignored in that mode.</li>
                <li>JPEG export flattens transparency onto white; PNG and WebP keep alpha.</li>
                <li>Caps: up to 100 megapixels per image; everything runs in this tab.</li>
              </ul>
            </Notice>
          </aside>
        </div>
      )}
    </ToolFrame>
  );
}
