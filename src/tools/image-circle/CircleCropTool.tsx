import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Circle, Download, LoaderCircle, RotateCcw, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { decodeImage, type DecodedImage } from "../../lib/decode";
import { downloadBlob, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import {
  DEFAULT_FRAME_OPTIONS,
  FRAME_SIZE_PRESETS,
  frameCanvasSize,
  frameGeometry,
  framedName,
  resolveBackground,
  traceRing,
  traceShape,
  type FrameBackground,
  type FrameOptions,
  type FrameShape,
} from "../../lib/imageFrame";
import { ACCEPT_IMAGE_FILES, EXPORT_FORMATS, createCanvas, encodeCanvas, exportFormat, type ExportMime } from "../../lib/imageOps";
import { createSamplePhoto } from "../../lib/sample";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("image-circle")!;

interface SourceState {
  name: string;
  size: number;
  image: DecodedImage;
  width: number;
  height: number;
}

interface CircleResult {
  url: string;
  blob: Blob;
  name: string;
  size: number;
}

const SHAPES: Array<{ value: FrameShape; label: string }> = [
  { value: "circle", label: "Circle" },
  { value: "rounded", label: "Rounded square" },
  { value: "squircle", label: "Squircle" },
  { value: "rect", label: "Square" },
];

const BACKGROUNDS: Array<{ value: FrameBackground; label: string }> = [
  { value: "transparent", label: "Transparent" },
  { value: "white", label: "White" },
  { value: "black", label: "Black" },
  { value: "custom", label: "Custom" },
];

const BORDER_SWATCHES = ["#ff5a36", "#6ee7c8", "#ffb454", "#f4f1e6", "#0c100f", "#3b82f6"];

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong while reading this image.";
}

/** Draw the source into a square canvas following the frame options. */
function renderFrame(source: DecodedImage, options: FrameOptions): HTMLCanvasElement {
  const geometry = frameGeometry(options);
  const { canvas: size, inner, offset, border, padding } = geometry;
  const output = createCanvas(size, size);
  const context = output.getContext("2d");
  if (!context) throw new Error("The browser did not provide a 2D canvas context.");

  // Background fill sits behind everything (visible through transparent PNGs and rounded corners).
  const background = resolveBackground(options);
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, size, size);
  }

  // Soft drop shadow behind the framed image.
  if (options.shadow > 0) {
    context.save();
    context.shadowColor = `rgba(0, 0, 0, ${Math.min(0.7, options.shadow / 140)})`;
    context.shadowBlur = (options.shadow / 100) * size * 0.08;
    context.shadowOffsetY = (options.shadow / 100) * size * 0.03;
    context.fillStyle = "#000000";
    traceShape(context, options.shape, offset, offset, inner, options.radius);
    context.fill();
    context.restore();
  }

  // Border ring: the area between the outer shape and the same shape inset by `border` px.
  if (border > 0) {
    context.save();
    context.fillStyle = options.borderColor;
    traceRing(context, options.shape, size, border, options.radius);
    context.fill("evenodd");
    context.restore();
  }

  // Image rectangle with the selected fit mode. With a border the photo starts `border + padding`
  // px in from the edge (padding leaves a gap between the ring and the photo); without a border
  // the image fills the whole canvas inside its shape.
  const framePadding = border > 0 ? border + padding : padding;
  const total = Math.max(8, size - framePadding * 2);
  context.save();
  traceShape(context, options.shape, framePadding, framePadding, total, options.radius);
  context.clip();
  const scaleCover = Math.max(total / source.width, total / source.height);
  const scaleContain = Math.min(total / source.width, total / source.height);
  const scale = options.fit === "cover" ? scaleCover : scaleContain;
  const drawWidth = source.width * scale;
  const drawHeight = source.height * scale;
  const dx = framePadding + (total - drawWidth) / 2;
  const dy = framePadding + (total - drawHeight) / 2;
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(source.source, dx, dy, drawWidth, drawHeight);
  context.restore();

  void offset;
  return output;
}

