import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Download,
  Film,
  ImagePlus,
  LoaderCircle,
  Play,
  Repeat,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { hexToRgb } from "../../lib/color";
import { decodeImage } from "../../lib/decode";
import { downloadBlob } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { encodeGif, type GifEncodeFrame } from "../../lib/gif";
import { computeCropSource } from "../../lib/idPhoto";
import { ACCEPT_IMAGE_FILES } from "../../lib/imageOps";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("gif-maker")!;

const MAX_FRAMES = 24;
const MAX_PIXELS = 40_000_000;
const MAX_FILE_BYTES = 30 * 1024 * 1024;
const SIZES = [320, 480, 720] as const;

interface FrameItem {
  id: string;
  file: File;
  url: string;
  name: string;
  width: number;
  height: number;
}

interface GifPreview {
  url: string;
  width: number;
  height: number;
  bytes: number;
  frames: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong while making this GIF.";
}

function canvasToPngFile(canvas: HTMLCanvasElement, name: string): Promise<File> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(new File([blob], name, { type: "image/png", lastModified: Date.now() }));
      else reject(new Error("Couldn't draw the sample frames."));
    }, "image/png");
  });
}

/** Four locally drawn frames with a moving orb, so the tool can be tried without uploading photos. */
async function createSampleFrames(): Promise<File[]> {
  const files: File[] = [];
  for (let index = 0; index < 4; index += 1) {
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 360;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is not available in this browser.");
    const t = index / 4;

    ctx.fillStyle = "#0c100f";
    ctx.fillRect(0, 0, 480, 360);

    const orbitX = 90 + t * 300;
    const orbitY = 180 + Math.sin(t * Math.PI * 2) * 54;
    const glow = ctx.createRadialGradient(orbitX, orbitY, 8, orbitX, orbitY, 190);
    glow.addColorStop(0, "rgba(255, 90, 54, 0.58)");
    glow.addColorStop(0.55, "rgba(255, 90, 54, 0.12)");
    glow.addColorStop(1, "rgba(255, 90, 54, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 480, 360);

    // Dotted trail of earlier positions.
    for (let step = 0; step < index; step += 1) {
      const st = step / 4;
      ctx.fillStyle = "rgba(244, 241, 230, 0.2)";
      ctx.beginPath();
      ctx.arc(90 + st * 300, 180 + Math.sin(st * Math.PI * 2) * 54, 10, 0, Math.PI * 2);
      ctx.fill();
    }

    // Orb with a mint highlight ring.
    ctx.fillStyle = "#ffb454";
    ctx.beginPath();
    ctx.arc(orbitX, orbitY, 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#6ee7c8";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(orbitX, orbitY, 53, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#0c100f";
    ctx.beginPath();
    ctx.arc(orbitX + 13, orbitY - 13, 7, 0, Math.PI * 2);
    ctx.fill();

    // Floor line and label.
    ctx.strokeStyle = "rgba(244, 241, 230, 0.18)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(34, 312);
    ctx.lineTo(446, 312);
    ctx.stroke();

    ctx.fillStyle = "#6ee7c8";
    ctx.font = "600 13px monospace";
    ctx.fillText("ALL FOR ONE · SAMPLE FRAME", 34, 44);
    ctx.fillStyle = "#f4f1e6";
    ctx.font = "700 54px sans-serif";
    ctx.fillText(String(index + 1), 34, 300);
    ctx.fillStyle = "rgba(244, 241, 230, 0.6)";
    ctx.font = "500 14px monospace";
    ctx.fillText(`FRAME ${index + 1} / 4`, 372, 44);

    const file = await canvasToPngFile(canvas, `allforone-sample-frame-${index + 1}.png`);
    canvas.width = 0;
    canvas.height = 0;
    files.push(file);
  }
  return files;
}

function outputDimensions(first: Pick<FrameItem, "width" | "height"> | undefined, longestSide: number): { width: number; height: number } | null {
  if (!first || first.width < 1 || first.height < 1) return null;
  const scale = longestSide / Math.max(first.width, first.height);
  return {
    width: Math.max(1, Math.round(first.width * scale)),
    height: Math.max(1, Math.round(first.height * scale)),
  };
}

export default function GifTool() {
  const [frames, setFrames] = useState<FrameItem[]>([]);
  const [size, setSize] = useState<number>(480);
  const [delayMs, setDelayMs] = useState(400);
  const [loopForever, setLoopForever] = useState(true);
  const [matte, setMatte] = useState("#ffffff");
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [preview, setPreview] = useState<GifPreview | null>(null);

  const framesRef = useRef<FrameItem[]>([]);
  const urlsRef = useRef<Set<string>>(new Set());
  const previewUrlRef = useRef<string | null>(null);
  const idRef = useRef(0);

  useEffect(
    () => () => {
      for (const url of urlsRef.current) URL.revokeObjectURL(url);
      urlsRef.current.clear();
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    },
    [],
  );

  const clearPreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreview(null);
  }, []);

  const commitFrames = useCallback((next: FrameItem[]) => {
    framesRef.current = next;
    setFrames(next);
  }, []);

  const ingest = useCallback(
    async (files: File[], options: { replace?: boolean; label?: string } = {}) => {
      if (files.length === 0) return;
      const run = startToolRun(meta.slug, options.label ?? "reading images for a GIF");
      setBusy(true);
      setError(null);
      setNotice(null);
      setSaved(null);
      setProgress(null);
      const added: FrameItem[] = [];
      try {
        const base = options.replace ? [] : framesRef.current;
        const room = MAX_FRAMES - base.length;
        if (room <= 0) {
          throw new Error(`This GIF already has ${MAX_FRAMES} frames, the cap here. Remove a few before adding more.`);
        }
        const chosen = files.slice(0, room);
        for (const file of chosen) {
          run.guard();
          if (file.size > MAX_FILE_BYTES) {
            throw new Error(`"${file.name}" is larger than 30 MB. Resize that image before adding it.`);
          }
          let decoded: Awaited<ReturnType<typeof decodeImage>> | undefined;
          try {
            decoded = await decodeImage(file);
            run.guard();
            if (decoded.width * decoded.height > MAX_PIXELS) {
              throw new Error(`"${file.name}" is larger than 40 megapixels. Resize it before adding it.`);
            }
            const item: FrameItem = {
              id: `frame-${(idRef.current += 1)}`,
              file,
              url: URL.createObjectURL(file),
              name: file.name || `frame-${added.length + 1}`,
              width: decoded.width,
              height: decoded.height,
            };
            urlsRef.current.add(item.url);
            added.push(item);
          } catch (caught) {
            if (isRunCancelled(caught) || run.cancelled) throw caught;
            if (caught instanceof Error && /megapixels|decoded as an image|could not be decoded/i.test(caught.message)) throw caught;
            throw new Error(`"${file.name}" couldn't be read as an image. Try PNG, JPEG or WebP.`, { cause: caught });
          } finally {
            decoded?.release();
          }
        }
        run.guard();
        if (options.replace) {
          for (const old of framesRef.current) {
            URL.revokeObjectURL(old.url);
            urlsRef.current.delete(old.url);
          }
        }
        commitFrames([...base, ...added]);
        clearPreview();
        if (files.length > chosen.length) {
          setNotice(`Added ${chosen.length} of ${files.length} images — the cap is ${MAX_FRAMES} frames.`);
        }
      } catch (caught) {
        for (const item of added) {
          URL.revokeObjectURL(item.url);
          urlsRef.current.delete(item.url);
        }
        if (isRunCancelled(caught) || run.cancelled) return;
        setError(errorMessage(caught));
      } finally {
        run.finish();
        if (!run.cancelled) {
          setBusy(false);
          setProgress(null);
        }
      }
    },
    [clearPreview, commitFrames],
  );

  const handleSample = useCallback(async () => {
    if (sampleBusy || busy) return;
    const run = startToolRun(meta.slug, "drawing sample frames");
    setSampleBusy(true);
    setError(null);
    try {
      const files = await createSampleFrames();
      run.guard();
      run.finish();
      await ingest(files, { replace: true, label: "reading sample frames" });
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  }, [busy, ingest, sampleBusy]);

  const removeFrame = (id: string) => {
    const current = framesRef.current;
    const target = current.find((item) => item.id === id);
    if (target) {
      URL.revokeObjectURL(target.url);
      urlsRef.current.delete(target.url);
    }
    commitFrames(current.filter((item) => item.id !== id));
    clearPreview();
    setSaved(null);
  };

  const moveFrame = (id: string, direction: -1 | 1) => {
    const current = framesRef.current;
    const index = current.findIndex((item) => item.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= current.length) return;
    const next = [...current];
    const moved = next[index]!;
    next[index] = next[target]!;
    next[target] = moved;
    commitFrames(next);
    clearPreview();
    setSaved(null);
  };

  const clearAll = () => {
    for (const item of framesRef.current) {
      URL.revokeObjectURL(item.url);
      urlsRef.current.delete(item.url);
    }
    commitFrames([]);
    clearPreview();
    setError(null);
    setNotice(null);
    setSaved(null);
  };

  const first = frames[0];
  const dims = useMemo(() => outputDimensions(first, size), [first, size]);
  const durationSeconds = (frames.length * delayMs) / 1000;

  const exportGif = async () => {
    const current = framesRef.current;
    if (current.length === 0 || busy) return;
    const dimsNow = outputDimensions(current[0], size);
    if (!dimsNow) return;
    const run = startToolRun(meta.slug, "rendering GIF frames");
    setBusy(true);
    setError(null);
    setNotice(null);
    setSaved(null);
    setProgress(`Rendering frame 1 of ${current.length}…`);
    clearPreview();
    const canvas = document.createElement("canvas");
    canvas.width = dimsNow.width;
    canvas.height = dimsNow.height;
    try {
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Canvas is not available in this browser.");
      const matteRgb = hexToRgb(matte) ?? { r: 255, g: 255, b: 255 };
      const matteHex = `#${matteRgb.r.toString(16).padStart(2, "0")}${matteRgb.g.toString(16).padStart(2, "0")}${matteRgb.b.toString(16).padStart(2, "0")}`;
      const aspect = dimsNow.width / dimsNow.height;
      const gifFrames: GifEncodeFrame[] = [];

      for (let index = 0; index < current.length; index += 1) {
        run.guard();
        setProgress(`Rendering frame ${index + 1} of ${current.length}…`);
        const item = current[index]!;
        let decoded: Awaited<ReturnType<typeof decodeImage>> | undefined;
        try {
          decoded = await decodeImage(item.file);
          run.guard();
          const crop = computeCropSource(decoded.width, decoded.height, aspect, 1, 0.5, 0.5);
          ctx.fillStyle = matteHex;
          ctx.fillRect(0, 0, dimsNow.width, dimsNow.height);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(decoded.source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, dimsNow.width, dimsNow.height);
          run.guard();
          const imageData = ctx.getImageData(0, 0, dimsNow.width, dimsNow.height);
          gifFrames.push({ width: dimsNow.width, height: dimsNow.height, data: imageData.data });
        } finally {
          decoded?.release();
        }
        // Let the progress text paint between frames.
        await new Promise((resolve) => setTimeout(resolve, 0));
      }

      run.guard();
      setProgress("Building the 256-colour palette and encoding…");
      await new Promise((resolve) => setTimeout(resolve, 0));
      run.guard();
      const bytes = encodeGif(gifFrames, {
        delayMs,
        loopForever,
        backgroundColor: [matteRgb.r, matteRgb.g, matteRgb.b],
      });
      run.guard();
      const copy = new Uint8Array(bytes.length);
      copy.set(bytes);
      const blob = new Blob([copy], { type: "image/gif" });
      const name = `allforone-animation-${current.length}frames-${dimsNow.width}x${dimsNow.height}.gif`;
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      setPreview({ url, width: dimsNow.width, height: dimsNow.height, bytes: bytes.length, frames: current.length });
      downloadBlob(blob, name);
      setSaved(name);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      canvas.width = 0;
      canvas.height = 0;
      run.finish();
      if (!run.cancelled) {
        setBusy(false);
        setProgress(null);
      }
    }
  };

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(310px,0.88fr)]">
        <div className="flex flex-col gap-4">
          <section className="panel overflow-hidden" aria-label="GIF frames">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                  <Film size={15} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="field-label">Frames</p>
                  <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                    {frames.length === 0
                      ? `Add up to ${MAX_FRAMES} images`
                      : `${frames.length} of ${MAX_FRAMES} frames · first frame sets the aspect ratio`}
                  </p>
                </div>
              </div>
              {frames.length > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost shrink-0 px-2.5 py-1.5 text-[12px]"
                  onClick={clearAll}
                  disabled={busy}
                >
                  <Trash2 size={13} aria-hidden="true" />
                  Clear all
                </button>
              )}
            </div>

            <div className="flex flex-col gap-4 p-4">
              {frames.length === 0 ? (
                <ToolDrop
                  accept={ACCEPT_IMAGE_FILES}
                  multiple
                  onFiles={(files) => void ingest(files)}
                  title="Drop images to build an animated GIF"
                  hint={`PNG · JPEG · WebP · up to ${MAX_FRAMES} frames · each ≤ 30 MB / 40 MP · stays on this device`}
                  icon={busy || sampleBusy ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <ImagePlus size={18} aria-hidden="true" />}
                  disabled={busy || sampleBusy}
                  onSample={() => void handleSample()}
                  sampleLabel="Try it with four sample frames"
                  sampleBusy={sampleBusy}
                />
              ) : (
                <>
                  <ToolDrop
                    accept={ACCEPT_IMAGE_FILES}
                    multiple
                    onFiles={(files) => void ingest(files)}
                    title="Drop more images to add frames"
                    hint={`up to ${MAX_FRAMES} frames total · frames play in the order shown below`}
                    icon={busy ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <ImagePlus size={18} aria-hidden="true" />}
                    compact
                    disabled={busy || frames.length >= MAX_FRAMES}
                  />
                  <div className="grid gap-3 sm:grid-cols-2">
                    {frames.map((item, index) => (
                      <article
                        key={item.id}
                        className="flex flex-col overflow-hidden rounded-[3px] border border-rule bg-ink-2/40"
                        data-testid={`gif-frame-${index + 1}`}
                      >
                        <div className="relative flex aspect-video items-center justify-center overflow-hidden bg-[#050807]">
                          <img loading="lazy" decoding="async"
                            src={item.url}
                            alt={`Frame ${index + 1}: ${item.name}`}
                            className="max-h-full max-w-full object-contain"
                          />
                          <span className="absolute left-2 top-2 rounded-[2px] border border-rule bg-ink/85 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-paper">
                            {index + 1}
                          </span>
                          {index === 0 && (
                            <span className="absolute right-2 top-2 rounded-[2px] border border-mint/40 bg-ink/85 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.1em] text-mint">
                              First
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 border-t border-rule-soft px-2.5 py-2">
                          <div className="min-w-0">
                            <p className="truncate text-[12px] font-medium text-paper" title={item.name}>
                              {item.name}
                            </p>
                            <p className="mt-0.5 font-mono text-[10px] text-mute">
                              {item.width} × {item.height} px
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              className="btn btn-ghost px-1.5 py-1.5"
                              onClick={() => moveFrame(item.id, -1)}
                              disabled={index === 0 || busy}
                              aria-label={`Move frame ${index + 1} earlier`}
                              title="Move earlier"
                            >
                              <ArrowUp size={13} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost px-1.5 py-1.5"
                              onClick={() => moveFrame(item.id, 1)}
                              disabled={index === frames.length - 1 || busy}
                              aria-label={`Move frame ${index + 1} later`}
                              title="Move later"
                            >
                              <ArrowDown size={13} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost px-1.5 py-1.5 text-flame"
                              onClick={() => removeFrame(item.id)}
                              disabled={busy}
                              aria-label={`Remove frame ${index + 1}`}
                              title="Remove frame"
                            >
                              <X size={13} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      className="btn btn-secondary px-3 py-2 text-[12.5px]"
                      onClick={() => void handleSample()}
                      disabled={busy || sampleBusy}
                    >
                      {sampleBusy ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
                      Replace with sample frames
                    </button>
                    {notice && <p className="text-[12px] text-amber">{notice}</p>}
                  </div>
                </>
              )}
              {error && <Notice tone="error">{error}</Notice>}
            </div>
          </section>

          {preview && (
            <section className="panel overflow-hidden" aria-label="Exported animation preview" data-testid="gif-preview-panel">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-3">
                <div className="flex items-center gap-2">
                  <Play size={14} className="text-mint" aria-hidden="true" />
                  <p className="field-label">Exported animation</p>
                </div>
                <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {preview.width} × {preview.height} px · {preview.frames} frames · {formatBytes(preview.bytes)}
                </span>
              </div>
              <div className="flex items-center justify-center bg-[#050807] p-4">
                <img loading="lazy" decoding="async"
                  data-testid="gif-result-preview"
                  src={preview.url}
                  alt="Exported animated GIF preview"
                  className="mx-auto block max-h-80 w-auto max-w-full rounded-[3px] border border-rule"
                />
              </div>
              <p className="border-t border-rule-soft px-4 py-2.5 text-center font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                {loopForever ? "Loops forever" : "Plays once"} · {delayMs} ms per frame · preview reads the saved file back
              </p>
            </section>
          )}

          <Notice tone="info">
            <p className="font-medium">How the GIF is built</p>
            <p className="mt-1 text-paper-dim">
              Every frame is centre-cropped to the first image&apos;s aspect ratio, scaled to the chosen longest side, and
              encoded on this device as a GIF89a with one shared 256-colour palette. Transparency is flattened onto the matte
              colour. No upload, no GIF library, no WASM.
            </p>
          </Notice>
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="Animation settings">
            <div className="flex items-center gap-2">
              <Repeat size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Animation settings</p>
            </div>

            <div className="mt-3 rounded-[3px] border border-rule bg-ink-2/50 px-3 py-2.5" data-testid="gif-summary">
              {frames.length === 0 || !dims ? (
                <p className="text-[12.5px] text-paper-dim">Add images on the left and the output size, duration and loop settings appear here.</p>
              ) : (
                <>
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">Output</p>
                  <p className="mt-1 font-mono text-[12.5px] tabular-nums text-paper" data-testid="gif-output-dims">
                    {dims.width} × {dims.height} px · {frames.length} {frames.length === 1 ? "frame" : "frames"}
                  </p>
                  <p className="mt-2 text-[12.5px] leading-relaxed text-paper-dim" data-testid="gif-duration">
                    {frames.length} × {(delayMs / 1000).toFixed(2)} s ={" "}
                    <span className="font-semibold text-mint">{durationSeconds.toFixed(2)} s</span> per loop
                  </p>
                </>
              )}
            </div>

            <div className="mt-4">
              <div className="flex items-baseline justify-between gap-2">
                <label htmlFor="gif-delay" className="field-label">
                  Frame delay
                </label>
                <span className="font-mono text-[10.5px] tabular-nums text-mute" data-testid="gif-delay-value">
                  {delayMs} ms · {(delayMs / 1000).toFixed(2)} s
                </span>
              </div>
              <input
                id="gif-delay"
                type="range"
                min={20}
                max={2000}
                step={20}
                value={delayMs}
                onChange={(event) => setDelayMs(Number(event.currentTarget.value))}
                className="range mt-1.5"
              />
              <div className="mt-1 flex justify-between font-mono text-[9.5px] uppercase tracking-[0.1em] text-mute">
                <span>20 ms · fast</span>
                <span>2 s · slow</span>
              </div>
            </div>

            <label className="mt-3 flex cursor-pointer items-start gap-2 text-[12.5px] text-paper-dim">
              <input
                type="checkbox"
                className="checkbox mt-0.5"
                checked={loopForever}
                onChange={(event) => setLoopForever(event.target.checked)}
                data-testid="gif-loop"
              />
              <span>
                Loop forever
                <span className="mt-0.5 block font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                  {loopForever ? "Writes the NETSCAPE2.0 loop block (count 0)" : "No loop block — plays once"}
                </span>
              </span>
            </label>

            <p className="field-label mt-4">Longest side</p>
            <div className="seg mt-2 grid-cols-3" role="group" aria-label="Output size">
              {SIZES.map((option) => (
                <button
                  key={option}
                  type="button"
                  className="seg-btn"
                  aria-pressed={size === option}
                  onClick={() => setSize(option)}
                  data-testid={`gif-size-${option}`}
                >
                  {option} px
                </button>
              ))}
            </div>
            <p className="hint mt-1.5">Smaller is sharper-looking per byte; 720 px can produce multi-megabyte GIFs.</p>

            <p className="field-label mt-4">Matte colour for transparency</p>
            <div className="mt-2 flex items-center gap-3">
              <input
                type="color"
                value={matte}
                onChange={(event) => setMatte(event.target.value)}
                className="h-9 w-12 shrink-0 cursor-pointer rounded-[3px] border border-rule bg-ink p-1"
                aria-label="Matte colour for transparent pixels"
                data-testid="gif-matte"
              />
              <code className="font-mono text-[12px] uppercase text-paper-dim">{matte}</code>
              <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-mute">used where PNG alpha is transparent</span>
            </div>

            <button
              type="button"
              className="btn btn-primary mt-4 w-full justify-center px-3 py-2.5 text-[13px]"
              onClick={() => void exportGif()}
              disabled={frames.length === 0 || busy || !dims}
              data-testid="gif-export"
            >
              {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
              Make animated GIF
            </button>

            {progress && (
              <p className="mt-2 text-center font-mono text-[10.5px] uppercase tracking-[0.1em] text-amber" data-testid="gif-progress">
                {progress}
              </p>
            )}
            {saved && (
              <p className="mt-2 break-all text-center font-mono text-[10.5px] text-mint" data-testid="gif-saved">
                Saved {saved}
              </p>
            )}
            {error && frames.length > 0 && (
              <Notice tone="error" className="mt-3">
                {error}
              </Notice>
            )}
          </section>

          <Notice tone="warn">
            <p className="font-medium">Limits and honest notes</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
              <li>Up to 24 frames; each source image up to 30 MB and 40 megapixels. Frames are decoded one at a time so phone tabs aren&apos;t overloaded.</li>
              <li>One 256-colour palette is shared by every frame and there is no dithering, so smooth gradients can visibly band.</li>
              <li>Frames are cropped to the first frame&apos;s aspect ratio; cropped-off edges are not shown in the GIF. Delay is the same for every frame.</li>
              <li>GIF has a 10 ms delay unit, so delays snap to the nearest 10 ms. Very short delays may play slower in some browsers.</li>
            </ul>
          </Notice>

          <div className="flex items-center justify-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-mute">
            <Film size={12} aria-hidden="true" />
            Encoded frame by frame on this device
          </div>
        </aside>
      </div>
    </ToolFrame>
  );
}
