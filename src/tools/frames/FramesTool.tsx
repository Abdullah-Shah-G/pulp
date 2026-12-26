import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Archive, Clapperboard, Clock, Download, Images, Layers, LoaderCircle, Repeat, Sparkles, X } from "lucide-react";
import { zipSync } from "fflate";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadBlob, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { decodeAnimation, type AnimationFrame, type DecodedAnimation } from "../../lib/frames";
import { encodeGif, type GifEncodeFrame } from "../../lib/gif";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("frame-extract")!;

const MAX_FILE_BYTES = 40 * 1024 * 1024;
const MAX_CANVAS_PIXELS = 16_000_000;
const MAX_TOTAL_PIXELS = 150_000_000;
const MAX_EXTRACT_FRAMES = 60;
const MAX_THUMB_WIDTH = 144;
const ACCEPT = ".gif,.webp,.png,.apng,image/gif,image/webp,image/png,image/apng";
const STRIDES = [1, 2, 3, 4] as const;

interface LoadedAnimation {
  name: string;
  animation: DecodedAnimation;
  bytes: number;
}

interface ThumbItem {
  frame: number;
  delayMs: number;
  url: string;
}

interface ExtractResult {
  zipName: string;
  zipBytes: number;
  frameCount: number;
  thumbs: ThumbItem[];
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong while reading this animation.";
}

function kindLabel(kind: DecodedAnimation["kind"]): string {
  if (kind === "gif") return "GIF";
  if (kind === "webp") return "Animated WebP";
  return "APNG";
}

function loopSummary(loopCount: number | null): string {
  if (loopCount === null) return "Loop count not stored";
  if (loopCount === 0) return "Loops forever";
  if (loopCount === 1) return "Plays once";
  return `Plays ${loopCount} times`;
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Couldn't encode a PNG frame in this browser."));
    }, "image/png");
  });
}

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function canvasPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await canvasToPngBlob(canvas);
  const buffer = await blob.arrayBuffer();
  const out = new Uint8Array(buffer.byteLength);
  out.set(new Uint8Array(buffer));
  return out;
}

