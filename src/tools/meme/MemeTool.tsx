import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Download, Image as ImageIcon, Laugh, LoaderCircle, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { decodeImage, type DecodedImage } from "../../lib/decode";
import { downloadBlob, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { ACCEPT_IMAGE_FILES, exportFormat, type ExportMime } from "../../lib/imageOps";
import {
  DEFAULT_BOTTOM_ANCHOR,
  DEFAULT_TOP_ANCHOR,
  MAX_EXPORT_SIDE,
  MAX_IMPACT_TEXT,
  MEME_TEMPLATES,
  TEMPLATE_SIZE,
  clampAnchor,
  displayMemeText,
  getMemeTemplate,
  hitTestTextBox,
  memeExportSize,
  memeTypeLayout,
  type MemeAnchor,
  type MemeHitBox,
  type MemeTextBox,
  type MemeTemplate,
} from "../../lib/meme";
import { createSamplePhoto } from "../../lib/sample";
import { wrapText } from "../../lib/social";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("meme")!;

const MAX_PIXELS = 100_000_000;
const IMPACT_FONT = 'Impact, "Arial Black", "Bricolage Grotesque", "Instrument Sans", sans-serif';

interface SourceState {
  kind: "template" | "photo";
  name: string;
  size: number;
  width: number;
  height: number;
  templateId: string;
  image: DecodedImage | null;
}

interface MemeSettings {
  topText: string;
  bottomText: string;
  uppercase: boolean;
  typeScale: number;
  outline: number;
  fill: string;
  stroke: string;
  topAnchor: MemeAnchor;
  bottomAnchor: MemeAnchor;
}

interface MemeOutput {
  name: string;
  size: number;
  width: number;
  height: number;
  url: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong while drawing this meme.";
}

/** Draw the procedural template background. No stock photos — every shape is drawn here. */
function drawTemplateBackground(ctx: CanvasRenderingContext2D, template: MemeTemplate, width: number, height: number) {
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, template.colors[0]);
  gradient.addColorStop(1, template.colors[1]);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  const unit = Math.min(width, height);
  ctx.save();
  ctx.strokeStyle = template.accent;
  ctx.fillStyle = template.accent;
  if (template.pattern === "rays") {
    ctx.globalAlpha = 0.22;
    ctx.translate(width / 2, height * 0.42);
    for (let index = 0; index < 18; index += 1) {
      ctx.rotate((Math.PI * 2) / 18);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(unit * 1.2, -unit * 0.07);
      ctx.lineTo(unit * 1.2, unit * 0.07);
      ctx.closePath();
      ctx.fill();
    }
  } else if (template.pattern === "grid") {
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = Math.max(1, unit * 0.004);
    const step = unit / 12;
    for (let x = step; x < width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = step; y < height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  } else if (template.pattern === "dots") {
    ctx.globalAlpha = 0.28;
    const step = unit / 14;
    for (let y = step / 2; y < height; y += step) {
      for (let x = (Math.round(y / step) % 2 === 0 ? step / 2 : step); x < width; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, unit * 0.014, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (template.pattern === "stripes") {
    ctx.globalAlpha = 0.2;
    ctx.lineWidth = unit * 0.06;
    for (let x = -height; x < width + height; x += unit * 0.14) {
      ctx.beginPath();
      ctx.moveTo(x, height);
      ctx.lineTo(x + height, 0);
      ctx.stroke();
    }
  }
  ctx.restore();
}

interface DrawResult {
  boxes: MemeHitBox[];
}

/** Draw the full meme at the given pixel size. Returns the text hit boxes for dragging. */
function drawMeme(ctx: CanvasRenderingContext2D, source: SourceState, settings: MemeSettings, width: number, height: number): DrawResult {
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  if (source.image) {
    // Cover-fit the photo, cropped around the centre.
    const scale = Math.max(width / source.width, height / source.height);
    const drawWidth = source.width * scale;
    const drawHeight = source.height * scale;
    ctx.drawImage(source.image.source, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
    const scrim = ctx.createLinearGradient(0, 0, 0, height);
    scrim.addColorStop(0, "rgba(0,0,0,0.28)");
    scrim.addColorStop(0.3, "rgba(0,0,0,0)");
    scrim.addColorStop(0.7, "rgba(0,0,0,0)");
    scrim.addColorStop(1, "rgba(0,0,0,0.28)");
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, width, height);
  } else {
    drawTemplateBackground(ctx, getMemeTemplate(source.templateId), width, height);
  }

  const layout = memeTypeLayout(width, height, settings.typeScale, settings.outline);
  ctx.font = `800 ${layout.fontSize}px ${IMPACT_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;

  const boxes: MemeHitBox[] = [];
  const blocks: Array<{ id: MemeTextBox; anchor: MemeAnchor; text: string }> = [
    { id: "top", anchor: settings.topAnchor, text: displayMemeText(settings.topText, settings.uppercase) },
    { id: "bottom", anchor: settings.bottomAnchor, text: displayMemeText(settings.bottomText, settings.uppercase) },
  ];

  for (const block of blocks) {
    if (!block.text) continue;
    const lines = wrapText(block.text, layout.maxWidth, (value) => ctx.measureText(value).width);
    if (lines.length === 0) continue;
    const anchor = clampAnchor(block.anchor);
    const centerX = anchor.x * width;
    const centerY = anchor.y * height;
    const totalHeight = lines.length * layout.lineHeight;
    let widest = 0;
    for (const line of lines) widest = Math.max(widest, ctx.measureText(line).width);
    const startY = centerY - totalHeight / 2 + layout.lineHeight / 2;
    // Keep the whole block inside the card even when dragged near an edge.
    const shiftX = Math.max(0, widest / 2 - centerX) - Math.max(0, centerX + widest / 2 - width);
    const drawX = centerX + shiftX;
    const shiftY = Math.max(0, totalHeight / 2 - centerY) - Math.max(0, centerY + totalHeight / 2 - height);
    const drawStartY = startY + shiftY;
    boxes.push({
      box: block.id,
      left: drawX - widest / 2,
      top: drawStartY - layout.lineHeight / 2,
      right: drawX + widest / 2,
      bottom: drawStartY + (lines.length - 1) * layout.lineHeight + layout.lineHeight / 2,
    });

    lines.forEach((line, index) => {
      const y = drawStartY + index * layout.lineHeight;
      if (layout.outlineWidth > 0) {
        ctx.strokeStyle = settings.stroke;
        ctx.lineWidth = layout.outlineWidth * 2;
        ctx.strokeText(line, drawX, y);
      }
      ctx.fillStyle = settings.fill;
      ctx.fillText(line, drawX, y);
    });
  }
  ctx.restore();
  return { boxes };
}

export default function MemeTool() {
  const [source, setSource] = useState<SourceState | null>(null);
  const [settings, setSettings] = useState<MemeSettings>({
    topText: "When the file never leaves your device",
    bottomText: "That's a feature",
    uppercase: true,
    typeScale: 1,
    outline: 8,
    fill: "#ffffff",
    stroke: "#000000",
    topAnchor: DEFAULT_TOP_ANCHOR,
    bottomAnchor: DEFAULT_BOTTOM_ANCHOR,
  });
  const [format, setFormat] = useState<ExportMime>("image/png");
  const [quality, setQuality] = useState(0.9);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MemeOutput | null>(null);
  const [dragging, setDragging] = useState<MemeTextBox | null>(null);

  const sourceRef = useRef<SourceState | null>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const hitBoxesRef = useRef<MemeHitBox[]>([]);
  const dragRef = useRef<{ box: MemeTextBox; pointerId: number; dx: number; dy: number } | null>(null);
  const resultRef = useRef<MemeOutput | null>(null);

  const clearResult = useCallback(() => {
    if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    resultRef.current = null;
    setResult(null);
  }, []);

  const releaseSource = useCallback(() => {
    sourceRef.current?.image?.release();
    sourceRef.current = null;
  }, []);

  useEffect(
    () => () => {
      releaseSource();
      if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    },
    [releaseSource],
  );

  // Paint the preview at a comfortable CSS width and remember hit boxes.
  useEffect(() => {
    const canvas = previewRef.current;
    const current = sourceRef.current;
    if (!canvas || !current) return;
    const cssWidth = Math.min(760, current.width > current.height ? 760 : 560);
    const cssHeight = Math.round((cssWidth * current.height) / current.width);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Draw in "card units" and scale the context so the math stays identical to export.
    ctx.scale(cssWidth / current.width, cssWidth / current.width);
    // Hit boxes are stored as 0..1 fractions so they survive CSS scaling (max-height) of the canvas.
    const drawn = drawMeme(ctx, current, settings, current.width, current.height);
    hitBoxesRef.current = drawn.boxes.map((box) => ({
      box: box.box,
      left: box.left / current.width,
      top: box.top / current.height,
      right: box.right / current.width,
      bottom: box.bottom / current.height,
    }));
  }, [source, settings]);

  const openTemplate = (templateId: string) => {
    clearResult();
    releaseSource();
    const next: SourceState = {
      kind: "template",
      name: `${templateId}-template`,
      size: 0,
      width: TEMPLATE_SIZE,
      height: TEMPLATE_SIZE,
      templateId,
      image: null,
    };
    sourceRef.current = next;
    setSource(next);
    setError(null);
  };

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
          throw new Error("This image is larger than 100 megapixels. Resize it first, then add text.");
        }
        releaseSource();
        const next: SourceState = {
          kind: "photo",
          name: file.name ?? "photo",
          size: file.size,
          width: decoded.width,
          height: decoded.height,
          templateId: "charcoal",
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
    setDragging(null);
  };

  const update = <K extends keyof MemeSettings>(key: K, value: MemeSettings[K]) => {
    setSettings((current) => ({ ...current, [key]: value }));
    clearResult();
  };

  const updateAnchor = (box: MemeTextBox, anchor: MemeAnchor) => {
    setSettings((current) =>
      box === "top" ? { ...current, topAnchor: anchor } : { ...current, bottomAnchor: anchor },
    );
    clearResult();
  };

  const localPoint = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0,
      y: rect.height > 0 ? (event.clientY - rect.top) / rect.height : 0,
    };
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!source) return;
    const point = localPoint(event);
    const hit = hitTestTextBox(hitBoxesRef.current, point.x, point.y);
    if (!hit) return;
    const box = hitBoxesRef.current.find((entry) => entry.box === hit)!;
    const boxCenterX = (box.left + box.right) / 2;
    const boxCenterY = (box.top + box.bottom) / 2;
    dragRef.current = { box: hit, pointerId: event.pointerId, dx: point.x - boxCenterX, dy: point.y - boxCenterY };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Some input sources (and synthetic events) have no active pointer to capture — dragging still works.
    }
    setDragging(hit);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    const current = sourceRef.current;
    if (!drag || !current || event.pointerId !== drag.pointerId) return;
    const point = localPoint(event);
    updateAnchor(drag.box, clampAnchor({ x: point.x - drag.dx, y: point.y - drag.dy }));
  };

  const endDrag = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current || event.pointerId !== dragRef.current.pointerId) return;
    dragRef.current = null;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore capture release failures on inputs that never captured the pointer.
    }
    setDragging(null);
  };

  const exportMeme = async () => {
    const current = sourceRef.current;
    if (!current || busy) return;
    const run = startToolRun(meta.slug, "exporting a meme");
    setBusy(true);
    setError(null);
    try {
      await document.fonts.ready;
      run.guard();
      const size = memeExportSize(current.width, current.height);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas is not available in this browser.");
      drawMeme(ctx, current, settings, size.width, size.height);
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
      const name = `${safeStem(current.name, "meme")}-meme.${chosen.extension}`;
      if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
      const next: MemeOutput = { name, size: blob.size, width: size.width, height: size.height, url: URL.createObjectURL(blob) };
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

  return (
    <ToolFrame meta={meta}>
      {!source ? (
        <div className="mx-auto max-w-3xl">
          <div className="panel p-4 sm:p-5">
            <p className="field-label">Start from a locally drawn template</p>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {MEME_TEMPLATES.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  onClick={() => openTemplate(template.id)}
                  className="group overflow-hidden rounded-[3px] border border-rule text-left transition hover:border-flame focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
                  data-meme-template={template.id}
                >
                  <span
                    className="block h-24 w-full"
                    style={{
                      background: `linear-gradient(135deg, ${template.colors[0]}, ${template.colors[1]})`,
                    }}
                    aria-hidden="true"
                  />
                  <span className="flex items-center justify-between gap-2 border-t border-rule bg-ink-2/60 px-2.5 py-2 text-[12.5px] font-semibold text-paper">
                    {template.label}
                    <Laugh size={13} className="text-mute transition group-hover:text-flame" aria-hidden="true" />
                  </span>
                </button>
              ))}
            </div>
            <p className="mt-3 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
              Every template is drawn on a local canvas — no stock photos, no uploads
            </p>
          </div>

          <div className="mt-5">
            <ToolDrop
              accept={ACCEPT_IMAGE_FILES}
              onFiles={(files) => {
                const file = files[0];
                if (file) void loadFile(file);
              }}
              title="…or drop a photo to caption"
              hint="JPEG · PNG · WebP · GIF · BMP · AVIF · SVG · stays on this device"
              onSample={() => void handleSample()}
              sampleLabel="Try it with the sample photo"
              sampleBusy={sampleBusy}
            />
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
            <section className="panel overflow-hidden" aria-label="Meme preview">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                    <Laugh size={15} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-semibold text-paper">
                      {source.kind === "photo" ? source.name : `${getMemeTemplate(source.templateId).label} template`}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                      {source.width} × {source.height} px
                      {source.size > 0 ? ` · ${formatBytes(source.size)}` : " · drawn locally"} · drag the text to move it
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost shrink-0 px-2.5 py-1.5"
                  onClick={chooseAnother}
                  aria-label="Choose a different template or photo"
                  title="Choose a different template or photo"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
              <div className="flex items-center justify-center bg-[#050807] p-4 sm:p-6">
                <canvas
                  ref={previewRef}
                  data-testid="meme-preview"
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  className={`block h-auto max-h-[70vh] w-auto max-w-full touch-none rounded-[2px] shadow-[0_18px_40px_-20px_rgba(0,0,0,0.9)] ${
                    dragging ? "cursor-grabbing" : "cursor-grab"
                  }`}
                  aria-label="Meme preview — drag the top or bottom text to reposition it"
                />
              </div>
            </section>

            {result && (
              <section className="panel overflow-hidden" aria-label="Saved meme">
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
              <p className="field-label">Template</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {MEME_TEMPLATES.map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    className={`h-8 w-8 rounded-[3px] border-2 transition ${
                      source.kind === "template" && source.templateId === template.id ? "border-flame" : "border-rule hover:border-paper-dim"
                    }`}
                    style={{ background: `linear-gradient(135deg, ${template.colors[0]}, ${template.colors[1]})` }}
                    aria-label={`${template.label} template`}
                    aria-pressed={source.kind === "template" && source.templateId === template.id}
                    title={template.label}
                    onClick={() => openTemplate(template.id)}
                  />
                ))}
                <button type="button" className="btn btn-secondary px-2.5 py-1 text-[12px]" onClick={chooseAnother}>
                  <ImageIcon size={13} aria-hidden="true" />
                  Photo / template
                </button>
              </div>

              <div className="mt-4 flex items-baseline justify-between gap-2">
                <label htmlFor="meme-top" className="field-label">
                  Top text
                </label>
                <span className="font-mono text-[10.5px] tabular-nums text-mute">
                  {settings.topText.length}/{MAX_IMPACT_TEXT}
                </span>
              </div>
              <textarea
                id="meme-top"
                value={settings.topText}
                onChange={(event) => update("topText", event.target.value.slice(0, MAX_IMPACT_TEXT))}
                rows={2}
                placeholder="Top caption"
                className="textarea-dark mt-1 resize-y text-[13px]"
              />
              <label htmlFor="meme-bottom" className="field-label mt-3 block">
                Bottom text
              </label>
              <textarea
                id="meme-bottom"
                value={settings.bottomText}
                onChange={(event) => update("bottomText", event.target.value.slice(0, MAX_IMPACT_TEXT))}
                rows={2}
                placeholder="Bottom caption"
                className="textarea-dark mt-1 resize-y text-[13px]"
              />

              <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="meme-fill" className="field-label">
                    Text colour
                  </label>
                  <input
                    id="meme-fill"
                    type="color"
                    value={settings.fill}
                    onChange={(event) => update("fill", event.currentTarget.value)}
                    className="mt-2 h-8 w-full cursor-pointer rounded-[3px] border border-rule bg-ink p-0.5"
                  />
                </div>
                <div>
                  <label htmlFor="meme-stroke" className="field-label">
                    Outline
                  </label>
                  <input
                    id="meme-stroke"
                    type="color"
                    value={settings.stroke}
                    onChange={(event) => update("stroke", event.currentTarget.value)}
                    className="mt-2 h-8 w-full cursor-pointer rounded-[3px] border border-rule bg-ink p-0.5"
                  />
                </div>
              </div>

              <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-[12.5px] text-paper-dim">
                <input
                  type="checkbox"
                  checked={settings.uppercase}
                  onChange={(event) => update("uppercase", event.currentTarget.checked)}
                  className="h-4 w-4 accent-[#ff5a36]"
                />
                Uppercase caption
              </label>
            </section>

            <section className="panel p-4 sm:p-5">
              <div className="flex items-baseline justify-between gap-2">
                <label htmlFor="meme-scale" className="field-label">
                  Text size
                </label>
                <span className="font-mono text-[10.5px] tabular-nums text-mute">{Math.round(settings.typeScale * 100)}%</span>
              </div>
              <input
                id="meme-scale"
                type="range"
                min={0.5}
                max={1.6}
                step={0.05}
                value={settings.typeScale}
                onChange={(event) => update("typeScale", Number(event.currentTarget.value))}
                className="range mt-1.5"
              />
              <div className="mt-3 flex items-baseline justify-between gap-2">
                <label htmlFor="meme-outline" className="field-label">
                  Outline thickness
                </label>
                <span className="font-mono text-[10.5px] tabular-nums text-mute">{settings.outline}</span>
              </div>
              <input
                id="meme-outline"
                type="range"
                min={0}
                max={20}
                step={1}
                value={settings.outline}
                onChange={(event) => update("outline", Number(event.currentTarget.value))}
                className="range mt-1.5"
              />
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className="btn btn-secondary px-2.5 py-1.5 text-[12px]"
                  onClick={() => {
                    update("topAnchor", DEFAULT_TOP_ANCHOR);
                    update("bottomAnchor", DEFAULT_BOTTOM_ANCHOR);
                  }}
                >
                  Reset text positions
                </button>
                <button
                  type="button"
                  className="btn btn-ghost px-2.5 py-1.5 text-[12px]"
                  onClick={() => {
                    update("topText", "");
                    update("bottomText", "");
                  }}
                >
                  Clear captions
                </button>
              </div>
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
                    <label htmlFor="meme-quality" className="field-label">
                      Quality
                    </label>
                    <span className="font-mono text-[10.5px] tabular-nums text-mute">{Math.round(quality * 100)}%</span>
                  </div>
                  <input
                    id="meme-quality"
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
              <button type="button" className="btn btn-primary mt-3 w-full justify-center px-3 py-2.5 text-[13px]" onClick={() => void exportMeme()} disabled={busy}>
                {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
                {busy ? "Exporting…" : `Save ${memeExportSize(source.width, source.height).width} × ${memeExportSize(source.width, source.height).height}`}
              </button>
              {error && (
                <Notice tone="error" className="mt-3">
                  {error}
                </Notice>
              )}
            </section>

            <Notice tone="info">
              <p className="font-medium">Drawn here, capped for phone tabs</p>
              <p className="mt-1 text-paper-dim">
                Photos export at their own size up to {MAX_EXPORT_SIDE} px on the longest side; templates export at 1080 ×
                1080. Captions use the system Impact face where installed (bundled Bricolage Grotesque otherwise) — no
                remote fonts. Drag either caption on the preview to place it; positions snap inside the card edges.
              </p>
            </Notice>
          </aside>
        </div>
      )}
    </ToolFrame>
  );
}