export default function CircleCropTool() {
  const [source, setSource] = useState<SourceState | null>(null);
  const [options, setOptions] = useState<FrameOptions>(DEFAULT_FRAME_OPTIONS);
  const [mime, setMime] = useState<ExportMime>("image/png");
  const [quality, setQuality] = useState(0.92);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CircleResult | null>(null);

  const previewRef = useRef<HTMLCanvasElement>(null);
  const sourceRef = useRef<SourceState | null>(null);
  const resultRef = useRef<CircleResult | null>(null);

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
        if (decoded.width * decoded.height > 100_000_000) throw new Error("This image is larger than 100 megapixels. Resize it first, then crop it.");
        sourceRef.current?.image.release();
        const next: SourceState = { name: file.name ?? "image", size: file.size, image: decoded, width: decoded.width, height: decoded.height };
        decoded = undefined;
        sourceRef.current = next;
        setSource(next);
        setOptions(DEFAULT_FRAME_OPTIONS);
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

  // Preview: render the frame at the real output size (capped at 512 px so 2048/4096 stays quick)
  // and fit it into the 420 px display area; the checkerboard behind the canvas shows transparency.
  useEffect(() => {
    const preview = previewRef.current;
    if (!preview || !source) return;
    const renderSize = Math.min(512, frameCanvasSize(options));
    const rendered = renderFrame(source.image, { ...options, size: renderSize });
    preview.width = rendered.width;
    preview.height = rendered.height;
    const context = preview.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, preview.width, preview.height);
    context.drawImage(rendered, 0, 0);
    rendered.width = 0;
    rendered.height = 0;
    const cssSize = Math.round(Math.min(420, preview.width));
    preview.style.width = `${cssSize}px`;
    preview.style.height = `${cssSize}px`;
  }, [source, options]);

  const update = (patch: Partial<FrameOptions>) => {
    setOptions((previous) => ({ ...previous, ...patch }));
    clearResult();
  };

  const handleExport = async () => {
    if (!source || busy) return;
    const run = startToolRun(meta.slug, "saving the framed image");
    setBusy(true);
    setError(null);
    try {
      const canvas = renderFrame(source.image, options);
      let output = canvas;
      if (mime === "image/jpeg") {
        const background = resolveBackground(options) ?? "#ffffff";
        output = createCanvas(canvas.width, canvas.height);
        const context = output.getContext("2d");
        if (!context) throw new Error("The browser did not provide a 2D canvas context.");
        context.fillStyle = background;
        context.fillRect(0, 0, output.width, output.height);
        context.drawImage(canvas, 0, 0);
      }
      const blob = await encodeCanvas(output, mime, quality);
      run.guard();
      clearResult();
      const next: CircleResult = {
        url: URL.createObjectURL(blob),
        blob,
        name: framedName(safeStem(source.name, "image"), options, exportFormat(mime).extension),
        size: blob.size,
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
  const geometry = useMemo(() => frameGeometry(options), [options]);
  const background = resolveBackground(options);

  return (
    <ToolFrame meta={meta}>
      {!source ? (
        <div className="mx-auto max-w-2xl">
          <ToolDrop
            accept={ACCEPT_IMAGE_FILES}
            onFiles={handleFiles}
            title="Drop a photo to crop into a circle or rounded square"
            hint="Circle · rounded square · squircle · square · 16–2048 px presets · transparent PNG · border · drop shadow"
            onSample={() => void handleSample()}
            sampleLabel="Try it with a sample photo"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            Make profile pictures, avatars and app icons with a transparent background, rounded corners or a coloured ring. Nothing is uploaded.
          </p>
          {error && (
            <Notice tone="error" className="mt-4">
              {error}
            </Notice>
          )}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(310px,0.85fr)]">
          <section className="panel overflow-hidden" aria-label="Circle crop preview">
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
                    setOptions(DEFAULT_FRAME_OPTIONS);
                    clearResult();
                  }}
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  Reset
                </button>
                <button type="button" className="btn btn-ghost px-2.5 py-1.5" onClick={clearSource} aria-label="Choose a different photo" title="Choose a different photo" data-testid="circle-reset">
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="flex min-h-[320px] items-center justify-center p-4 sm:p-6" style={{ backgroundColor: "#050807", backgroundImage: "linear-gradient(45deg, #131a18 25%, transparent 25%), linear-gradient(-45deg, #131a18 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #131a18 75%), linear-gradient(-45deg, transparent 75%, #131a18 75%)", backgroundSize: "20px 20px", backgroundPosition: "0 0, 0 10px, 10px -10px, -10px 0" }}>
              <canvas ref={previewRef} className="block rounded-[2px] shadow-[0_0_0_1px_rgba(255,255,255,0.06)]" aria-label="Circle crop preview" data-testid="circle-preview" />
            </div>
            <p className="border-t border-rule-soft px-4 py-2.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-mute" data-testid="circle-summary">
              {geometry.canvas} × {geometry.canvas} px · {SHAPES.find((shape) => shape.value === options.shape)?.label} · image area {geometry.inner} px · {options.fit === "cover" ? "cover (crops edges)" : "contain (shows whole photo)"}
            </p>
          </section>

          <aside className="flex flex-col gap-4">
            <section className="panel p-4 sm:p-5">
              <div className="flex items-center gap-2">
                <Circle size={15} className="text-flame" aria-hidden="true" />
                <p className="field-label">Shape</p>
              </div>
              <div className="seg mt-2 grid-cols-4" role="group" aria-label="Crop shape">
                {SHAPES.map((shape) => (
                  <button key={shape.value} type="button" className="seg-btn" aria-pressed={options.shape === shape.value} onClick={() => update({ shape: shape.value })} data-testid={`circle-shape-${shape.value}`}>
                    {shape.label}
                  </button>
                ))}
              </div>

              <p className="field-label mt-4">Output size</p>
              <div className="seg mt-2 grid-cols-3" role="group" aria-label="Output size preset">
                {FRAME_SIZE_PRESETS.map((size) => (
                  <button
                    key={size}
                    type="button"
                    className="seg-btn"
                    aria-pressed={options.size === size}
                    onClick={() => update({ size })}
                    data-testid={`circle-size-${size}`}
                  >
                    {size} px
                  </button>
                ))}
              </div>
              <div className="mt-3 flex items-center gap-3">
                <label htmlFor="circle-size-custom" className="text-[12px] text-paper-dim">
                  Custom
                </label>
                <input
                  id="circle-size-custom"
                  type="number"
                  min={16}
                  max={4096}
                  value={options.size}
                  onChange={(event) => update({ size: Math.max(16, Math.min(4096, Math.round(Number(event.target.value) || 16))) })}
                  className="input-dark w-24 font-mono text-[12.5px]"
                  data-testid="circle-size-custom"
                />
                <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-mute">px square · 16–4096</span>
              </div>

              <p className="field-label mt-4">Photo fit</p>
              <div className="seg mt-2 grid-cols-2" role="group" aria-label="Photo fit">
                <button type="button" className="seg-btn" aria-pressed={options.fit === "cover"} onClick={() => update({ fit: "cover" })} data-testid="circle-fit-cover">
                  Cover
                </button>
                <button type="button" className="seg-btn" aria-pressed={options.fit === "contain"} onClick={() => update({ fit: "contain" })} data-testid="circle-fit-contain">
                  Contain
                </button>
              </div>
              <p className="hint mt-1.5">
                {options.fit === "cover" ? "Fills the circle / square, cropping the longer side of the photo." : "Shows the whole photo inside the shape, with the background visible on two sides."}
              </p>

              {options.shape === "rounded" && (
                <div className="mt-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <label htmlFor="circle-radius" className="text-[12.5px] text-paper-dim">
                      Corner radius
                    </label>
                    <span className="font-mono text-[12px] tabular-nums text-paper">{options.radius} px</span>
                  </div>
                  <input id="circle-radius" type="range" min={0} max={Math.round(geometry.canvas / 2)} step={2} value={options.radius} onChange={(event) => update({ radius: Number(event.target.value) })} className="range mt-1" data-testid="circle-radius" />
                </div>
              )}

              <div className="mt-4 grid grid-cols-2 gap-3">
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor="circle-border" className="text-[12px] text-paper-dim">
                      Border
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-mute">{options.borderWidth} px</span>
                  </div>
                  <input id="circle-border" type="range" min={0} max={120} step={2} value={options.borderWidth} onChange={(event) => update({ borderWidth: Number(event.target.value) })} className="range mt-1" data-testid="circle-border" />
                </div>
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor="circle-padding" className="text-[12px] text-paper-dim">
                      Padding
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-mute">{options.padding} px</span>
                  </div>
                  <input id="circle-padding" type="range" min={0} max={120} step={2} value={options.padding} onChange={(event) => update({ padding: Number(event.target.value) })} className="range mt-1" data-testid="circle-padding" />
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-mute">Border colour</span>
                {BORDER_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => update({ borderColor: hex })}
                    aria-label={`Border colour ${hex}`}
                    aria-pressed={options.borderColor === hex}
                    className={`h-6 w-6 rounded-[3px] border ${options.borderColor === hex ? "border-paper ring-1 ring-flame" : "border-rule"}`}
                    style={{ backgroundColor: hex }}
                    data-testid={`circle-border-color-${hex.slice(1)}`}
                  />
                ))}
                <input type="color" value={options.borderColor} onChange={(event) => update({ borderColor: event.target.value })} aria-label="Custom border colour" className="h-6 w-8 cursor-pointer rounded-[3px] border border-rule bg-transparent p-0" />
              </div>

              <p className="field-label mt-4">Background (behind the photo and shape)</p>
              <div className="seg mt-2 grid-cols-4" role="group" aria-label="Background">
                {BACKGROUNDS.map((entry) => (
                  <button key={entry.value} type="button" className="seg-btn" aria-pressed={options.background === entry.value} onClick={() => update({ background: entry.value })} data-testid={`circle-bg-${entry.value}`}>
                    {entry.label}
                  </button>
                ))}
              </div>
              {options.background === "custom" && (
                <div className="mt-2 flex items-center gap-2">
                  <input type="color" value={options.backgroundCustom} onChange={(event) => update({ backgroundCustom: event.target.value })} aria-label="Custom background colour" className="h-7 w-10 cursor-pointer rounded-[3px] border border-rule bg-transparent p-0" />
                  <span className="font-mono text-[11px] text-paper-dim">{options.backgroundCustom}</span>
                </div>
              )}
              <p className="hint mt-1.5">
                {background === null ? "Transparent outside the shape — PNG and WebP keep alpha; JPEG is flattened to white." : `Solid ${background} behind the shape.`}
              </p>

              <div className="mt-4">
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor="circle-shadow" className="text-[12.5px] text-paper-dim">
                    Drop shadow
                  </label>
                  <span className="font-mono text-[12px] tabular-nums text-paper">{options.shadow}%</span>
                </div>
                <input id="circle-shadow" type="range" min={0} max={100} step={5} value={options.shadow} onChange={(event) => update({ shadow: Number(event.target.value) })} className="range mt-1" data-testid="circle-shadow" />
              </div>

              <p className="field-label mt-5">Export format</p>
              <div className="seg mt-2 grid-cols-3" role="group" aria-label="Export format">
                {EXPORT_FORMATS.map((entry) => (
                  <button key={entry.mime} type="button" className="seg-btn" aria-pressed={mime === entry.mime} onClick={() => setMime(entry.mime)} data-testid={`circle-format-${entry.mime.split("/")[1]}`}>
                    {entry.label}
                  </button>
                ))}
              </div>
              <div className="mt-4">
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor="circle-quality" className="text-[12px] text-paper-dim">
                    Quality
                  </label>
                  <span className="font-mono text-[12px] tabular-nums text-paper">{format.lossless ? "Lossless" : `${Math.round(quality * 100)} / 100`}</span>
                </div>
                <input id="circle-quality" type="range" min={10} max={100} step={1} value={Math.round(quality * 100)} disabled={format.lossless} onChange={(event) => setQuality(Number(event.target.value) / 100)} className={`range mt-1 ${format.lossless ? "opacity-40" : ""}`} />
              </div>

              <button type="button" className="btn btn-primary mt-5 w-full" onClick={() => void handleExport()} disabled={busy} data-testid="circle-save">
                {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <Download size={16} strokeWidth={2.3} aria-hidden="true" />}
                {busy ? "Rendering…" : `Save ${geometry.canvas} × ${geometry.canvas} ${format.label}`}
              </button>
            </section>

            {error && <Notice tone="error">{error}</Notice>}

            {result && (
              <section className="panel overflow-hidden" aria-label="Circle crop result" data-testid="circle-saved">
                <div className="flex items-center justify-center bg-[#050807] p-4" style={{ backgroundImage: "linear-gradient(45deg, #131a18 25%, transparent 25%), linear-gradient(-45deg, #131a18 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #131a18 75%), linear-gradient(-45deg, transparent 75%, #131a18 75%)", backgroundSize: "16px 16px", backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0" }}>
                  <img loading="lazy" decoding="async" src={result.url} alt="Circle crop result" className="max-h-52 w-auto max-w-full object-contain" />
                </div>
                <div className="flex items-center justify-between gap-3 border-t border-rule-soft px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-[11px] text-paper-dim" title={result.name}>
                      {result.name}
                    </p>
                    <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute" data-testid="circle-saved-detail">
                      {geometry.canvas} × {geometry.canvas} px · {formatBytes(result.blob.size)}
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
                <li>The crop is a square centred on the image: <strong className="font-semibold text-paper">cover</strong> cuts the longer side; <strong className="font-semibold text-paper">contain</strong> keeps the whole photo and shows the background. There is no drag-to-reposition crop here — use Crop &amp; rotate first if the subject is off-centre.</li>
                <li>Squircle uses a sampled superellipse (|x|⁴ + |y|⁴ = 1); rounded square uses a quadratic curve. The border and padding shrink the image area so the ring never covers the photo.</li>
                <li>Transparency is kept in PNG and WebP; JPEG flattens onto the chosen background (or white).</li>
                <li>The preview is drawn at up to 420 px; the saved file is rendered from the full-resolution source.</li>
              </ul>
            </Notice>
          </aside>
        </div>
      )}
    </ToolFrame>
  );
}