/** Draw a four-frame animated GIF locally with the same encoder the GIF maker uses. */
async function createSampleGif(): Promise<File> {
  const width = 240;
  const height = 180;
  const frames: GifEncodeFrame[] = [];
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas is not available in this browser.");
  for (let index = 0; index < 4; index += 1) {
    const t = index / 4;
    ctx.fillStyle = "#0c100f";
    ctx.fillRect(0, 0, width, height);
    const x = 44 + t * 152;
    const y = 90 + Math.sin(t * Math.PI * 2) * 30;
    ctx.fillStyle = "#ff5a36";
    ctx.beginPath();
    ctx.arc(x, y, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#6ee7c8";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, 33, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "rgba(244, 241, 230, 0.5)";
    ctx.fillRect(22, 148, 196, 2);
    ctx.fillStyle = "#f4f1e6";
    ctx.font = "600 13px monospace";
    ctx.fillText(`SAMPLE ${index + 1}/4`, 22, 30);
    frames.push({ width, height, data: ctx.getImageData(0, 0, width, height).data });
  }
  canvas.width = 0;
  canvas.height = 0;
  const bytes = encodeGif(frames, { delayMs: 250, loopForever: true });
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return new File([copy], "allforone-sample-animation.gif", { type: "image/gif", lastModified: Date.now() });
}

export default function FramesTool() {
  const [loaded, setLoaded] = useState<LoadedAnimation | null>(null);
  const [stride, setStride] = useState<number>(1);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [result, setResult] = useState<ExtractResult | null>(null);

  const loadedRef = useRef<LoadedAnimation | null>(null);
  const resultRef = useRef<ExtractResult | null>(null);

  useEffect(
    () => () => {
      const current = resultRef.current;
      if (current) for (const thumb of current.thumbs) URL.revokeObjectURL(thumb.url);
      resultRef.current = null;
    },
    [],
  );

  const clearResult = useCallback(() => {
    const current = resultRef.current;
    if (current) for (const thumb of current.thumbs) URL.revokeObjectURL(thumb.url);
    resultRef.current = null;
    setResult(null);
  }, []);

  const loadBlob = useCallback(
    async (file: Blob & { name?: string }) => {
      const run = startToolRun(meta.slug, "reading an animation");
      setBusy(true);
      setError(null);
      setSaved(null);
      setProgress(null);
      clearResult();
      try {
        if (file.size > MAX_FILE_BYTES) {
          throw new Error("This file is larger than 40 MB. Trim or resize the animation first, then try again.");
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        run.guard();
        let animation: DecodedAnimation;
        try {
          animation = decodeAnimation(bytes);
        } catch (caught) {
          const message = caught instanceof Error ? caught.message : "";
          if (/isn't an animated GIF/i.test(message)) {
            throw new Error("This file isn't an animated GIF, WebP or APNG. Drop an animated image — static photos have nothing to extract.", { cause: caught });
          }
          throw caught instanceof Error ? caught : new Error(String(caught), { cause: caught });
        }
        run.guard();
        const pixels = animation.width * animation.height;
        if (pixels > MAX_CANVAS_PIXELS) {
          throw new Error(`This animation's canvas is ${animation.width} × ${animation.height} px — larger than the 16 megapixel limit here. Resize it first.`);
        }
        if (pixels * animation.frames.length > MAX_TOTAL_PIXELS) {
          throw new Error(
            `Unpacking ${animation.frames.length} frames at ${animation.width} × ${animation.height} px would take too much memory on this device (cap: 150 megapixels across all frames). Trim the animation first.`,
          );
        }
        const next: LoadedAnimation = {
          name: file.name || "animation",
          animation,
          bytes: file.size,
        };
        loadedRef.current = next;
        setLoaded(next);
        setStride(1);
      } catch (caught) {
        if (isRunCancelled(caught) || run.cancelled) return;
        setError(errorMessage(caught));
      } finally {
        run.finish();
        if (!run.cancelled) setBusy(false);
      }
    },
    [clearResult],
  );

  const handleSample = useCallback(async () => {
    if (sampleBusy || busy) return;
    const run = startToolRun(meta.slug, "drawing a sample animation");
    setSampleBusy(true);
    setError(null);
    try {
      const file = await createSampleGif();
      run.guard();
      run.finish();
      await loadBlob(file);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  }, [busy, loadBlob, sampleBusy]);

  const chooseAnother = () => {
    if (extracting) return;
    loadedRef.current = null;
    setLoaded(null);
    setError(null);
    setSaved(null);
    setProgress(null);
    clearResult();
  };

  const totalFrames = loaded?.animation.frames.length ?? 0;
  const extractableFrames = Math.min(totalFrames, MAX_EXTRACT_FRAMES);
  const selectedIndices = useMemo(() => {
    const indices: number[] = [];
    for (let index = 0; index < extractableFrames; index += stride) indices.push(index);
    return indices;
  }, [extractableFrames, stride]);
  const totalDurationMs = useMemo(() => {
    if (!loaded) return 0;
    let total = 0;
    for (const frame of loaded.animation.frames) total += frame.delayMs;
    return total;
  }, [loaded]);

  const extract = async () => {
    const current = loadedRef.current;
    if (!current || extracting || busy) return;
    const animation = current.animation;
    const width = animation.width;
    const height = animation.height;
    const indices = new Set<number>();
    for (let index = 0; index < Math.min(animation.frames.length, MAX_EXTRACT_FRAMES); index += stride) indices.add(index);
    const lastSelected = Math.max(...indices);
    const run = startToolRun(meta.slug, "extracting animation frames");
    setExtracting(true);
    setError(null);
    setSaved(null);
    setProgress("Preparing frames…");
    clearResult();

    const files: Record<string, Uint8Array> = {};
    const thumbs: ThumbItem[] = [];
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const thumbCanvas = document.createElement("canvas");
    const thumbScale = Math.min(1, MAX_THUMB_WIDTH / width);
    thumbCanvas.width = Math.max(1, Math.round(width * thumbScale));
    thumbCanvas.height = Math.max(1, Math.round(height * thumbScale));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const thumbCtx = thumbCanvas.getContext("2d");
    try {
      if (!ctx || !thumbCtx) throw new Error("Canvas is not available in this browser.");
      const isWebp = animation.kind === "webp";
      const manifestFrames: Array<{ file: string; frame: number; delayMs: number }> = [];
      let selectedCount = 0;

      for (let index = 0; index <= lastSelected; index += 1) {
        run.guard();
        const frame: AnimationFrame = animation.frames[index]!;
        if (isWebp) {
          // Composite this WebP frame on the persistent canvas (needed even when skipping it).
          if (!frame.webp) throw new Error("An animated WebP frame is missing its image data.");
          const copy = new Uint8Array(frame.webp.length);
          copy.set(frame.webp);
          let bitmap: ImageBitmap | undefined;
          try {
            bitmap = await createImageBitmap(new Blob([copy], { type: "image/webp" }));
            run.guard();
            const backup = frame.dispose === "previous" ? ctx.getImageData(frame.x, frame.y, frame.width, frame.height) : null;
            if (frame.blend === "source") ctx.clearRect(frame.x, frame.y, frame.width, frame.height);
            ctx.drawImage(bitmap, frame.x, frame.y, frame.width, frame.height);
            if (indices.has(index)) {
              await captureFrame(index);
            }
            if (frame.dispose === "background") ctx.clearRect(frame.x, frame.y, frame.width, frame.height);
            else if (frame.dispose === "previous" && backup) ctx.putImageData(backup, frame.x, frame.y);
          } finally {
            bitmap?.close();
          }
        } else {
          // GIF and APNG frames arrive already composited as full-canvas RGBA.
          if (!frame.rgba) throw new Error("A decoded frame is missing its pixels.");
          ctx.putImageData(new ImageData(new Uint8ClampedArray(frame.rgba), width, height), 0, 0);
          if (indices.has(index)) await captureFrame(index);
        }
        await yieldToBrowser();
      }

      async function captureFrame(index: number): Promise<void> {
        const frame = animation.frames[index]!;
        const name = `frame-${String(index + 1).padStart(3, "0")}.png`;
        files[name] = await canvasPngBytes(canvas);
        thumbCtx!.imageSmoothingEnabled = true;
        thumbCtx!.imageSmoothingQuality = "high";
        thumbCtx!.clearRect(0, 0, thumbCanvas.width, thumbCanvas.height);
        thumbCtx!.drawImage(canvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
        const thumbBlob = await canvasToPngBlob(thumbCanvas);
        thumbs.push({ frame: index + 1, delayMs: frame.delayMs, url: URL.createObjectURL(thumbBlob) });
        manifestFrames.push({ file: name, frame: index + 1, delayMs: frame.delayMs });
        selectedCount += 1;
        setProgress(`Extracting frame ${selectedCount} of ${indices.size}…`);
      }

      run.guard();
      setProgress("Writing frames.json and zipping…");
      await yieldToBrowser();
      run.guard();
      const manifest = {
        source: current.name,
        kind: animation.kind,
        canvasWidth: width,
        canvasHeight: height,
        totalFrames,
        loopCount: animation.loopCount,
        extractedFrames: selectedCount,
        stride,
        note: "Frames are full-canvas PNGs composited from the animation. frame numbers are 1-based positions in the source.",
        frames: manifestFrames,
      };
      files["frames.json"] = new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`);
      const zipped = zipSync(files, { level: 0 });
      const zipCopy = new Uint8Array(zipped.length);
      zipCopy.set(zipped);
      const zipBlob = new Blob([zipCopy], { type: "application/zip" });
      const zipName = `allforone-frames-${safeStem(current.name, "animation")}-${selectedCount}frames.zip`;
      downloadBlob(zipBlob, zipName);
      run.guard();
      const nextResult: ExtractResult = {
        zipName,
        zipBytes: zipBlob.size,
        frameCount: selectedCount,
        thumbs,
      };
      resultRef.current = nextResult;
      setResult(nextResult);
      setSaved(zipName);
    } catch (caught) {
      for (const thumb of thumbs) URL.revokeObjectURL(thumb.url);
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      canvas.width = 0;
      canvas.height = 0;
      thumbCanvas.width = 0;
      thumbCanvas.height = 0;
      run.finish();
      if (!run.cancelled) {
        setExtracting(false);
        setProgress(null);
      }
    }
  };

  const working = busy || sampleBusy || extracting;

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(310px,0.88fr)]">
        <div className="flex flex-col gap-4">
          <section className="panel overflow-hidden" aria-label="Animation file">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                  <Layers size={15} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="field-label">Animation</p>
                  <p className="mt-0.5 truncate font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                    {loaded
                      ? `${loaded.name} · ${kindLabel(loaded.animation.kind)} · ${loaded.animation.frames.length} frames`
                      : "GIF · animated WebP · APNG"}
                  </p>
                </div>
              </div>
              {loaded && (
                <button
                  type="button"
                  className="btn btn-ghost shrink-0 px-2.5 py-1.5"
                  onClick={chooseAnother}
                  disabled={extracting}
                  aria-label="Choose a different animation"
                  title="Choose a different animation"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
            </div>

            {!loaded ? (
              <div className="p-4">
                <ToolDrop
                  accept={ACCEPT}
                  onFiles={(files) => {
                    const picked = files[0];
                    if (picked) void loadBlob(picked);
                  }}
                  title="Drop an animated GIF, WebP or APNG to pull out its frames"
                  hint="Each frame becomes a PNG · ZIP with frames.json · up to 40 MB · stays on this device"
                  icon={working ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <Images size={18} aria-hidden="true" />}
                  disabled={working}
                  onSample={() => void handleSample()}
                  sampleLabel="Try it with a 4-frame sample GIF"
                  sampleBusy={sampleBusy}
                />
                <p className="mt-3 text-center font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  The sample GIF is drawn and encoded locally on this device
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-4 p-4">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    ["Format", kindLabel(loaded.animation.kind)],
                    ["Canvas", `${loaded.animation.width} × ${loaded.animation.height} px`],
                    ["Frames", `${loaded.animation.frames.length} · ${(totalDurationMs / 1000).toFixed(2)} s`],
                    ["Loop", loopSummary(loaded.animation.loopCount)],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-[3px] border border-rule bg-ink-2/45 px-3 py-2.5">
                      <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">{label}</p>
                      <p className="mt-1 text-[12.5px] font-medium leading-snug text-paper">{value}</p>
                    </div>
                  ))}
                </div>

                {result ? (
                  <div className="rounded-[3px] border border-mint/35 bg-mint/5 p-3" data-testid="frames-result">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[12.5px] font-semibold text-mint">
                        {result.frameCount} PNG {result.frameCount === 1 ? "frame" : "frames"} extracted · {formatBytes(result.zipBytes)} ZIP
                      </p>
                      <p className="break-all font-mono text-[10.5px] text-paper-dim">{result.zipName}</p>
                    </div>
                    <div className="mt-3 grid max-h-80 grid-cols-3 gap-2 overflow-auto pr-1 sm:grid-cols-4" data-testid="frames-thumbs">
                      {result.thumbs.map((thumb) => (
                        <figure key={thumb.frame} className="overflow-hidden rounded-[3px] border border-rule bg-[#050807]">
                          <img loading="lazy" decoding="async" src={thumb.url} alt={`Extracted frame ${thumb.frame}`} className="block aspect-square w-full object-contain" />
                          <figcaption className="flex items-center justify-between gap-1 border-t border-rule-soft px-1.5 py-1 font-mono text-[9.5px] uppercase tracking-[0.06em] text-mute">
                            <span>#{thumb.frame}</span>
                            <span>{thumb.delayMs} ms</span>
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-2 rounded-[3px] border border-dashed border-rule bg-ink-2/30 px-4 py-8 text-center" data-testid="frames-empty">
                    <Clapperboard size={22} className="text-mute" aria-hidden="true" />
                    <p className="text-[12.5px] text-paper-dim">
                      {extracting ? progress ?? "Extracting frames…" : "The animation is ready. Pick how many frames to keep, then extract them into a ZIP."}
                    </p>
                  </div>
                )}

                {error && <Notice tone="error">{error}</Notice>}
              </div>
            )}
            {!loaded && error && (
              <div className="px-4 pb-4">
                <Notice tone="error">{error}</Notice>
              </div>
            )}
          </section>

          <Notice tone="info">
            <p className="font-medium">How frames are extracted</p>
            <p className="mt-1 text-paper-dim">
              GIF frames are decoded by the local GIF89a decoder. APNG chunks are inflated and composited here (dispose and blend
              operations included). For animated WebP, each frame is repackaged from the file&apos;s own ANMF blocks and decoded by
              the browser, then blended on a canvas. Every chosen frame is written as a full-canvas PNG plus a{" "}
              <code className="font-mono text-[11.5px] text-paper">frames.json</code> manifest of frame numbers and delays. Nothing
              is uploaded and no WASM or extra library is loaded.
            </p>
          </Notice>
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="Extraction settings">
            <div className="flex items-center gap-2">
              <Archive size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Extraction</p>
            </div>

            <div className="mt-3 rounded-[3px] border border-rule bg-ink-2/50 px-3 py-2.5" data-testid="frames-summary">
              {!loaded ? (
                <p className="text-[12.5px] text-paper-dim">Load an animation and its format, canvas size, frame count and loop setting appear here.</p>
              ) : (
                <>
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">Animation</p>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-paper-dim">
                    <span className="font-semibold text-paper">{loaded.animation.frames.length}</span> frames on a{" "}
                    <span className="font-semibold text-paper">
                      {loaded.animation.width} × {loaded.animation.height}
                    </span>{" "}
                    px canvas, {loopSummary(loaded.animation.loopCount).toLowerCase()}.
                  </p>
                  {loaded.animation.frames.length > MAX_EXTRACT_FRAMES && (
                    <p className="mt-2 text-[12px] leading-relaxed text-amber" data-testid="frames-cap-note">
                      This file has more than {MAX_EXTRACT_FRAMES} frames — only frames 1–{MAX_EXTRACT_FRAMES} can be extracted here.
                    </p>
                  )}
                </>
              )}
            </div>

            <p className="field-label mt-4">Which frames</p>
            <div className="seg mt-2 grid-cols-4" role="group" aria-label="Frame selection">
              {STRIDES.map((option) => (
                <button
                  key={option}
                  type="button"
                  className="seg-btn"
                  aria-pressed={stride === option}
                  onClick={() => setStride(option)}
                  disabled={!loaded || extracting}
                  data-testid={`frames-stride-${option}`}
                >
                  {option === 1 ? "All" : `Every ${option === 2 ? "2nd" : option === 3 ? "3rd" : "4th"}`}
                </button>
              ))}
            </div>
            <p className="hint mt-1.5">
              {loaded
                ? `${selectedIndices.length} of ${extractableFrames} available ${extractableFrames === 1 ? "frame" : "frames"} will be saved as PNG.`
                : "Choose every frame or keep every 2nd, 3rd or 4th to make a smaller ZIP."}
            </p>

            <div className="mt-4 flex items-center justify-between gap-2 rounded-[3px] border border-rule bg-ink-2/40 px-3 py-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                <Clock size={12} aria-hidden="true" /> Total duration
              </span>
              <span className="font-mono text-[12px] tabular-nums text-paper">{loaded ? `${(totalDurationMs / 1000).toFixed(2)} s` : "—"}</span>
            </div>

            <button
              type="button"
              className="btn btn-primary mt-4 w-full justify-center px-3 py-2.5 text-[13px]"
              onClick={() => void extract()}
              disabled={!loaded || working || selectedIndices.length === 0}
              data-testid="frames-extract"
            >
              {extracting ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
              {loaded ? `Extract ${selectedIndices.length} PNG ${selectedIndices.length === 1 ? "frame" : "frames"} as ZIP` : "Extract PNG frames as ZIP"}
            </button>

            {progress && (
              <p className="mt-2 text-center font-mono text-[10.5px] uppercase tracking-[0.1em] text-amber" data-testid="frames-progress">
                {progress}
              </p>
            )}
            {saved && (
              <p className="mt-2 break-all text-center font-mono text-[10.5px] text-mint" data-testid="frames-saved">
                Saved {saved}
              </p>
            )}
            {extracting && (
              <p className="mt-2 inline-flex w-full items-center justify-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                <Repeat size={11} className="animate-pulse" aria-hidden="true" /> Going home stops the extraction
              </p>
            )}
          </section>

          <Notice tone="warn">
            <p className="font-medium">Limits and honest notes</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
              <li>Up to 40 MB per file, a 16 megapixel canvas, and a 150 megapixel budget across all frames. The first 60 frames are extracted.</li>
              <li>APNG support covers 8-bit, non-interlaced files with grey, RGB, palette or RGBA colour; interlaced or 16-bit APNGs are refused with a message instead of guessed at.</li>
              <li>Animated WebP frames are decoded by your browser&apos;s own WebP decoder after repackaging; frames blend and dispose on a canvas exactly as the file describes.</li>
              <li>PNG frames are lossless copies of the composited canvas, so the ZIP is larger than the source GIF. Delays in <code className="font-mono text-[11px]">frames.json</code> are informational; timing is not written into the PNGs.</li>
            </ul>
          </Notice>

          <div className="flex items-center justify-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-mute">
            <Sparkles size={12} aria-hidden="true" />
            Decoded, composited and zipped on this device
          </div>
        </aside>
      </div>
    </ToolFrame>
  );
}
