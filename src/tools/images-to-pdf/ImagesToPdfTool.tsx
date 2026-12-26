import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Download, ImagePlus, LoaderCircle, Trash2, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadBlob, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import {
  imagesToPdf,
  type ImagePdfOrientation,
  type ImagePdfPageSize,
} from "../../lib/imagesToPdf";
import { ACCEPT_IMAGE_FILES } from "../../lib/imageOps";
import { PDF_MIME, pdfErrorMessage } from "../../lib/pdf";
import { createSamplePhoto } from "../../lib/sample";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("images-to-pdf")!;
const MAX_FILES = 60;
const MAX_FILE_BYTES = 60 * 1024 * 1024;

interface QueueItem {
  id: string;
  file: File;
  previewUrl: string;
}

interface PdfResult {
  url: string;
  blob: Blob;
  name: string;
  pages: number;
  reencoded: number;
}

const PAGE_SIZES: Array<{ value: ImagePdfPageSize; label: string }> = [
  { value: "a4", label: "A4" },
  { value: "letter", label: "Letter" },
  { value: "fit", label: "Fit image" },
];

const ORIENTATIONS: Array<{ value: ImagePdfOrientation; label: string }> = [
  { value: "auto", label: "Auto" },
  { value: "portrait", label: "Portrait" },
  { value: "landscape", label: "Landscape" },
];

const MARGINS: Array<{ value: number; label: string }> = [
  { value: 0, label: "None" },
  { value: 18, label: "Small" },
  { value: 36, label: "Medium" },
  { value: 54, label: "Large" },
];

