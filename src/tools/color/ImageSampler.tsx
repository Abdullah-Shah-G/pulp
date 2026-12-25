import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ImageDown, MousePointerClick, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import { decodeImage, type DecodedImage } from "../../lib/decode";
import { extractPalette, rgbToHex, type PaletteColor, type Rgb } from "../../lib/color";
import { ACCEPT_IMAGE_FILES } from "../../lib/imageOps";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("color-tools")!;

const MAX_PIXELS = 40_000_000;
const MAX_SAMPLE_SIDE = 1400;
const PALETTE_COLORS = 6;

interface ImageInfo {
  name: string;
  width: number;
  height: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong while reading this image.";
}

/** Locally drawn sample with brand colours, a gradient and dots to sample from. */
async function createSampleImage(): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = 420;
  canvas.height = 280;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available in this browser.");
  const sky = ctx.createLinearGradient(0, 0, 420, 280);
  sky.addColorStop(0, "#ffb454");
  sky.addColorStop(0.5, "#ff5a36");
  sky.addColorStop(1, "#0c100f");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 420, 280);
  ctx.fillStyle = "#6ee7c8";
  ctx.fillRect(24, 24, 120, 72);
  ctx.fillStyle = "#f4f1e6";
  ctx.beginPath();
  ctx.arc(320, 78, 46, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#0c100f";
  ctx.fillRect(24, 200, 150, 56);
  ctx.fillStyle = "#3b82f6";
  ctx.beginPath();
  ctx.arc(260, 200, 40, 0, Math.PI * 2);
  ctx.fill();
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => (value ? resolve(value) : reject(new Error("Couldn't draw the sample image."))), "image/png");
  });
  return new File([blob], "allforone-sample-colours.png", { type: "image/png", lastModified: Date.now() });
}

interface ImageSamplerProps {
  onPick: (rgb: Rgb) => void;
}

