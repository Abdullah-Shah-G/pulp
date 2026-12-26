import { useCallback, useEffect, useRef, useState } from "react";
import { Download, FileArchive, LoaderCircle, Trash2, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { compressImage, type PressedImage } from "../../lib/engine";
import { downloadBlob, safeStem } from "../../lib/files";
import { formatBytes, savingsPercent } from "../../lib/format";
import { ACCEPT_IMAGE_FILES, EXPORT_FORMATS, exportFormat, type ExportMime } from "../../lib/imageOps";
import { createSamplePhoto } from "../../lib/sample";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { buildZip } from "../../lib/zip";
import { getTool } from "../registry";

const meta = getTool("image-converter")!;
const MAX_FILE_BYTES = 60 * 1024 * 1024;
const EDGES: Array<{ value: number | null; label: string }> = [
  { value: null, label: "Original" },
  { value: 2560, label: "2560" },
  { value: 1920, label: "1920" },
  { value: 1280, label: "1280" },
  { value: 800, label: "800" },
];

interface QueueFile {
  id: string;
  file: File;
}

interface ConvertResult {
  id: string;
  sourceName: string;
  fileName: string;
  url: string;
  blob: Blob;
  mime: string;
  sourceBytes: number;
  pressed: PressedImage;
}

function makeId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `file-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "This file could not be converted.";
}

export default function ConvertTool() {
  const [queue, setQueue] = useState<QueueFile[]>([]);
  const [results, setResults] = useState<ConvertResult[]>([]);
  const [errors, setErrors] = useState<Array<{ name: string; message: string }>>([]);
  const [mime, setMime] = useState<ExportMime>("image/jpeg");
  const [maxEdge, setMaxEdge] = useState<number | null>(null);
  const [quality, setQuality] = useState(0.85);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [zipping, setZipping] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [rejected, setRejected] = useState<string[]>([]);

  const queueRef = useRef<QueueFile[]>([]);
  const resultsRef = useRef<ConvertResult[]>([]);

  const replaceResults = useCallback((next: ConvertResult[]) => {
    resultsRef.current = next;
    setResults(next);
  }, []);

  useEffect(
    () => () => {
      for (const result of resultsRef.current) URL.revokeObjectURL(result.url);
      resultsRef.current = [];
    },
    [],
  );

  const addFiles = useCallback((files: File[] | Iterable<File>) => {
    const accepted: QueueFile[] = [];
    const skipped: string[] = [];
    for (const file of files) {
      if (!file.type.startsWith("image/") && !/\.(svg|gif|bmp|avif|jpe?g|png|webp)$/i.test(file.name)) {
        skipped.push(`${file.name}: not an image`);
        continue;
      }
      if (file.size <= 0) {
        skipped.push(`${file.name}: empty file`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        skipped.push(`${file.name}: larger than 60 MB`);
        continue;
      }
      accepted.push({ id: makeId(), file });
    }
    if (accepted.length > 0) {
      queueRef.current = [...queueRef.current, ...accepted];
      setQueue(queueRef.current);
      setRejected(skipped);
    } else if (skipped.length > 0) {
      setRejected(skipped);
    }
  }, []);

  const removeQueued = (id: string) => {
    queueRef.current = queueRef.current.filter((entry) => entry.id !== id);
    setQueue(queueRef.current);
  };

  const clearAll = () => {
    queueRef.current = [];
    setQueue([]);
    for (const result of resultsRef.current) URL.revokeObjectURL(result.url);
    replaceResults([]);
    setErrors([]);
    setRejected([]);
    setProgress({ done: 0, total: 0 });
  };

  const removeResult = (id: string) => {
    const target = resultsRef.current.find((result) => result.id === id);
    if (target) URL.revokeObjectURL(target.url);
    replaceResults(resultsRef.current.filter((result) => result.id !== id));
  };

  const handleSample = async () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "preparing sample images");
    setSampleBusy(true);
    try {
      const sample = await createSamplePhoto();
      run.guard();
      const png = await new Promise<Blob | null>((resolve) => {
        const canvas = document.createElement("canvas");
        canvas.width = 640;
        canvas.height = 640;
        const context = canvas.getContext("2d");
        if (!context) return resolve(null);
        const gradient = context.createLinearGradient(0, 0, 640, 640);
        gradient.addColorStop(0, "#ff5a36");
        gradient.addColorStop(1, "#6ee7c8");
        context.fillStyle = gradient;
        context.fillRect(0, 0, 640, 640);
        context.fillStyle = "#0c100f";
        context.font = "800 56px 'Instrument Sans', Arial, sans-serif";
        context.fillText("ALL FOR ONE", 64, 340);
        context.font = "500 30px 'DM Mono', monospace";
        context.fillText("TRANSPARENT PNG", 64, 400);
        context.globalCompositeOperation = "destination-out";
        context.beginPath();
        context.arc(520, 120, 72, 0, Math.PI * 2);
        context.fill();
        canvas.toBlob(resolve, "image/png");
      });
      run.guard();
      const files: File[] = [sample];
      if (png) files.push(new File([png], "allforone-mark.png", { type: "image/png" }));
      addFiles(files);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setRejected([errorMessage(caught)]);
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  const convertAll = async () => {
    const pending = queueRef.current;
    if (pending.length === 0 || busy) return;
    const run = startToolRun(meta.slug, "converting images");
    setBusy(true);
    setErrors([]);
    setProgress({ done: 0, total: pending.length });
    const format = exportFormat(mime);
    const usedNames = new Set(resultsRef.current.map((result) => result.fileName));
    const failures: Array<{ name: string; message: string }> = [];
    let done = 0;

    try {
      for (const entry of pending) {
        run.guard();
        try {
          const pressed = await compressImage(
            entry.file,
            {
              format: mime === "image/jpeg" ? "jpeg" : mime === "image/png" ? "png" : "webp",
              maxEdge,
              mode: "quality",
              quality,
              targetKb: 300,
            },
            run.signal,
          );
          run.guard();
          const stem = safeStem(entry.file.name, "image");
          let fileName = `${stem}.${format.extension}`;
          let counter = 2;
          while (usedNames.has(fileName)) {
            fileName = `${stem} (${counter}).${format.extension}`;
            counter += 1;
          }
          usedNames.add(fileName);
          const result: ConvertResult = {
            id: entry.id,
            sourceName: entry.file.name,
            fileName,
            url: URL.createObjectURL(pressed.blob),
            blob: pressed.blob,
            mime: pressed.mime,
            sourceBytes: entry.file.size,
            pressed,
          };
          replaceResults([...resultsRef.current, result]);
          queueRef.current = queueRef.current.filter((item) => item.id !== entry.id);
          setQueue(queueRef.current);
        } catch (caught) {
          if (isRunCancelled(caught)) throw caught;
          failures.push({ name: entry.file.name, message: errorMessage(caught) });
          queueRef.current = queueRef.current.filter((item) => item.id !== entry.id);
          setQueue(queueRef.current);
        }
        done += 1;
        setProgress({ done, total: pending.length });
      }

      setErrors(failures);
    } catch (caught) {
      if (!isRunCancelled(caught)) {
        failures.push({ name: "Conversion", message: errorMessage(caught) });
        setErrors(failures);
      }
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  const downloadAll = async () => {
    const ready = resultsRef.current;
    if (ready.length === 0 || zipping) return;
    if (ready.length === 1) {
      downloadBlob(ready[0]!.blob, ready[0]!.fileName);
      return;
    }
    const run = startToolRun(meta.slug, "building a ZIP");
    setZipping(true);
    try {
      const zip = await buildZip(ready.map((result) => ({ name: result.fileName, blob: result.blob })));
      run.guard();
      downloadBlob(zip, `allforone-converted-${ready.length}-images.zip`);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setErrors([{ name: "ZIP", message: errorMessage(caught) }]);
    } finally {
      run.finish();
      if (!run.cancelled) setZipping(false);
    }
  };

  const format = exportFormat(mime);

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(300px,0.85fr)]">
        <div className="flex flex-col gap-4">
          <ToolDrop
            accept={ACCEPT_IMAGE_FILES}
            multiple
            onFiles={addFiles}
            title={queue.length > 0 ? "Add more images" : "Drop images to convert"}
            hint="JPEG · PNG · WebP · GIF · BMP · AVIF · up to 60 MB each"
            compact={queue.length > 0}
            onSample={() => void handleSample()}
            sampleLabel="Try two sample images"
            sampleBusy={sampleBusy}
          />

          {rejected.length > 0 && (
            <Notice tone="warn">
              <p className="font-medium">Skipped {rejected.length} {rejected.length === 1 ? "file" : "files"}</p>
              <ul className="mt-1 space-y-0.5 text-paper-dim">
                {rejected.map((line, index) => (
                  <li key={index} className="break-all font-mono text-[12px]">
                    {line}
                  </li>
                ))}
              </ul>
            </Notice>
          )}

          {queue.length > 0 && (
            <section className="panel" aria-label="Conversion queue">
              <div className="flex items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
                <p className="field-label">Queue · {queue.length}</p>
                <button type="button" className="btn btn-ghost px-2.5 py-1.5" onClick={clearAll} disabled={busy}>
                  <Trash2 size={13} aria-hidden="true" />
                  Clear
                </button>
              </div>
              <ul className="divide-y divide-rule-soft">
                {queue.map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] text-paper" title={entry.file.name}>
                        {entry.file.name}
                      </p>
                      <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                        {formatBytes(entry.file.size)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeQueued(entry.id)}
                      disabled={busy}
                      aria-label={`Remove ${entry.file.name} from the queue`}
                      className="rounded-[2px] p-1.5 text-mute transition hover:text-paper"
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {errors.length > 0 && (
            <Notice tone="warn">
              <p className="font-medium">
                {errors.length} {errors.length === 1 ? "file" : "files"} could not be converted
              </p>
              <ul className="mt-1 space-y-0.5 text-paper-dim">
                {errors.map((failure, index) => (
                  <li key={index} className="break-all text-[12.5px]">
                    <span className="font-mono">{failure.name}</span> — {failure.message}
                  </li>
                ))}
              </ul>
            </Notice>
          )}
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5">
            <p className="field-label">Convert to</p>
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

            <p className="field-label mt-5">Longest edge · px</p>
            <div className="seg mt-2 grid-cols-5" role="group" aria-label="Maximum longest edge">
              {EDGES.map((edge) => (
                <button
                  key={edge.label}
                  type="button"
                  className="seg-btn"
                  aria-pressed={maxEdge === edge.value}
                  onClick={() => setMaxEdge(edge.value)}
                >
                  {edge.label}
                </button>
              ))}
            </div>
            <p className="hint">Never upscales. “Original” keeps each image&apos;s own dimensions.</p>

            <div className="mt-4">
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor="convert-quality" className="text-[12px] text-paper-dim">
                  Quality
                </label>
                <span className="font-mono text-[12px] tabular-nums text-paper">
                  {format.lossless ? "Lossless" : `${Math.round(quality * 100)} / 100`}
                </span>
              </div>
              <input
                id="convert-quality"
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
                {mime === "image/jpeg"
                  ? "JPEG has no transparency; clear pixels are painted white."
                  : mime === "image/png"
                    ? "PNG is lossless and keeps transparency — files are usually larger."
                    : "WebP keeps transparency and is usually smaller than JPEG."}
              </p>
            </div>

            <button
              type="button"
              className="btn btn-primary mt-5 w-full"
              onClick={() => void convertAll()}
              disabled={queue.length === 0 || busy}
            >
              {busy ? (
                <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <Download size={16} strokeWidth={2.3} aria-hidden="true" />
              )}
              {busy
                ? `Converting ${progress.done + 1} of ${progress.total}…`
                : `Convert ${queue.length || ""} ${queue.length === 1 ? "image" : "images"} to ${format.label}`}
            </button>
            {busy && progress.total > 0 && (
              <div className="mt-3 h-1 overflow-hidden rounded-full bg-rule" aria-hidden="true">
                <div
                  className="h-full rounded-full bg-flame transition-[width]"
                  style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
                />
              </div>
            )}
            <p className="mt-2 text-center font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
              Runs in memory · nothing leaves this tab
            </p>
          </section>

          {results.length > 0 && (
            <section className="panel overflow-hidden" aria-label="Converted images">
              <div className="flex items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
                <p className="field-label">
                  Converted · {results.length}
                </p>
                <button
                  type="button"
                  className="btn btn-primary px-3 py-2 text-[12.5px]"
                  onClick={() => void downloadAll()}
                  disabled={zipping}
                >
                  {zipping ? (
                    <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <FileArchive size={14} aria-hidden="true" />
                  )}
                  {zipping ? "Zipping…" : results.length === 1 ? "Save image" : `Save .zip (${results.length})`}
                </button>
              </div>
              <ul className="max-h-[26rem] divide-y divide-rule-soft overflow-y-auto">
                {results.map((result) => {
                  const saved = savingsPercent(result.sourceBytes, result.blob.size);
                  const grew = result.blob.size > result.sourceBytes;
                  return (
                    <li key={result.id} className="flex items-center gap-3 px-4 py-3">
                      <img loading="lazy" decoding="async"
                        src={result.url}
                        alt=""
                        className="h-11 w-11 shrink-0 rounded-[3px] border border-rule bg-[#050807] object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] text-paper" title={result.fileName}>
                          {result.fileName}
                        </p>
                        <p className="mt-0.5 font-mono text-[10.5px] tabular-nums text-mute">
                          {formatBytes(result.sourceBytes)} → {formatBytes(result.blob.size)} ·{" "}
                          <span className={grew ? "text-amber" : saved > 0 ? "text-mint" : "text-mute"}>
                            {grew ? `+${Math.max(1, Math.abs(saved))}%` : `−${Math.max(0, saved)}%`}
                          </span>{" "}
                          · {result.pressed.width}×{result.pressed.height}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          className="btn btn-secondary px-2.5 py-2 text-[12px]"
                          onClick={() => downloadBlob(result.blob, result.fileName)}
                        >
                          <Download size={13} aria-hidden="true" />
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => removeResult(result.id)}
                          aria-label={`Remove ${result.fileName}`}
                          className="rounded-[2px] p-1.5 text-mute transition hover:text-paper"
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </ToolFrame>
  );
}