function makeId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `img-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function canvasBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, mime, quality));
}

async function createSampleImages(): Promise<File[]> {
  const files: File[] = [];
  // 1. The dusk landscape, as a JPEG.
  files.push(await createSamplePhoto());

  // 2. A portrait PNG with a transparent cut-out.
  const portrait = document.createElement("canvas");
  portrait.width = 900;
  portrait.height = 1200;
  const p = portrait.getContext("2d");
  if (p) {
    const gradient = p.createLinearGradient(0, 0, 900, 1200);
    gradient.addColorStop(0, "#123047");
    gradient.addColorStop(0.6, "#ff5a36");
    gradient.addColorStop(1, "#ffcf8a");
    p.fillStyle = gradient;
    p.fillRect(0, 0, 900, 1200);
    p.globalCompositeOperation = "destination-out";
    p.beginPath();
    p.arc(640, 300, 150, 0, Math.PI * 2);
    p.fill();
    p.globalCompositeOperation = "source-over";
    p.fillStyle = "#0c100f";
    p.font = "800 112px 'Instrument Sans', Arial, sans-serif";
    p.fillText("PORTRAIT", 70, 1080);
    p.font = "500 34px 'DM Mono', monospace";
    p.fillText("900 × 1200 PNG · cut-out corner", 74, 1136);
    const blob = await canvasBlob(portrait, "image/png");
    if (blob) files.push(new File([blob], "portrait-cutout.png", { type: "image/png" }));
  }

  // 3. A small WebP card (re-encoded to JPEG for the PDF).
  const card = document.createElement("canvas");
  card.width = 1200;
  card.height = 800;
  const c = card.getContext("2d");
  if (c) {
    c.fillStyle = "#f4f1e6";
    c.fillRect(0, 0, 1200, 800);
    c.fillStyle = "#0c100f";
    c.fillRect(60, 60, 1080, 680);
    c.strokeStyle = "#ff5a36";
    c.lineWidth = 28;
    c.strokeRect(130, 130, 320, 320);
    c.fillStyle = "#f4f1e6";
    c.fillRect(220, 220, 140, 140);
    c.fillStyle = "#6ee7c8";
    c.beginPath();
    c.arc(290, 290, 26, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#f4f1e6";
    c.font = "800 72px 'Instrument Sans', Arial, sans-serif";
    c.fillText("ALL FOR ONE", 500, 300);
    c.fillText("TOOL", 500, 375);
    c.fillStyle = "#ff9a72";
    c.font = "500 34px 'DM Mono', monospace";
    c.fillText("WEBP → JPEG → PDF", 500, 442);
    const blob = (await canvasBlob(card, "image/webp", 0.9)) ?? (await canvasBlob(card, "image/png"));
    if (blob) {
      const isWebp = blob.type === "image/webp";
      files.push(
        new File([blob], isWebp ? "allforone-card.webp" : "allforone-card.png", {
          type: isWebp ? "image/webp" : "image/png",
        }),
      );
    }
  }
  return files;
}

export default function ImagesToPdfTool() {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [pageSize, setPageSize] = useState<ImagePdfPageSize>("a4");
  const [orientation, setOrientation] = useState<ImagePdfOrientation>("auto");
  const [margin, setMargin] = useState(18);
  const [quality, setQuality] = useState(0.9);
  const [outputName, setOutputName] = useState("images.pdf");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [sampleBusy, setSampleBusy] = useState(false);
  const [rejected, setRejected] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PdfResult | null>(null);

  const itemsRef = useRef<QueueItem[]>([]);
  const resultRef = useRef<PdfResult | null>(null);

  const replaceItems = useCallback((next: QueueItem[]) => {
    itemsRef.current = next;
    setItems(next);
  }, []);

  const clearResult = useCallback(() => {
    if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    resultRef.current = null;
    setResult(null);
  }, []);

  useEffect(
    () => () => {
      for (const item of itemsRef.current) URL.revokeObjectURL(item.previewUrl);
      if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    },
    [],
  );

  const addFiles = useCallback(
    (files: File[]) => {
      setError(null);
      clearResult();
      const accepted: QueueItem[] = [];
      const skipped: string[] = [];
      const room = MAX_FILES - itemsRef.current.length;
      for (const [index, file] of files.entries()) {
        if (index >= room) {
          skipped.push(`${file.name}: the list holds ${MAX_FILES} images`);
          continue;
        }
        const isImage = file.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(file.name);
        if (!isImage || file.type === "image/svg+xml") {
          skipped.push(`${file.name}: not a photo (use SVG to PNG for vector files)`);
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
        accepted.push({ id: makeId(), file, previewUrl: URL.createObjectURL(file) });
      }
      if (accepted.length > 0) replaceItems([...itemsRef.current, ...accepted]);
      setRejected(skipped);
    },
    [clearResult, replaceItems],
  );

  const loadSample = async () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "preparing sample images");
    setSampleBusy(true);
    try {
      const files = await createSampleImages();
      run.guard();
      addFiles(files);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(caught instanceof Error ? caught.message : "Couldn't render the sample images.");
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= itemsRef.current.length) return;
    const next = [...itemsRef.current];
    [next[index], next[target]] = [next[target]!, next[index]!];
    replaceItems(next);
    clearResult();
  };

  const remove = (id: string) => {
    const target = itemsRef.current.find((item) => item.id === id);
    if (target) URL.revokeObjectURL(target.previewUrl);
    replaceItems(itemsRef.current.filter((item) => item.id !== id));
    clearResult();
  };

  const clearAll = () => {
    for (const item of itemsRef.current) URL.revokeObjectURL(item.previewUrl);
    replaceItems([]);
    setRejected([]);
    setError(null);
    clearResult();
    setProgress({ done: 0, total: 0 });
  };

  const build = async () => {
    const list = itemsRef.current;
    if (list.length === 0 || busy) return;
    const run = startToolRun(meta.slug, "building the PDF from images");
    setBusy(true);
    setError(null);
    setProgress({ done: 0, total: list.length });
    try {
      const outcome = await imagesToPdf(
        list.map((item) => ({ name: item.file.name, blob: item.file })),
        { pageSize, orientation, margin, quality },
        (done, total) => {
          if (!run.cancelled) setProgress({ done, total });
        },
        run.signal,
      );
      run.guard();
      const blob = new Blob([new Uint8Array(outcome.bytes)], { type: PDF_MIME });
      const name = `${safeStem(outputName, "images")}.pdf`;
      clearResult();
      const next: PdfResult = {
        url: URL.createObjectURL(blob),
        blob,
        name,
        pages: outcome.pageCount,
        reencoded: outcome.reencoded,
      };
      resultRef.current = next;
      setResult(next);
      downloadBlob(blob, name);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(pdfErrorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  const totalBytes = items.reduce((sum, item) => sum + item.file.size, 0);

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(300px,0.85fr)]">
        <div className="flex flex-col gap-4">
          <ToolDrop
            accept={`${ACCEPT_IMAGE_FILES.replace(",image/svg+xml", "")},.jpg,.jpeg,.png,.webp`}
            multiple
            onFiles={addFiles}
            title={items.length > 0 ? "Add more images" : "Drop images to turn into a PDF"}
            hint="JPEG · PNG · WebP · GIF · BMP · AVIF · up to 60 MB each"
            icon={<ImagePlus size={18} strokeWidth={2.2} aria-hidden="true" />}
            compact={items.length > 0}
            onSample={() => void loadSample()}
            sampleLabel="Try three sample images"
            sampleBusy={sampleBusy}
          />

          {rejected.length > 0 && (
            <Notice tone="warn">
              <p className="font-medium">Skipped {rejected.length} {rejected.length === 1 ? "file" : "files"}</p>
              <ul className="mt-1 space-y-0.5 text-paper-dim">
                {rejected.map((line, index) => (
                  <li key={index} className="break-all text-[12.5px]">
                    {line}
                  </li>
                ))}
              </ul>
            </Notice>
          )}

          {items.length > 0 && (
            <section className="panel" aria-label="Images for the PDF">
              <div className="flex items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
                <p className="field-label">
                  Pages · {items.length} {items.length === 1 ? "image" : "images"}
                </p>
                <button type="button" className="btn btn-ghost px-2.5 py-1.5" onClick={clearAll} disabled={busy}>
                  <Trash2 size={13} aria-hidden="true" />
                  Clear
                </button>
              </div>
              <ol className="divide-y divide-rule-soft">
                {items.map((item, index) => (
                  <li key={item.id} className="flex items-center gap-3 px-4 py-2.5" data-pdf-image={index}>
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink font-mono text-[11px] text-flame">
                      {index + 1}
                    </span>
                    <img loading="lazy" decoding="async"
                      src={item.previewUrl}
                      alt=""
                      className="h-11 w-11 shrink-0 rounded-[3px] border border-rule bg-[#050807] object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] text-paper" title={item.file.name}>
                        {item.file.name}
                      </p>
                      <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                        {formatBytes(item.file.size)} · {item.file.type.replace("image/", "").toUpperCase() || "IMAGE"}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        className="rounded-[2px] p-1.5 text-mute transition hover:text-paper disabled:opacity-30"
                        onClick={() => move(index, -1)}
                        disabled={index === 0 || busy}
                        aria-label={`Move ${item.file.name} earlier`}
                        title="Move earlier"
                      >
                        <ArrowUp size={14} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="rounded-[2px] p-1.5 text-mute transition hover:text-paper disabled:opacity-30"
                        onClick={() => move(index, 1)}
                        disabled={index === items.length - 1 || busy}
                        aria-label={`Move ${item.file.name} later`}
                        title="Move later"
                      >
                        <ArrowDown size={14} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="rounded-[2px] p-1.5 text-mute transition hover:text-flame disabled:opacity-30"
                        onClick={() => remove(item.id)}
                        disabled={busy}
                        aria-label={`Remove ${item.file.name}`}
                        title="Remove"
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {error && <Notice tone="error">{error}</Notice>}

          {result && (
            <Notice tone="success">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-medium">
                    Saved <span className="font-mono text-[12.5px]">{result.name}</span>
                  </p>
                  <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                    {result.pages} pages · {formatBytes(result.blob.size)}
                    {result.reencoded > 0 ? ` · ${result.reencoded} re-encoded` : " · embedded untouched"}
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
            </Notice>
          )}
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5">
            <p className="field-label">Page size</p>
            <div className="seg mt-2 grid-cols-3" role="group" aria-label="Page size">
              {PAGE_SIZES.map((entry) => (
                <button
                  key={entry.value}
                  type="button"
                  className="seg-btn"
                  aria-pressed={pageSize === entry.value}
                  onClick={() => {
                    setPageSize(entry.value);
                    clearResult();
                  }}
                >
                  {entry.label}
                </button>
              ))}
            </div>
            <p className="hint">
              {pageSize === "fit"
                ? "Each page is exactly the image's size at 96 DPI — no borders unless you add a margin."
                : "Images are scaled to fit the page and centred — never cropped or stretched."}
            </p>

            <p className="field-label mt-5">Orientation</p>
            <div className="seg mt-2 grid-cols-3" role="group" aria-label="Page orientation">
              {ORIENTATIONS.map((entry) => (
                <button
                  key={entry.value}
                  type="button"
                  className="seg-btn"
                  aria-pressed={orientation === entry.value}
                  onClick={() => setOrientation(entry.value)}
                  disabled={pageSize === "fit"}
                >
                  {entry.label}
                </button>
              ))}
            </div>
            <p className="hint">
              {pageSize === "fit"
                ? "Fit-image pages always follow each image's own shape."
                : orientation === "auto"
                  ? "Auto picks portrait or landscape per image."
                  : "Every page uses the same orientation."}
            </p>

            <p className="field-label mt-5">Margin</p>
            <div className="seg mt-2 grid-cols-4" role="group" aria-label="Margin">
              {MARGINS.map((entry) => (
                <button
                  key={entry.value}
                  type="button"
                  className="seg-btn"
                  aria-pressed={margin === entry.value}
                  onClick={() => setMargin(entry.value)}
                >
                  {entry.label}
                </button>
              ))}
            </div>
            <p className="hint">White border around the image in points (72 pt = 1 inch).</p>

            <div className="mt-4">
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor="img-pdf-quality" className="text-[12px] text-paper-dim">
                  Re-encode quality
                </label>
                <span className="font-mono text-[12px] tabular-nums text-paper">{Math.round(quality * 100)} / 100</span>
              </div>
              <input
                id="img-pdf-quality"
                type="range"
                min={50}
                max={100}
                step={1}
                value={Math.round(quality * 100)}
                onChange={(event) => setQuality(Number(event.target.value) / 100)}
                className="range mt-1"
              />
              <p className="hint">
                JPEG and upright PNG files are embedded untouched. WebP, GIF, BMP, AVIF and EXIF-rotated photos are
                re-encoded as JPEG at this quality.
              </p>
            </div>

            <label htmlFor="images-pdf-name" className="field-label mt-5 block">
              Output file name
            </label>
            <input
              id="images-pdf-name"
              type="text"
              value={outputName}
              onChange={(event) => setOutputName(event.target.value)}
              className="input-dark mt-2"
              spellCheck={false}
            />

            <button
              type="button"
              className="btn btn-primary mt-5 w-full"
              onClick={() => void build()}
              disabled={items.length === 0 || busy}
            >
              {busy ? (
                <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <Download size={16} strokeWidth={2.3} aria-hidden="true" />
              )}
              {busy
                ? `Building page ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…`
                : items.length === 0
                  ? "Add images first"
                  : `Build PDF · ${items.length} ${items.length === 1 ? "page" : "pages"}`}
            </button>
            <p className="hint mt-2 text-center">
              {items.length > 0 ? `${formatBytes(totalBytes)} of images · ` : ""}runs in this tab
            </p>
          </section>

          <Notice tone="info">
            A PDF is rebuilt page by page from your images. The original photos are not modified, and nothing is
            uploaded.
          </Notice>
        </aside>
      </div>
    </ToolFrame>
  );
}
