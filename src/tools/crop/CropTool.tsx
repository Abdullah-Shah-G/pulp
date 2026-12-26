import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  Download,
  FlipHorizontal2,
  FlipVertical2,
  LoaderCircle,
  RotateCcw,
  RotateCw,
  X,
} from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { decodeImage, type DecodedImage } from "../../lib/decode";
import { downloadBlob, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import {
  ACCEPT_IMAGE_FILES,
  EXPORT_FORMATS,
  cropCanvas,
  drawOriented,
  encodeCanvas,
  exportFormat,
  fitAspectRect,
  orientedSize,
  type ExportMime,
  type NormalizedRect,
  type Rotation,
} from "../../lib/imageOps";
import { cropPixels, moveCrop, resizeCrop, type CropHandle } from "../../lib/cropMath";
import { createSamplePhoto } from "../../lib/sample";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("crop-rotate")!;

interface SourceState {
  name: string;
  size: number;
  image: DecodedImage;
  width: number;
  height: number;
}

const RATIOS: Array<{ id: string; label: string; value: number | null }> = [
  { id: "free", label: "Free", value: null },
  { id: "1:1", label: "1:1", value: 1 },
  { id: "4:5", label: "4:5", value: 4 / 5 },
  { id: "3:2", label: "3:2", value: 3 / 2 },
  { id: "16:9", label: "16:9", value: 16 / 9 },
  { id: "9:16", label: "9:16", value: 9 / 16 },
];

interface DragState {
  mode: "move" | CropHandle;
  startX: number;
  startY: number;
  rect: NormalizedRect;
}

interface CropResult {
  url: string;
  blob: Blob;
  name: string;
  width: number;
  height: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong while reading this image.";
}

export default function CropTool() {
  const [source, setSource] = useState<SourceState | null>(null);
  const [rotation, setRotation] = useState<Rotation>(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [ratioId, setRatioId] = useState("free");
  const [rect, setRect] = useState<NormalizedRect>({ x: 0, y: 0, w: 1, h: 1 });
  const [mime, setMime] = useState<ExportMime>("image/jpeg");
  const [quality, setQuality] = useState(0.9);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CropResult | null>(null);

  const previewRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const sourceRef = useRef<SourceState | null>(null);
  const resultRef = useRef<CropResult | null>(null);

  const ratio = RATIOS.find((entry) => entry.id === ratioId) ?? RATIOS[0]!;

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
          throw new Error("This image is larger than 100 megapixels. Resize it first, then crop.");
        }
        releaseSource();
        const next: SourceState = {
          name: file.name ?? "image",
          size: file.size,
          image: decoded,
          width: decoded.width,
          height: decoded.height,
        };
        decoded = undefined;
        sourceRef.current = next;
        setSource(next);
        setRotation(0);
        setFlipH(false);
        setFlipV(false);
        setRatioId("free");
        setRect({ x: 0, y: 0, w: 1, h: 1 });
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

  const oriented = source ? orientedSize(source.width, source.height, rotation) : { width: 1, height: 1 };

  // Paint the preview whenever the source or orientation changes.
  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !source) return;
    const size = orientedSize(source.width, source.height, rotation);
    const scale = Math.min(1, 920 / size.width, 600 / size.height);
    const width = Math.max(1, Math.round(size.width * scale));
    const height = Math.max(1, Math.round(size.height * scale));
    const orientedCanvas = drawOriented(
      source.image.source,
      rotation,
      flipH,
      flipV,
      width,
      height,
    );
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, width, height);
    context.drawImage(orientedCanvas, 0, 0);
  }, [source, rotation, flipH, flipV]);

  const chooseRatio = (id: string) => {
    const next = RATIOS.find((entry) => entry.id === id) ?? RATIOS[0]!;
    setRatioId(id);
    setRect(fitAspectRect(next.value, oriented.width, oriented.height));
  };

  const rotate = (direction: -1 | 1) => {
    if (!source) return;
    const next = (((rotation + direction * 90) % 360) + 360) % 360;
    const nextRotation = next as Rotation;
    setRotation(nextRotation);
    const size = orientedSize(source.width, source.height, nextRotation);
    setRect(fitAspectRect(ratio.value, size.width, size.height));
  };

  const clearSource = () => {
    releaseSource();
    setSource(null);
    setError(null);
    clearResult();
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!source || event.button !== 0) return;
    const target = event.target as HTMLElement;
    const handle = target.closest<HTMLElement>("[data-handle]")?.dataset.handle as CropHandle | undefined;
    const inBox = Boolean(target.closest("[data-crop-box]"));
    if (!handle && !inBox) return;
    event.preventDefault();
    dragRef.current = {
      mode: handle ?? "move",
      startX: event.clientX,
      startY: event.clientY,
      rect,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const stage = stageRef.current;
    if (!drag || !stage || !source) return;
    const bounds = stage.getBoundingClientRect();
    if (bounds.width === 0 || bounds.height === 0) return;
    const dx = (event.clientX - drag.startX) / bounds.width;
    const dy = (event.clientY - drag.startY) / bounds.height;
    if (drag.mode === "move") {
      setRect(moveCrop(drag.rect, dx, dy));
    } else {
      setRect(resizeCrop(drag.rect, drag.mode, dx, dy, ratio.value, oriented.width / oriented.height));
    }
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleExport = async () => {
    if (!source || busy) return;
    const run = startToolRun(meta.slug, "saving the crop");
    setBusy(true);
    setError(null);
    try {
      const size = orientedSize(source.width, source.height, rotation);
      const full = drawOriented(
        source.image.source,
        rotation,
        flipH,
        flipV,
        size.width,
        size.height,
      );
      const cropped = cropCanvas(full, rect, mime === "image/jpeg" ? "#ffffff" : null);
      const blob = await encodeCanvas(cropped, mime, quality);
      run.guard();
      clearResult();
      const next: CropResult = {
        url: URL.createObjectURL(blob),
        blob,
        name: `${safeStem(source.name, "image")}-crop.${exportFormat(mime).extension}`,
        width: cropped.width,
        height: cropped.height,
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

  const pixelSize = cropPixels(rect, oriented.width, oriented.height);
  const format = exportFormat(mime);

  return (
    <ToolFrame meta={meta}>
      {!source ? (
        <div className="mx-auto max-w-2xl">
          <ToolDrop
            accept={ACCEPT_IMAGE_FILES}
            onFiles={handleFiles}
            title="Drop a photo to crop"
            hint="JPEG · PNG · WebP · GIF · BMP · up to 100 MP"
            onSample={() => void handleSample()}
            sampleLabel="Try it with a sample photo"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            Drag the crop box, pull a corner to resize, pick a ratio and export. Nothing is uploaded.
          </p>
          {error && (
            <Notice tone="error" className="mt-4">
              {error}
            </Notice>
          )}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(300px,0.8fr)]">
          <section className="panel overflow-hidden" aria-label="Crop preview">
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
                  onClick={() => rotate(-1)}
                  aria-label="Rotate 90 degrees left"
                  title="Rotate left"
                >
                  <RotateCcw size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-ghost px-2.5 py-1.5"
                  onClick={() => rotate(1)}
                  aria-label="Rotate 90 degrees right"
                  title="Rotate right"
                >
                  <RotateCw size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={`btn btn-ghost px-2.5 py-1.5 ${flipH ? "border-flame text-flame" : ""}`}
                  onClick={() => setFlipH((value) => !value)}
                  aria-pressed={flipH}
                  aria-label="Flip horizontally"
                  title="Flip horizontally"
                >
                  <FlipHorizontal2 size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={`btn btn-ghost px-2.5 py-1.5 ${flipV ? "border-flame text-flame" : ""}`}
                  onClick={() => setFlipV((value) => !value)}
                  aria-pressed={flipV}
                  aria-label="Flip vertically"
                  title="Flip vertically"
                >
                  <FlipVertical2 size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-ghost px-2.5 py-1.5"
                  onClick={clearSource}
                  aria-label="Choose a different photo"
                  title="Choose a different photo"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="flex min-h-[300px] items-center justify-center overflow-hidden bg-[#050807] p-4 sm:p-6">
              <div
                ref={stageRef}
                className="relative inline-block max-w-full touch-none select-none overflow-hidden rounded-[3px] leading-[0]"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                data-testid="crop-stage"
              >
                <canvas
                  ref={previewRef}
                  className="block h-auto max-h-[600px] w-auto max-w-full"
                  aria-label="Photo preview with crop overlay"
                />
                <div
                  data-crop-box
                  className="absolute cursor-move border-2 border-flame"
                  style={{
                    left: `${rect.x * 100}%`,
                    top: `${rect.y * 100}%`,
                    width: `${rect.w * 100}%`,
                    height: `${rect.h * 100}%`,
                    boxShadow: "0 0 0 9999px rgba(6, 9, 8, 0.6)",
                  }}
                >
                  <span className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-paper/25" aria-hidden="true" />
                  <span className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-paper/25" aria-hidden="true" />
                  <span className="pointer-events-none absolute inset-y-0 left-1/3 w-px bg-paper/25" aria-hidden="true" />
                  <span className="pointer-events-none absolute inset-y-0 left-2/3 w-px bg-paper/25" aria-hidden="true" />
                  {(["nw", "ne", "sw", "se"] as const).map((handle) => (
                    <span
                      key={handle}
                      data-handle={handle}
                      aria-hidden="true"
                      className={`absolute h-4 w-4 border-2 border-ink bg-paper shadow-[0_0_0_1px_rgba(244,241,230,0.6)] ${
                        handle === "nw"
                          ? "-left-2 -top-2 cursor-nwse-resize"
                          : handle === "ne"
                            ? "-right-2 -top-2 cursor-nesw-resize"
                            : handle === "sw"
                              ? "-bottom-2 -left-2 cursor-nesw-resize"
                              : "-bottom-2 -right-2 cursor-nwse-resize"
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
            <p className="border-t border-rule-soft px-4 py-2.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
              Drag to move · pull a corner to resize · crop ={" "}
              <span className="text-paper">{pixelSize.width} × {pixelSize.height} px</span>
            </p>
          </section>

          <aside className="flex flex-col gap-4">
            <section className="panel p-4 sm:p-5">
              <p className="field-label">Aspect ratio</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {RATIOS.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className="chip px-3 py-1.5"
                    aria-pressed={ratioId === entry.id}
                    onClick={() => chooseRatio(entry.id)}
                  >
                    {entry.label}
                  </button>
                ))}
              </div>

              <p className="field-label mt-5">Output format</p>
              <div className="seg mt-2 grid-cols-3" role="group" aria-label="Output format">
                {EXPORT_FORMATS.map((entry) => (
                  <button
                    key={entry.mime}
                    type="button"
                    className="seg-btn"
                    aria-pressed={mime === entry.mime}
                    onClick={() => setMime(entry.mime)}
                  >
                    {entry.label}
                  </button>
                ))}
              </div>

              <div className="mt-4">
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor="crop-quality" className="text-[12px] text-paper-dim">
                    Quality
                  </label>
                  <span className="font-mono text-[12px] tabular-nums text-paper">
                    {format.lossless ? "Lossless" : `${Math.round(quality * 100)} / 100`}
                  </span>
                </div>
                <input
                  id="crop-quality"
                  type="range"
                  min={10}
                  max={100}
                  step={1}
                  value={Math.round(quality * 100)}
                  disabled={format.lossless}
                  onChange={(event) => setQuality(Number(event.target.value) / 100)}
                  className={`range mt-1 ${format.lossless ? "opacity-40" : ""}`}
                />
                <p className="hint">
                  {format.lossless
                    ? "PNG is lossless, so quality does not apply."
                    : mime === "image/jpeg"
                      ? "JPEG paints transparent pixels white."
                      : "WebP keeps transparency and is usually smaller than JPEG."}
                </p>
              </div>

              <button
                type="button"
                className="btn btn-primary mt-5 w-full"
                onClick={() => void handleExport()}
                disabled={busy}
              >
                {busy ? (
                  <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Download size={16} strokeWidth={2.3} aria-hidden="true" />
                )}
                {busy ? "Cutting…" : `Crop & save ${format.label}`}
              </button>
              <p className="mt-2 text-center font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                {pixelSize.width} × {pixelSize.height} px → {safeStem(source.name, "image")}-crop.{format.extension}
              </p>
            </section>

            {error && <Notice tone="error">{error}</Notice>}

            {result && (
              <section className="panel overflow-hidden" aria-label="Crop result">
                <img loading="lazy" decoding="async"
                  src={result.url}
                  alt="Cropped result"
                  className="max-h-56 w-full bg-[#050807] object-contain"
                />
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
