import { useEffect, useRef, useState } from "react";
import { Download, LoaderCircle, Paintbrush, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { decodeImage, type DecodedImage } from "../../lib/decode";
import { downloadBlob, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import {
  ACCEPT_IMAGE_FILES,
  EXPORT_FORMATS,
  createCanvas,
  encodeCanvas,
  exportFormat,
  type ExportMime,
} from "../../lib/imageOps";
import { createSamplePhoto } from "../../lib/sample";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import {
  MAX_WATERMARK_TEXT,
  WATERMARK_POSITIONS,
  WATERMARK_SIZES,
  watermarkFontPx,
  watermarkPlacements,
  watermarkStrokePx,
  type WatermarkPosition,
  type WatermarkSize,
} from "../../lib/watermark";
import { getTool } from "../registry";

const meta = getTool("image-watermark")!;

const FONT_STACK = "'Bricolage Grotesque Variable', 'Bricolage Grotesque', 'Instrument Sans', Arial, sans-serif";

interface WatermarkSource {
  name: string;
  size: number;
  image: DecodedImage;
  width: number;
  height: number;
}

interface WatermarkResult {
  blob: Blob;
  name: string;
  width: number;
  height: number;
}

interface WatermarkStyle {
  text: string;
  position: WatermarkPosition;
  size: WatermarkSize;
  colour: string;
  opacity: number;
}

const PREVIEW_MAX_WIDTH = 760;
const PREVIEW_MAX_HEIGHT = 560;

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong while watermarking this image.";
}

/** Draw the watermark text over whatever is already on the canvas. */
function drawWatermark(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  style: WatermarkStyle,
): void {
  const text = style.text.trim();
  if (text.length === 0) return;
  const fontPx = watermarkFontPx(width, style.size);
  const stroke = watermarkStrokePx(fontPx);
  context.save();
  context.font = `700 ${fontPx}px ${FONT_STACK}`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  const markWidth = context.measureText(text).width + stroke * 2;
  const markHeight = fontPx * 1.15 + stroke * 2;
  const placements = watermarkPlacements(width, height, markWidth, markHeight, style.position, Math.round(width * 0.03));
  context.globalAlpha = Math.min(1, Math.max(0.05, style.opacity / 100));
  context.lineJoin = "round";
  context.lineWidth = stroke * 2;
  context.strokeStyle = "rgba(8, 12, 11, 0.55)";
  context.fillStyle = style.colour;
  for (const point of placements) {
    context.strokeText(text, point.x, point.y);
    context.fillText(text, point.x, point.y);
  }
  context.restore();
}

export default function WatermarkTool() {
  const [source, setSource] = useState<WatermarkSource | null>(null);
  const [text, setText] = useState("All For One");
  const [position, setPosition] = useState<WatermarkPosition>("bottom-right");
  const [size, setSize] = useState<WatermarkSize>("medium");
  const [colour, setColour] = useState("#f4f1e6");
  const [opacity, setOpacity] = useState(75);
  const [format, setFormat] = useState<ExportMime>("image/jpeg");
  const [quality, setQuality] = useState(0.92);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<WatermarkResult | null>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const sourceRef = useRef<WatermarkSource | null>(null);

  useEffect(
    () => () => {
      sourceRef.current?.image.release();
      sourceRef.current = null;
    },
    [],
  );

  const loadSource = async (file: File) => {
    const run = startToolRun(meta.slug, "reading an image");
    setError(null);
    let decoded: DecodedImage | undefined;
    try {
      decoded = await decodeImage(file);
      run.guard();
      sourceRef.current?.image.release();
      const next: WatermarkSource = {
        name: file.name,
        size: file.size,
        image: decoded,
        width: decoded.width,
        height: decoded.height,
      };
      decoded = undefined;
      sourceRef.current = next;
      setSource(next);
      setResult(null);
    } catch (caught) {
      decoded?.release();
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
    }
  };

  const handleSample = async () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "preparing a sample photo");
    setSampleBusy(true);
    setError(null);
    try {
      const file = await createSamplePhoto();
      run.guard();
      await loadSource(file);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  const clearSource = () => {
    sourceRef.current?.image.release();
    sourceRef.current = null;
    setSource(null);
    setResult(null);
    setError(null);
  };

  const style: WatermarkStyle = { text, position, size, colour, opacity };

  // Live preview: the watermark is drawn at preview scale using the same
  // relative font size, margin and tiling maths as the full-resolution export.
  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !source) return;
    const scale = Math.min(1, PREVIEW_MAX_WIDTH / source.width, PREVIEW_MAX_HEIGHT / source.height);
    const width = Math.max(1, Math.round(source.width * scale));
    const height = Math.max(1, Math.round(source.height * scale));
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, width, height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(source.image.source, 0, 0, width, height);
    drawWatermark(context, width, height, { text, position, size, colour, opacity });
  }, [source, text, position, size, colour, opacity]);

  const exportWatermark = async () => {
    if (!source || busy) return;
    if (text.trim().length === 0) {
      setError("Type the watermark text first.");
      return;
    }
    const run = startToolRun(meta.slug, "exporting the watermarked image");
    setBusy(true);
    setError(null);
    try {
      const canvas = createCanvas(source.width, source.height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("The browser did not provide a 2D canvas context.");
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(source.image.source, 0, 0, source.width, source.height);
      run.guard();
      drawWatermark(context, source.width, source.height, style);
      const blob = await encodeCanvas(canvas, format, quality);
      run.guard();
      const name = `${safeStem(source.name, "image")}-watermark.${exportFormat(format).extension}`;
      setResult({ blob, name, width: canvas.width, height: canvas.height });
      downloadBlob(blob, name);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  const selectedFormat = exportFormat(format);
  const hasText = text.trim().length > 0;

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
            title="Drop a photo to watermark"
            hint="JPEG · PNG · WebP · GIF · BMP · AVIF · SVG · stays on this device"
            onSample={() => void handleSample()}
            sampleLabel="Try it with the sample photo"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            Add your own text, pick a corner or tile it across the image, then export PNG, JPEG or WebP. No logo upload
            and no account — just a text stamp drawn on a local canvas.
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
            <section className="panel overflow-hidden" aria-label="Watermark preview">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                    <Paintbrush size={15} aria-hidden="true" />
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
                  onClick={clearSource}
                  aria-label="Choose a different image"
                  title="Choose a different image"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
              <div className="flex items-center justify-center bg-[#050807] p-4 sm:p-6">
                <canvas
                  ref={previewRef}
                  data-testid="watermark-preview"
                  className="block h-auto max-h-[560px] w-auto max-w-full rounded-[2px] shadow-[0_18px_40px_-20px_rgba(0,0,0,0.9)]"
                  aria-label="Watermarked preview"
                />
              </div>
            </section>

            {result && (
              <section className="panel overflow-hidden" aria-label="Saved watermarked image">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="field-label">Last export</p>
                    <p className="mt-1 break-all font-mono text-[11.5px] text-paper-dim">
                      {result.name} · {result.width} × {result.height} px · {formatBytes(result.blob.size)}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary shrink-0 px-3 py-2 text-[12.5px]"
                    onClick={() => downloadBlob(result.blob, result.name)}
                  >
                    <Download size={14} aria-hidden="true" />
                    Save again
                  </button>
                </div>
              </section>
            )}
          </div>

          <aside className="flex flex-col gap-4">
            <section className="panel p-4 sm:p-5">
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor="watermark-text" className="field-label">
                  Watermark text
                </label>
                <span className="font-mono text-[10.5px] tabular-nums text-mute">
                  {text.length}/{MAX_WATERMARK_TEXT}
                </span>
              </div>
              <input
                id="watermark-text"
                type="text"
                value={text}
                onChange={(event) => setText(event.target.value.slice(0, MAX_WATERMARK_TEXT))}
                maxLength={MAX_WATERMARK_TEXT}
                placeholder="e.g. Draft · do not share"
                autoComplete="off"
                className="input-dark mt-1.5"
              />
              {!hasText && <p className="mt-1.5 text-[12px] text-amber">Add some text to draw the watermark.</p>}

              <p className="field-label mt-5">Position</p>
              <div className="seg mt-2 grid-cols-3" role="group" aria-label="Watermark position">
                {WATERMARK_POSITIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className="seg-btn"
                    aria-pressed={position === option.id}
                    onClick={() => setPosition(option.id)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <p className="field-label mt-4">Size</p>
              <div className="seg mt-2 grid-cols-3" role="group" aria-label="Watermark size">
                {WATERMARK_SIZES.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className="seg-btn"
                    aria-pressed={size === option.id}
                    onClick={() => setSize(option.id)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <div className="mt-4 flex items-baseline justify-between gap-3">
                <label htmlFor="watermark-opacity" className="field-label">
                  Opacity
                </label>
                <span className="font-mono text-[11px] tabular-nums text-mute">{opacity}%</span>
              </div>
              <input
                id="watermark-opacity"
                type="range"
                min={10}
                max={100}
                step={1}
                value={opacity}
                onChange={(event) => setOpacity(Number(event.target.value))}
                className="range mt-1.5"
              />

              <div className="mt-4 flex items-center justify-between gap-3">
                <div>
                  <label htmlFor="watermark-colour" className="field-label">
                    Text colour
                  </label>
                  <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.1em] text-mute">{colour}</p>
                </div>
                <div className="flex items-center gap-2">
                  {["#f4f1e6", "#ff5a36", "#0c100f"].map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      className="h-7 w-7 rounded-[3px] border border-rule"
                      style={{ backgroundColor: swatch }}
                      onClick={() => setColour(swatch)}
                      aria-label={`Use colour ${swatch}`}
                      aria-pressed={colour === swatch}
                    />
                  ))}
                  <input
                    id="watermark-colour"
                    type="color"
                    value={colour}
                    onChange={(event) => setColour(event.target.value)}
                    aria-label="Text colour"
                    className="h-9 w-12 cursor-pointer rounded-[3px] border border-rule bg-ink p-1"
                  />
                </div>
              </div>
              <p className="hint">
                Font size scales with the image width, so the preview matches the export. A dark outline keeps light text
                readable on bright photos.
              </p>

              <p className="field-label mt-5">Export format</p>
              <div className="seg mt-2 grid-cols-3" role="group" aria-label="Export format">
                {EXPORT_FORMATS.map((option) => (
                  <button
                    key={option.mime}
                    type="button"
                    className="seg-btn"
                    aria-pressed={format === option.mime}
                    onClick={() => setFormat(option.mime)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              {!selectedFormat.lossless && (
                <>
                  <div className="mt-3 flex items-baseline justify-between gap-3">
                    <label htmlFor="watermark-quality" className="field-label">
                      Quality
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-mute">{Math.round(quality * 100)}</span>
                  </div>
                  <input
                    id="watermark-quality"
                    type="range"
                    min={0.4}
                    max={1}
                    step={0.01}
                    value={quality}
                    onChange={(event) => setQuality(Number(event.target.value))}
                    className="range mt-1.5"
                  />
                </>
              )}

              <button
                type="button"
                className="btn btn-primary mt-5 w-full"
                onClick={() => void exportWatermark()}
                disabled={busy || !hasText}
              >
                {busy ? (
                  <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Download size={16} strokeWidth={2.3} aria-hidden="true" />
                )}
                {busy ? "Rendering the watermark…" : `Download watermarked .${selectedFormat.extension}`}
              </button>
              <p className="mt-2 text-center font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                Full resolution · runs on your device
              </p>
            </section>

            {error && <Notice tone="error">{error}</Notice>}

            <Notice tone="info">
              <p className="font-medium">A visible stamp, not DRM</p>
              <p className="mt-1 text-paper-dim">
                Text is drawn over the pixels on a local canvas, so it can&apos;t be removed by toggling a layer, but
                anyone can crop or paint over it. Text-only for now — no image/logo watermark, rotation or metadata.
                There is no size cap here beyond the browser&apos;s canvas limits (roughly 100 MP).
              </p>
            </Notice>
          </aside>
        </div>
      )}
    </ToolFrame>
  );
}
