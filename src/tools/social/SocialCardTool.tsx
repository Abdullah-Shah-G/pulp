import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Image as ImageIcon, LoaderCircle, Share2, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { decodeImage, type DecodedImage } from "../../lib/decode";
import { downloadBlob, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { ACCEPT_IMAGE_FILES, exportFormat, type ExportMime } from "../../lib/imageOps";
import { createSamplePhoto } from "../../lib/sample";
import {
  SOCIAL_PRESETS,
  checkPreset,
  computePlacement,
  getPreset,
  layoutTextBlock,
  outputName,
  wrapText,
  type FitMode,
  type TextPosition,
} from "../../lib/social";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("social-card")!;

const MAX_PIXELS = 100_000_000;
const MAX_TITLE = 90;
const MAX_SUBTITLE = 140;

const TITLE_FONT = '"Bricolage Grotesque", "Instrument Sans", system-ui, sans-serif';

interface SourceState {
  name: string;
  size: number;
  width: number;
  height: number;
  image: DecodedImage;
}

interface CardSettings {
  presetId: string;
  fit: FitMode;
  background: string;
  focusX: number;
  focusY: number;
  title: string;
  subtitle: string;
  textPosition: TextPosition;
  textScale: number;
  textColor: string;
  scrim: boolean;
}

interface ExportResult {
  name: string;
  size: number;
  width: number;
  height: number;
  url: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong while building this card.";
}

/** Draw the card onto any 2D context; used for both the preview and the full-size export. */
function drawCard(ctx: CanvasRenderingContext2D, source: SourceState, settings: CardSettings, width: number, height: number) {
  ctx.save();
  ctx.fillStyle = settings.background;
  ctx.fillRect(0, 0, width, height);

  const placement = computePlacement({
    presetWidth: width,
    presetHeight: height,
    imageWidth: source.width,
    imageHeight: source.height,
    fit: settings.fit,
    focusX: settings.focusX,
    focusY: settings.focusY,
  });
  ctx.drawImage(source.image.source, placement.x, placement.y, placement.width, placement.height);

  if (settings.scrim) {
    const scrim = ctx.createLinearGradient(0, height * 0.35, 0, height);
    scrim.addColorStop(0, "rgba(0,0,0,0)");
    scrim.addColorStop(1, "rgba(0,0,0,0.78)");
    ctx.fillStyle = scrim;
    ctx.fillRect(0, height * 0.35, width, height * 0.65);
  }

  const layout = layoutTextBlock({
    presetWidth: width,
    presetHeight: height,
    position: settings.textPosition,
    scale: settings.textScale,
  });
  const title = settings.title.trim();
  const subtitle = settings.subtitle.trim();
  if (!title && !subtitle) {
    ctx.restore();
    return;
  }

  const titleFont = `800 ${layout.titleSize}px ${TITLE_FONT}`;
  const subtitleFont = `500 ${layout.subtitleSize}px ${TITLE_FONT}`;
  ctx.textAlign = layout.align;
  ctx.textBaseline = "alphabetic";

  ctx.font = titleFont;
  const titleLines = title ? wrapText(title, layout.maxWidth, (value) => ctx.measureText(value).width) : [];
  ctx.font = subtitleFont;
  const subtitleLines = subtitle ? wrapText(subtitle, layout.maxWidth, (value) => ctx.measureText(value).width) : [];

  const titleLineHeight = Math.round(layout.titleSize * 1.08);
  const subtitleLineHeight = Math.round(layout.subtitleSize * 1.35);
  const gap = titleLines.length > 0 && subtitleLines.length > 0 ? Math.round(layout.subtitleSize * 0.55) : 0;
  const blockHeight =
    titleLines.length * titleLineHeight + gap + subtitleLines.length * subtitleLineHeight;

  let y: number;
  if (layout.anchor === "bottom") y = height - layout.x + blockHeight - titleLineHeight;
  else if (layout.anchor === "middle") y = height / 2 - blockHeight / 2 + titleLineHeight * 0.82;
  else y = layout.x + titleLineHeight * 0.82;

  // Soft shadow keeps type readable over busy photos.
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = Math.max(4, Math.round(layout.titleSize * 0.12));
  ctx.shadowOffsetY = Math.max(1, Math.round(layout.titleSize * 0.04));
  ctx.fillStyle = settings.textColor;

  ctx.font = titleFont;
  for (const line of titleLines) {
    ctx.fillText(line, layout.x, y);
    y += titleLineHeight;
  }
  if (gap > 0) y += gap;
  ctx.font = subtitleFont;
  ctx.globalAlpha = 0.9;
  for (const line of subtitleLines) {
    ctx.fillText(line, layout.x, y);
    y += subtitleLineHeight;
  }
  ctx.restore();
}

export default function SocialCardTool() {
  const [source, setSource] = useState<SourceState | null>(null);
  const [settings, setSettings] = useState<CardSettings>({
    presetId: "og",
    fit: "cover",
    background: "#0c100f",
    focusX: 0.5,
    focusY: 0.5,
    title: "Make every byte count",
    subtitle: "A fast, local toolbox for images, PDFs and files — all on this device.",
    textPosition: "bottom-left",
    textScale: 1,
    textColor: "#f4f1e6",
    scrim: true,
  });
  const [format, setFormat] = useState<ExportMime>("image/png");
  const [quality, setQuality] = useState(0.9);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);

  const sourceRef = useRef<SourceState | null>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const resultRef = useRef<ExportResult | null>(null);

  const preset = getPreset(settings.presetId);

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

  // Paint the preview whenever the source, settings or output format changes.
  useEffect(() => {
    const canvas = previewRef.current;
    const current = sourceRef.current;
    if (!canvas || !current) return;
    const cssWidth = Math.min(760, preset.width);
    const cssHeight = Math.round((cssWidth * preset.height) / preset.width);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);
    const scale = cssWidth / preset.width;
    ctx.scale(scale, scale);
    drawCard(ctx, current, settings, preset.width, preset.height);
  }, [source, settings, preset]);

  const loadFile = useCallback(
    async (file: Blob & { name?: string }) => {
      const run = startToolRun(meta.slug, "reading an image");
      setError(null);
      clearResult();
      let decoded: DecodedImage | undefined;
      try {
        decoded = await decodeImage(file);
        run.guard();
        if (decoded.width * decoded.height > MAX_PIXELS) {
          throw new Error("This image is larger than 100 megapixels. Resize it first, then make a card.");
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
      } catch (caught) {
        decoded?.release();
        if (isRunCancelled(caught) || run.cancelled) return;
        setError(errorMessage(caught));
      } finally {
        run.finish();
      }
    },
    [clearResult, releaseSource],
  );

  const handleSample = useCallback(async () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "preparing a sample photo");
    setSampleBusy(true);
    try {
      const file = await createSamplePhoto();
      run.guard();
      run.finish();
      await loadFile(file);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  }, [loadFile, sampleBusy]);

  const chooseAnother = () => {
    clearResult();
    releaseSource();
    setSource(null);
    setError(null);
  };

  const update = <K extends keyof CardSettings>(key: K, value: CardSettings[K]) => {
    setSettings((current) => ({ ...current, [key]: value }));
    clearResult();
  };

  const exportCard = async () => {
    const current = sourceRef.current;
    if (!current || busy) return;
    const run = startToolRun(meta.slug, "exporting a social card");
    setBusy(true);
    setError(null);
    try {
      await document.fonts.ready;
      run.guard();
      const canvas = document.createElement("canvas");
      canvas.width = preset.width;
      canvas.height = preset.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas is not available in this browser.");
      drawCard(ctx, current, settings, preset.width, preset.height);
      run.guard();
      const chosen = exportFormat(format);
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (value) => (value ? resolve(value) : reject(new Error("This browser couldn't encode the image."))),
          chosen.mime,
          chosen.lossless ? undefined : quality,
        );
      });
      run.guard();
      canvas.width = 0;
      canvas.height = 0;
      const name = outputName(safeStem(current.name, "image"), preset.id, chosen.extension);
      if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
      const next: ExportResult = {
        name,
        size: blob.size,
        width: preset.width,
        height: preset.height,
        url: URL.createObjectURL(blob),
      };
      resultRef.current = next;
      setResult(next);
      downloadBlob(blob, name);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  const presetCheck = checkPreset(preset);

  return (
    <ToolFrame meta={meta}>
      {!source ? (
        <div className="mx-auto max-w-2xl">
          <ToolDrop
            accept={ACCEPT_IMAGE_FILES}
            onFiles={(files) => {
              const file = files[0];
              if (file) void loadFile(file);
            }}
            title="Drop a photo for a social card"
            hint="JPEG · PNG · WebP · GIF · BMP · AVIF · SVG · stays on this device"
            onSample={() => void handleSample()}
            sampleLabel="Try it with the sample photo"
            sampleBusy={sampleBusy}
          />
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {SOCIAL_PRESETS.map((entry) => (
              <p key={entry.id} className="rounded-[3px] border border-rule bg-ink-2/50 px-3 py-2 font-mono text-[10.5px] uppercase tracking-[0.1em] text-mute">
                {entry.label} · {entry.width} × {entry.height}
              </p>
            ))}
          </div>
          {error && (
            <Notice tone="error" className="mt-4">
              {error}
            </Notice>
          )}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)]">
          <div className="flex flex-col gap-4">
            <section className="panel overflow-hidden" aria-label="Social card preview">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                    <Share2 size={15} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-semibold text-paper" title={source.name}>
                      {source.name}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                      {source.width} × {source.height} px · {formatBytes(source.size)} → {preset.width} × {preset.height}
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
              <div className="flex items-center justify-center bg-[#050807] p-4 sm:p-6">
                <canvas
                  ref={previewRef}
                  data-testid="social-preview"
                  className="block h-auto max-h-[70vh] w-auto max-w-full rounded-[2px] shadow-[0_18px_40px_-20px_rgba(0,0,0,0.9)]"
                  aria-label={`Card preview: ${preset.label}, ${preset.width} by ${preset.height}`}
                />
              </div>
            </section>

            {result && (
              <section className="panel overflow-hidden" aria-label="Saved social card">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="field-label">Last export</p>
                    <p className="mt-1 break-all font-mono text-[11.5px] text-paper-dim">
                      {result.name} · {result.width} × {result.height} px · {formatBytes(result.size)}
                    </p>
                  </div>
                  <a className="btn btn-secondary shrink-0 px-3 py-2 text-[12.5px]" href={result.url} download={result.name}>
                    <Download size={14} aria-hidden="true" />
                    Save again
                  </a>
                </div>
              </section>
            )}
          </div>

          <aside className="flex flex-col gap-4">
            <section className="panel p-4 sm:p-5">
              <p className="field-label">Size preset</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {SOCIAL_PRESETS.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={`rounded-[3px] border px-2.5 py-2 text-left transition ${
                      settings.presetId === entry.id
                        ? "border-flame bg-flame/10 text-paper"
                        : "border-rule bg-ink-2/50 text-paper-dim hover:border-rule hover:text-paper"
                    }`}
                    aria-pressed={settings.presetId === entry.id}
                    onClick={() => update("presetId", entry.id)}
                  >
                    <span className="block text-[12.5px] font-semibold">{entry.label}</span>
                    <span className="mt-0.5 block font-mono text-[10px] uppercase tracking-[0.08em] text-mute">
                      {entry.width} × {entry.height}
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">{preset.note}</p>

              <p className="field-label mt-4">Fit</p>
              <div className="seg mt-2 grid-cols-2" role="group" aria-label="Image fit">
                <button type="button" className="seg-btn" aria-pressed={settings.fit === "cover"} onClick={() => update("fit", "cover")}>
                  Cover &amp; crop
                </button>
                <button type="button" className="seg-btn" aria-pressed={settings.fit === "contain"} onClick={() => update("fit", "contain")}>
                  Letterbox
                </button>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-4">
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor="social-focus-x" className="field-label">
                      Focus X
                    </label>
                    <span className="font-mono text-[10.5px] tabular-nums text-mute">{Math.round(settings.focusX * 100)}%</span>
                  </div>
                  <input
                    id="social-focus-x"
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={settings.focusX}
                    onChange={(event) => update("focusX", Number(event.currentTarget.value))}
                    disabled={settings.fit !== "cover"}
                    className="range mt-1.5"
                  />
                </div>
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor="social-focus-y" className="field-label">
                      Focus Y
                    </label>
                    <span className="font-mono text-[10.5px] tabular-nums text-mute">{Math.round(settings.focusY * 100)}%</span>
                  </div>
                  <input
                    id="social-focus-y"
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={settings.focusY}
                    onChange={(event) => update("focusY", Number(event.currentTarget.value))}
                    disabled={settings.fit !== "cover"}
                    className="range mt-1.5"
                  />
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between gap-3">
                <label htmlFor="social-background" className="field-label">
                  Letterbox background
                </label>
                <input
                  id="social-background"
                  type="color"
                  value={settings.background}
                  onChange={(event) => update("background", event.currentTarget.value)}
                  className="h-8 w-12 cursor-pointer rounded-[3px] border border-rule bg-ink p-0.5"
                />
              </div>
            </section>

            <section className="panel p-4 sm:p-5">
              <p className="field-label">Title text</p>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <label htmlFor="social-title" className="sr-only">
                  Title text
                </label>
                <span className="ml-auto font-mono text-[10.5px] tabular-nums text-mute">
                  {settings.title.length}/{MAX_TITLE}
                </span>
              </div>
              <textarea
                id="social-title"
                value={settings.title}
                onChange={(event) => update("title", event.target.value.slice(0, MAX_TITLE))}
                rows={2}
                placeholder="Big headline"
                className="textarea-dark mt-1 resize-y text-[13px]"
              />
              <div className="mt-3 flex items-baseline justify-between gap-2">
                <label htmlFor="social-subtitle" className="field-label">
                  Subtitle (optional)
                </label>
                <span className="font-mono text-[10.5px] tabular-nums text-mute">
                  {settings.subtitle.length}/{MAX_SUBTITLE}
                </span>
              </div>
              <textarea
                id="social-subtitle"
                value={settings.subtitle}
                onChange={(event) => update("subtitle", event.target.value.slice(0, MAX_SUBTITLE))}
                rows={2}
                placeholder="Smaller supporting line"
                className="textarea-dark mt-1 resize-y text-[13px]"
              />

              <div className="mt-4 grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="social-position" className="field-label">
                    Text position
                  </label>
                  <select
                    id="social-position"
                    value={settings.textPosition}
                    onChange={(event) => update("textPosition", event.currentTarget.value as TextPosition)}
                    className="select-dark mt-1.5 text-[13px]"
                  >
                    <option value="bottom-left">Bottom left</option>
                    <option value="bottom-center">Bottom centre</option>
                    <option value="top-left">Top left</option>
                    <option value="center">Centre</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="social-text-color" className="field-label">
                    Text colour
                  </label>
                  <input
                    id="social-text-color"
                    type="color"
                    value={settings.textColor}
                    onChange={(event) => update("textColor", event.currentTarget.value)}
                    className="mt-2 h-8 w-full cursor-pointer rounded-[3px] border border-rule bg-ink p-0.5"
                  />
                </div>
              </div>

              <div className="mt-4 flex items-baseline justify-between gap-2">
                <label htmlFor="social-text-scale" className="field-label">
                  Text size
                </label>
                <span className="font-mono text-[10.5px] tabular-nums text-mute">{Math.round(settings.textScale * 100)}%</span>
              </div>
              <input
                id="social-text-scale"
                type="range"
                min={0.6}
                max={1.5}
                step={0.05}
                value={settings.textScale}
                onChange={(event) => update("textScale", Number(event.currentTarget.value))}
                className="range mt-1.5"
              />
              <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-[12.5px] text-paper-dim">
                <input
                  type="checkbox"
                  checked={settings.scrim}
                  onChange={(event) => update("scrim", event.currentTarget.checked)}
                  className="h-4 w-4 accent-[#ff5a36]"
                />
                Dark gradient behind the text
              </label>
            </section>

            <section className="panel p-4 sm:p-5">
              <p className="field-label">Export</p>
              <div className="seg mt-2 grid-cols-3" role="group" aria-label="Export format">
                {(["image/png", "image/jpeg", "image/webp"] as ExportMime[]).map((entry) => (
                  <button
                    key={entry}
                    type="button"
                    className="seg-btn"
                    aria-pressed={format === entry}
                    onClick={() => {
                      setFormat(entry);
                      clearResult();
                    }}
                  >
                    {entry === "image/png" ? "PNG" : entry === "image/jpeg" ? "JPEG" : "WebP"}
                  </button>
                ))}
              </div>
              {format !== "image/png" && (
                <>
                  <div className="mt-3 flex items-baseline justify-between gap-2">
                    <label htmlFor="social-quality" className="field-label">
                      Quality
                    </label>
                    <span className="font-mono text-[10.5px] tabular-nums text-mute">{Math.round(quality * 100)}%</span>
                  </div>
                  <input
                    id="social-quality"
                    type="range"
                    min={0.5}
                    max={1}
                    step={0.01}
                    value={quality}
                    onChange={(event) => {
                      setQuality(Number(event.currentTarget.value));
                      clearResult();
                    }}
                    className="range mt-1.5"
                  />
                </>
              )}
              <button type="button" className="btn btn-primary mt-3 w-full justify-center px-3 py-2.5 text-[13px]" onClick={() => void exportCard()} disabled={busy}>
                {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
                {busy ? "Exporting…" : `Save ${preset.width} × ${preset.height}`}
              </button>
              {!presetCheck.ok && (
                <Notice tone="warn" className="mt-3">
                  {presetCheck.note}
                </Notice>
              )}
              {error && (
                <Notice tone="error" className="mt-3">
                  {error}
                </Notice>
              )}
            </section>

            <Notice tone="info">
              <p className="font-medium">Exact pixels, drawn locally</p>
              <p className="mt-1 text-paper-dim">
                <ImageIcon size={12} className="mr-1 inline" aria-hidden="true" />
                Every card is drawn on a canvas in this tab at the preset&apos;s exact pixel size and saved straight to your
                device. Cover crops around the focus sliders; letterbox fills the empty sides with your background colour.
                Title and subtitle use the locally bundled Bricolage Grotesque (no remote fonts), and the export contains
                no EXIF metadata. Presets follow the common 2026 sizes — check a platform&apos;s current spec before a paid
                campaign.
              </p>
            </Notice>
          </aside>
        </div>
      )}
    </ToolFrame>
  );
}