export default function ImageSampler({ onPick }: ImageSamplerProps) {
  const [info, setInfo] = useState<ImageInfo | null>(null);
  const [palette, setPalette] = useState<PaletteColor[]>([]);
  const [pickedHex, setPickedHex] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sourceRef = useRef<HTMLCanvasElement | null>(null);
  const viewRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);

  useEffect(
    () => () => {
      sourceRef.current = null;
    },
    [],
  );

  const loadFile = useCallback(
    async (file: Blob & { name?: string }) => {
      const run = startToolRun(meta.slug, "reading an image for colour sampling");
      setBusy(true);
      setError(null);
      let decoded: DecodedImage | undefined;
      try {
        decoded = await decodeImage(file);
        run.guard();
        if (decoded.width * decoded.height > MAX_PIXELS) {
          throw new Error("This image is larger than 40 megapixels. Resize it first, then sample colours.");
        }
        const scale = Math.min(1, MAX_SAMPLE_SIDE / Math.max(decoded.width, decoded.height));
        const width = Math.max(1, Math.round(decoded.width * scale));
        const height = Math.max(1, Math.round(decoded.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) throw new Error("Canvas is not available in this browser.");
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(decoded.source, 0, 0, width, height);
        run.guard();
        const pixels = ctx.getImageData(0, 0, width, height).data;
        const nextPalette = extractPalette(pixels, PALETTE_COLORS);
        run.guard();
        sourceRef.current = canvas;
        setPalette(nextPalette);
        setPickedHex(null);
        setInfo({ name: file.name ?? "image", width, height });
      } catch (caught) {
        if (isRunCancelled(caught) || run.cancelled) return;
        setError(errorMessage(caught));
      } finally {
        decoded?.release();
        run.finish();
        if (!run.cancelled) setBusy(false);
      }
    },
    [],
  );

  const handleSample = useCallback(async () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "preparing a sample image");
    setSampleBusy(true);
    try {
      const file = await createSampleImage();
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

  // Draw the sampled source into the visible canvas whenever a new image loads.
  useEffect(() => {
    const view = viewRef.current;
    const source = sourceRef.current;
    if (!view || !source || !info) return;
    view.width = source.width;
    view.height = source.height;
    const ctx = view.getContext("2d");
    if (ctx) ctx.drawImage(source, 0, 0);
  }, [info]);

  const pickAt = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const source = sourceRef.current;
    if (!source) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.min(source.width - 1, Math.max(0, Math.floor(((event.clientX - rect.left) / rect.width) * source.width)));
    const y = Math.min(source.height - 1, Math.max(0, Math.floor(((event.clientY - rect.top) / rect.height) * source.height)));
    const ctx = source.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    const data = ctx.getImageData(x, y, 1, 1).data;
    if (data[3] === 0) return;
    const rgb: Rgb = { r: data[0]!, g: data[1]!, b: data[2]! };
    onPick(rgb);
    setPickedHex(rgbToHex(rgb));
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    draggingRef.current = true;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic events and some inputs have no active pointer to capture.
    }
    pickAt(event);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (draggingRef.current) pickAt(event);
  };

  const endDrag = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    draggingRef.current = false;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore capture release failures.
    }
  };

  const chooseAnother = () => {
    sourceRef.current = null;
    setInfo(null);
    setPalette([]);
    setPickedHex(null);
    setError(null);
  };

  return (
    <section className="panel p-4 sm:p-5" aria-label="Pick colours from an image">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <ImageDown size={16} className="mt-0.5 shrink-0 text-flame" aria-hidden="true" />
          <div>
            <p className="field-label">Eyedropper &amp; palette from an image</p>
            <p className="hint mt-0.5">
              Click any pixel to set the current colour. The six dominant colours are pulled with median cut.
            </p>
          </div>
        </div>
        {info && (
          <button
            type="button"
            className="btn btn-ghost shrink-0 px-2.5 py-1.5"
            onClick={chooseAnother}
            aria-label="Choose a different image for colour sampling"
            title="Choose a different image"
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      {!info ? (
        <div className="mt-3">
          <ToolDrop
            accept={ACCEPT_IMAGE_FILES}
            onFiles={(files) => {
              const file = files[0];
              if (file) void loadFile(file);
            }}
            title="Drop an image to sample"
            hint="JPEG · PNG · WebP · GIF · BMP · AVIF · SVG · up to 40 MP · stays on this device"
            icon={<ImageDown size={18} strokeWidth={2.2} aria-hidden="true" />}
            compact
            disabled={busy}
            onSample={() => void handleSample()}
            sampleLabel="Try it with a sample image"
            sampleBusy={sampleBusy}
          />
          {busy && <p className="mt-2 text-center font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">Reading image…</p>}
          {error && (
            <Notice tone="error" className="mt-3">
              {error}
            </Notice>
          )}
        </div>
      ) : (
        <div className="mt-3">
          <div className="overflow-hidden rounded-[3px] border border-rule bg-[#050807]">
            <canvas
              ref={viewRef}
              data-testid="sampler-canvas"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className="mx-auto block h-auto max-h-[22rem] w-auto max-w-full cursor-crosshair touch-none select-none"
              aria-label={`${info.name} — click or drag to pick a pixel colour`}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <MousePointerClick size={12} className="shrink-0" aria-hidden="true" />
              <span className="truncate">
                {info.name} · {info.width} × {info.height} px
              </span>
            </span>
            {pickedHex && (
              <span className="inline-flex items-center gap-1.5 text-paper-dim">
                Picked
                <span
                  className="inline-block h-3 w-3 rounded-[2px] border border-rule"
                  style={{ backgroundColor: pickedHex }}
                  aria-hidden="true"
                />
                <span className="font-mono normal-case tracking-normal">{pickedHex}</span>
              </span>
            )}
          </div>

          <div className="mt-3">
            <p className="field-label">Dominant palette</p>
            {palette.length === 0 ? (
              <p className="mt-1.5 text-[12px] text-paper-dim">No opaque pixels were found in this image.</p>
            ) : (
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {palette.map((entry) => (
                  <button
                    key={entry.hex}
                    type="button"
                    className="flex items-center gap-2 rounded-[3px] border border-rule bg-ink-2/50 px-2 py-1.5 text-left transition hover:border-flame"
                    onClick={() => {
                      onPick({ r: entry.r, g: entry.g, b: entry.b });
                      setPickedHex(entry.hex);
                    }}
                    title={`Use ${entry.hex} (${Math.round(entry.share * 100)}% of pixels)`}
                    aria-label={`Use palette colour ${entry.hex}, ${Math.round(entry.share * 100)} percent of pixels`}
                    data-palette-color={entry.hex}
                  >
                    <span
                      className="inline-block h-7 w-7 shrink-0 rounded-[2px] border border-rule"
                      style={{ backgroundColor: entry.hex }}
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="block font-mono text-[11.5px] uppercase text-paper">{entry.hex}</span>
                      <span className="block font-mono text-[10px] tabular-nums text-mute">
                        {Math.round(entry.share * 100)}% of pixels
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {error && (
            <Notice tone="error" className="mt-3">
              {error}
            </Notice>
          )}
          <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
            Palette decoded on this device · transparent pixels skipped
          </p>
        </div>
      )}
    </section>
  );
}
