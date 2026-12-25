import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Camera, Download, Image as ImageIcon, LoaderCircle, Move, RotateCcw, Ruler, Sparkles, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { decodeImage } from "../../lib/decode";
import { downloadBlob, safeStem } from "../../lib/files";
import {
  ID_PHOTO_PRESETS,
  ID_SHEETS,
  computeCropSource,
  customPreset,
  getPreset,
  getSheet,
  layoutSheet,
  photoPixelSize,
  type IdPhotoPreset,
  type SheetId,
} from "../../lib/idPhoto";
import { ACCEPT_IMAGE_FILES, encodeCanvas, type ExportMime } from "../../lib/imageOps";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("id-photo")!;

const MAX_PIXELS = 60_000_000;
const MAX_PREVIEW_WIDTH = 360;

interface LoadedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  name: string;
  release: () => void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong while opening this photo.";
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Draw a stylised, obviously synthetic portrait locally so nobody has to upload a face to try the tool. */
async function createSamplePortrait(): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = 900;
  canvas.height = 1200;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available in this browser.");

  const background = ctx.createLinearGradient(0, 0, 0, 1200);
  background.addColorStop(0, "#eef2f5");
  background.addColorStop(1, "#d7e0e8");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 900, 1200);

  // Neck
  ctx.fillStyle = "#d99a72";
  ctx.beginPath();
  ctx.ellipse(450, 770, 92, 155, 0, 0, Math.PI * 2);
  ctx.fill();

  // Jacket and shoulders
  const jacket = ctx.createLinearGradient(0, 760, 0, 1200);
  jacket.addColorStop(0, "#28363d");
  jacket.addColorStop(1, "#111b20");
  ctx.fillStyle = jacket;
  ctx.beginPath();
  ctx.moveTo(0, 1200);
  ctx.bezierCurveTo(40, 980, 250, 840, 380, 805);
  ctx.lineTo(520, 805);
  ctx.bezierCurveTo(650, 840, 860, 980, 900, 1200);
  ctx.closePath();
  ctx.fill();

  // Shirt collar
  ctx.fillStyle = "#f7f6f2";
  ctx.beginPath();
  ctx.moveTo(375, 800);
  ctx.lineTo(450, 965);
  ctx.lineTo(525, 800);
  ctx.lineTo(480, 790);
  ctx.lineTo(450, 852);
  ctx.lineTo(420, 790);
  ctx.closePath();
  ctx.fill();

  // Ears
  ctx.fillStyle = "#d9986e";
  ctx.beginPath();
  ctx.ellipse(247, 512, 34, 62, 0, 0, Math.PI * 2);
  ctx.ellipse(653, 512, 34, 62, 0, 0, Math.PI * 2);
  ctx.fill();

  // Face
  const skin = ctx.createRadialGradient(390, 410, 40, 450, 520, 310);
  skin.addColorStop(0, "#f4c6a4");
  skin.addColorStop(1, "#d8966c");
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.ellipse(450, 480, 205, 275, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hair
  ctx.fillStyle = "#2a1c16";
  ctx.beginPath();
  ctx.moveTo(238, 430);
  ctx.bezierCurveTo(208, 230, 318, 155, 450, 155);
  ctx.bezierCurveTo(592, 155, 704, 238, 662, 438);
  ctx.bezierCurveTo(640, 334, 598, 296, 540, 300);
  ctx.bezierCurveTo(468, 306, 398, 334, 348, 356);
  ctx.bezierCurveTo(298, 372, 268, 398, 238, 430);
  ctx.closePath();
  ctx.fill();

  // Cheek warmth
  ctx.fillStyle = "rgba(214, 120, 94, 0.16)";
  ctx.beginPath();
  ctx.ellipse(332, 575, 52, 30, 0, 0, Math.PI * 2);
  ctx.ellipse(568, 575, 52, 30, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eyebrows
  ctx.strokeStyle = "#3a2a21";
  ctx.lineWidth = 15;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(334, 452);
  ctx.quadraticCurveTo(374, 433, 416, 445);
  ctx.moveTo(484, 445);
  ctx.quadraticCurveTo(526, 433, 566, 452);
  ctx.stroke();

  // Eyes
  for (const cx of [375, 525]) {
    ctx.fillStyle = "#fbfbf8";
    ctx.beginPath();
    ctx.ellipse(cx, 497, 45, 23, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#3b4b4c";
    ctx.beginPath();
    ctx.arc(cx + 3, 499, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#101414";
    ctx.beginPath();
    ctx.arc(cx + 3, 499, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(cx - 3, 492, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Nose
  ctx.strokeStyle = "#b97755";
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(450, 505);
  ctx.bezierCurveTo(444, 548, 434, 572, 448, 584);
  ctx.bezierCurveTo(460, 593, 474, 586, 478, 572);
  ctx.stroke();

  // Smile
  ctx.strokeStyle = "#96473f";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(394, 634);
  ctx.quadraticCurveTo(450, 672, 506, 634);
  ctx.stroke();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => (value ? resolve(value) : reject(new Error("Couldn't draw the sample portrait."))), "image/png");
  });
  canvas.width = 0;
  canvas.height = 0;
  return new File([blob], "allforone-sample-portrait.png", { type: "image/png", lastModified: Date.now() });
}

export default function IdPhotoTool() {
  const [presetId, setPresetId] = useState(ID_PHOTO_PRESETS[0]!.id);
  const [customWidth, setCustomWidth] = useState("35");
  const [customHeight, setCustomHeight] = useState("45");
  const [sheetId, setSheetId] = useState<SheetId>("4x6");
  const [exportMime, setExportMime] = useState<ExportMime>("image/png");
  const [zoom, setZoom] = useState(1);
  const [focal, setFocal] = useState({ x: 0.5, y: 0.5 });
  const [image, setImage] = useState<LoadedImage | null>(null);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const imageRef = useRef<LoadedImage | null>(null);
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; focalX: number; focalY: number } | null>(null);

  useEffect(
    () => () => {
      imageRef.current?.release();
      imageRef.current = null;
    },
    [],
  );

  const preset: IdPhotoPreset = useMemo(() => {
    if (presetId === "custom") {
      const width = Number(customWidth) > 0 ? Number(customWidth) : 35;
      const height = Number(customHeight) > 0 ? Number(customHeight) : 45;
      return customPreset(width, height);
    }
    return getPreset(presetId);
  }, [customHeight, customWidth, presetId]);

  const photoSize = useMemo(() => photoPixelSize(preset), [preset]);
  const sheet = useMemo(() => getSheet(sheetId), [sheetId]);
  const layout = useMemo(() => layoutSheet(sheet, photoSize.width, photoSize.height), [photoSize.height, photoSize.width, sheet]);

  const loadFile = useCallback(async (file: Blob & { name?: string }) => {
    const run = startToolRun(meta.slug, "opening a photo");
    setBusy(true);
    setError(null);
    setSaved(null);
    let decoded: Awaited<ReturnType<typeof decodeImage>> | undefined;
    try {
      decoded = await decodeImage(file);
      run.guard();
      if (decoded.width * decoded.height > MAX_PIXELS) {
        throw new Error("This photo is larger than 60 megapixels. Resize it first, then make the sheet.");
      }
      const previous = imageRef.current;
      const next: LoadedImage = {
        source: decoded.source,
        width: decoded.width,
        height: decoded.height,
        name: file.name ?? "photo",
        release: decoded.release,
      };
      decoded = undefined;
      previous?.release();
      imageRef.current = next;
      setImage(next);
      setZoom(1);
      setFocal({ x: 0.5, y: 0.5 });
    } catch (caught) {
      decoded?.release();
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  }, []);

  const handleSample = useCallback(async () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "drawing a sample portrait");
    setSampleBusy(true);
    try {
      const file = await createSamplePortrait();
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
    imageRef.current?.release();
    imageRef.current = null;
    setImage(null);
    setError(null);
    setSaved(null);
    setZoom(1);
    setFocal({ x: 0.5, y: 0.5 });
  };

  // Repaint the preview whenever the photo, crop, zoom or size changes.
  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !image) return;
    const aspect = preset.widthMm / preset.heightMm;
    const width = MAX_PREVIEW_WIDTH;
    const height = Math.max(1, Math.round(width / aspect));
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const crop = computeCropSource(image.width, image.height, aspect, zoom, focal.x, focal.y);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(image.source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, width, height);
  }, [focal, image, preset.heightMm, preset.widthMm, zoom]);

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!image) return;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic events and some inputs have no active pointer to capture.
    }
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      focalX: focal.x,
      focalY: focal.y,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dx = (event.clientX - drag.startX) / rect.width;
    const dy = (event.clientY - drag.startY) / rect.height;
    setFocal({
      x: clamp(drag.focalX - dx, 0, 1),
      y: clamp(drag.focalY - dy, 0, 1),
    });
  };

  const endDrag = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore capture release failures.
    }
  };

  const resetCrop = () => {
    setZoom(1);
    setFocal({ x: 0.5, y: 0.5 });
  };

  const exportExtension = exportMime === "image/png" ? "png" : "jpg";
  const exportQuality = exportMime === "image/jpeg" ? 0.95 : 1;

  const downloadSingle = async () => {
    if (!image || busy) return;
    const run = startToolRun(meta.slug, "rendering a single photo");
    setBusy(true);
    setError(null);
    setSaved(null);
    let canvas: HTMLCanvasElement | null = null;
    try {
      canvas = document.createElement("canvas");
      canvas.width = photoSize.width;
      canvas.height = photoSize.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas is not available in this browser.");
      const aspect = preset.widthMm / preset.heightMm;
      const crop = computeCropSource(image.width, image.height, aspect, zoom, focal.x, focal.y);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image.source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, canvas.width, canvas.height);
      run.guard();
      const blob = await encodeCanvas(canvas, exportMime, exportQuality);
      run.guard();
      const name = `${safeStem(image.name, "photo")}-${preset.id}-${photoSize.width}x${photoSize.height}.${exportExtension}`;
      downloadBlob(blob, name);
      setSaved(name);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  const downloadSheet = async () => {
    if (!image || busy || !layout.fits) return;
    const run = startToolRun(meta.slug, "composing a print sheet");
    setBusy(true);
    setError(null);
    setSaved(null);
    let canvas: HTMLCanvasElement | null = null;
    try {
      canvas = document.createElement("canvas");
      canvas.width = sheet.widthPx;
      canvas.height = sheet.heightPx;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas is not available in this browser.");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const aspect = preset.widthMm / preset.heightMm;
      const crop = computeCropSource(image.width, image.height, aspect, zoom, focal.x, focal.y);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      for (const placement of layout.placements) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(placement.x, placement.y, placement.w, placement.h);
        ctx.clip();
        ctx.drawImage(
          image.source,
          crop.sx,
          crop.sy,
          crop.sw,
          crop.sh,
          placement.x,
          placement.y,
          placement.w,
          placement.h,
        );
        ctx.restore();
      }
      // Cut guides: a hairline around each photo plus short ticks at the corners.
      ctx.strokeStyle = "#bdbdbd";
      ctx.lineWidth = 1;
      for (const placement of layout.placements) {
        const left = placement.x + 0.5;
        const top = placement.y + 0.5;
        const right = placement.x + placement.w - 0.5;
        const bottom = placement.y + placement.h - 0.5;
        ctx.strokeRect(left, top, placement.w - 1, placement.h - 1);
        const tick = 14;
        ctx.beginPath();
        ctx.moveTo(left - tick, top);
        ctx.lineTo(left + tick, top);
        ctx.moveTo(left, top - tick);
        ctx.lineTo(left, top + tick);
        ctx.moveTo(right - tick, top);
        ctx.lineTo(right + tick, top);
        ctx.moveTo(right, top - tick);
        ctx.lineTo(right, top + tick);
        ctx.moveTo(left - tick, bottom);
        ctx.lineTo(left + tick, bottom);
        ctx.moveTo(left, bottom - tick);
        ctx.lineTo(left, bottom + tick);
        ctx.moveTo(right - tick, bottom);
        ctx.lineTo(right + tick, bottom);
        ctx.moveTo(right, bottom - tick);
        ctx.lineTo(right, bottom + tick);
        ctx.stroke();
      }
      run.guard();
      const blob = await encodeCanvas(canvas, exportMime, exportQuality);
      run.guard();
      const name = `allforone-id-photo-sheet-${preset.id}-${sheet.id}-${layout.count}x.${exportExtension}`;
      downloadBlob(blob, name);
      setSaved(name);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(310px,0.88fr)]">
        <div className="flex flex-col gap-4">
          <section className="panel overflow-hidden" aria-label="Photo and crop">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                  <Camera size={15} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="field-label">Photo &amp; face guide</p>
                  <p className="mt-0.5 truncate font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                    {image ? `${image.name} · ${image.width} × ${image.height} px` : "Wait for a photo"}
                  </p>
                </div>
              </div>
              {image && (
                <button
                  type="button"
                  className="btn btn-ghost shrink-0 px-2.5 py-1.5"
                  onClick={chooseAnother}
                  aria-label="Choose a different photo"
                  title="Choose a different photo"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
            </div>

            {!image ? (
              <div className="p-4">
                <ToolDrop
                  accept={ACCEPT_IMAGE_FILES}
                  onFiles={(files) => {
                    const picked = files[0];
                    if (picked) void loadFile(picked);
                  }}
                  title="Drop a portrait to make ID photos"
                  hint="JPEG · PNG · WebP · up to 60 MP · stays on this device"
                  icon={busy ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <ImageIcon size={18} aria-hidden="true" />}
                  disabled={busy}
                  onSample={() => void handleSample()}
                  sampleLabel="Try it with a drawn sample portrait"
                  sampleBusy={sampleBusy}
                />
                <p className="mt-3 text-center font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  The sample is a locally drawn illustration, not a real person
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-4 p-4">
                <div className="overflow-hidden rounded-[3px] border border-rule bg-[#050807] p-3">
                  <div className="relative mx-auto inline-block max-w-full" style={{ width: MAX_PREVIEW_WIDTH }}>
                    <div className="relative inline-block max-w-full">
                      <canvas
                        ref={previewRef}
                        data-testid="id-preview-canvas"
                        onPointerDown={onPointerDown}
                        onPointerMove={onPointerMove}
                        onPointerUp={endDrag}
                        onPointerCancel={endDrag}
                        className="block h-auto max-h-[25rem] w-auto max-w-full cursor-grab touch-none select-none active:cursor-grabbing"
                        aria-label="ID photo crop preview — drag to reposition the face"
                      />
                      <svg
                        data-testid="face-guide"
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none"
                        className="pointer-events-none absolute inset-0 h-full w-full"
                        aria-hidden="true"
                      >
                        <ellipse
                          cx="50"
                          cy="37"
                          rx="23"
                          ry="27"
                          fill="none"
                          stroke="#6ee7c8"
                          strokeWidth="1.5"
                          strokeDasharray="3 3"
                          vectorEffect="non-scaling-stroke"
                          opacity="0.9"
                        />
                        <path
                          d="M 10 98 C 16 76, 33 68, 50 68 C 67 68, 84 76, 90 98"
                          fill="none"
                          stroke="#6ee7c8"
                          strokeWidth="1.5"
                          strokeDasharray="3 3"
                          vectorEffect="non-scaling-stroke"
                          opacity="0.9"
                        />
                        <line x1="50" y1="3" x2="50" y2="97" stroke="#6ee7c8" strokeWidth="1" strokeDasharray="2 5" vectorEffect="non-scaling-stroke" opacity="0.4" />
                      </svg>
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor="id-zoom" className="field-label">
                      Zoom
                    </label>
                    <span className="font-mono text-[10.5px] tabular-nums text-mute">{zoom.toFixed(2)}×</span>
                  </div>
                  <input
                    id="id-zoom"
                    type="range"
                    min={1}
                    max={2.5}
                    step={0.05}
                    value={zoom}
                    onChange={(event) => setZoom(Number(event.currentTarget.value))}
                    className="range mt-1.5"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                    <Move size={12} aria-hidden="true" />
                    Drag the preview to reposition
                  </p>
                  <button type="button" className="btn btn-ghost px-2.5 py-1.5 text-[12px]" onClick={resetCrop}>
                    <RotateCcw size={13} aria-hidden="true" />
                    Reset crop
                  </button>
                </div>
              </div>
            )}
          </section>

          <Notice tone="info">
            <p className="font-medium">How the crop works</p>
            <p className="mt-1 text-paper-dim">
              The preview crops your photo to the chosen size. The mint oval and shoulder curve are a visual guide only — no
              face detection runs. Drag to move the crop, zoom in to make the head fill the oval, and aim for a plain
              background, even lighting and a neutral expression.
            </p>
          </Notice>
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="Photo size and sheet settings">
            <div className="flex items-center gap-2">
              <Ruler size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Size &amp; sheet</p>
            </div>

            <p className="field-label mt-4">Photo size</p>
            <div className="mt-2 grid grid-cols-2 gap-2" role="group" aria-label="Photo size preset">
              {ID_PHOTO_PRESETS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={presetId === option.id}
                  onClick={() => setPresetId(option.id)}
                  data-testid={`preset-${option.id}`}
                  className={`rounded-[3px] border px-3 py-2 text-left transition ${
                    presetId === option.id ? "border-flame bg-flame/10" : "border-rule bg-ink-2/50 hover:border-mute"
                  }`}
                >
                  <span className="block text-[12.5px] font-semibold text-paper">{option.label}</span>
                  <span className="mt-0.5 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-mute">{option.detail}</span>
                </button>
              ))}
              <button
                type="button"
                aria-pressed={presetId === "custom"}
                onClick={() => setPresetId("custom")}
                data-testid="preset-custom"
                className={`rounded-[3px] border px-3 py-2 text-left transition ${
                  presetId === "custom" ? "border-flame bg-flame/10" : "border-rule bg-ink-2/50 hover:border-mute"
                }`}
              >
                <span className="block text-[12.5px] font-semibold text-paper">Custom size</span>
                <span className="mt-0.5 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-mute">Pick your own mm</span>
              </button>
            </div>

            {presetId === "custom" && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="id-custom-width" className="field-label">
                    Width (mm)
                  </label>
                  <input
                    id="id-custom-width"
                    type="number"
                    min={20}
                    max={120}
                    step={1}
                    value={customWidth}
                    onChange={(event) => setCustomWidth(event.target.value)}
                    className="input-dark mt-1.5 font-mono text-[12.5px]"
                  />
                </div>
                <div>
                  <label htmlFor="id-custom-height" className="field-label">
                    Height (mm)
                  </label>
                  <input
                    id="id-custom-height"
                    type="number"
                    min={20}
                    max={160}
                    step={1}
                    value={customHeight}
                    onChange={(event) => setCustomHeight(event.target.value)}
                    className="input-dark mt-1.5 font-mono text-[12.5px]"
                  />
                </div>
                <p className="col-span-2 font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                  Clamped to 20–120 × 20–160 mm · {photoSize.width} × {photoSize.height} px at 300 dpi
                </p>
              </div>
            )}

            <p className="field-label mt-4">Print sheet</p>
            <div className="mt-2 grid gap-2" role="group" aria-label="Print sheet">
              {ID_SHEETS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={sheetId === option.id}
                  onClick={() => setSheetId(option.id)}
                  data-testid={`sheet-${option.id}`}
                  className={`rounded-[3px] border px-3 py-2 text-left transition ${
                    sheetId === option.id ? "border-flame bg-flame/10" : "border-rule bg-ink-2/50 hover:border-mute"
                  }`}
                >
                  <span className="block text-[12.5px] font-semibold text-paper">{option.label}</span>
                  <span className="mt-0.5 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-mute">{option.detail}</span>
                </button>
              ))}
            </div>

            <div className="mt-4 rounded-[3px] border border-rule bg-ink-2/50 px-3 py-2.5" data-testid="id-layout-summary">
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">One photo</p>
              <p className="mt-1 font-mono text-[12.5px] tabular-nums text-paper">
                {photoSize.width} × {photoSize.height} px · 300 dpi
              </p>
              <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">Sheet</p>
              {layout.fits ? (
                <p className="mt-1 text-[12.5px] leading-relaxed text-paper-dim">
                  Fits <span className="font-semibold text-mint">{layout.count}</span>{" "}
                  {layout.count === 1 ? "photo" : "photos"} in a {layout.columns} × {layout.rows} grid with cut guides.
                </p>
              ) : (
                <p className="mt-1 text-[12.5px] leading-relaxed text-amber">
                  This photo ({preset.detail}) is larger than the sheet with margins. Choose A4 or a smaller size — the single
                  photo download still works.
                </p>
              )}
            </div>

            <p className="field-label mt-4">Download format</p>
            <div className="seg mt-2 grid-cols-2" role="group" aria-label="Download format">
              <button type="button" className="seg-btn" aria-pressed={exportMime === "image/png"} onClick={() => setExportMime("image/png")}>
                PNG
              </button>
              <button type="button" className="seg-btn" aria-pressed={exportMime === "image/jpeg"} onClick={() => setExportMime("image/jpeg")}>
                JPEG
              </button>
            </div>

            <button
              type="button"
              className="btn btn-primary mt-3 w-full justify-center px-3 py-2.5 text-[13px]"
              onClick={() => void downloadSheet()}
              disabled={!image || busy || !layout.fits}
              data-testid="id-download-sheet"
            >
              {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
              Download print sheet
            </button>
            <button
              type="button"
              className="btn btn-secondary mt-2 w-full justify-center px-3 py-2.5 text-[13px]"
              onClick={() => void downloadSingle()}
              disabled={!image || busy}
              data-testid="id-download-single"
            >
              <Download size={14} aria-hidden="true" />
              Download single photo
            </button>

            {saved && (
              <p className="mt-2 break-all text-center font-mono text-[10.5px] text-mint" data-testid="id-saved">
                Saved {saved}
              </p>
            )}
            {error && (
              <Notice tone="error" className="mt-3">
                {error}
              </Notice>
            )}
          </section>

          <Notice tone="warn">
            <p className="font-medium">Check the rules before you print</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
              <li>Sizes are common 2026 requirements, not legal advice — confirm head height, background and recency rules with your authority.</li>
              <li>Print the sheet at 100% / actual size (no “fit to page”) on photo paper or matte paper so 300 dpi dimensions stay true.</li>
              <li>JPEG is smaller; PNG keeps the sharpest text-free edges. The guides are light grey hairlines outside each photo.</li>
              <li>Everything is cropped and composed on this device. No upload, no face recognition, no face data sent anywhere.</li>
            </ul>
          </Notice>

          <div className="flex items-center justify-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-mute">
            <Sparkles size={12} aria-hidden="true" />
            Cropped, laid out and saved on this device
          </div>
        </aside>
      </div>
    </ToolFrame>
  );
}
