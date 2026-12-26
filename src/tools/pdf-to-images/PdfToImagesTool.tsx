import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, FileArchive, FileText, ImageDown, LoaderCircle, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadBlob, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import {
  closePdfDocument,
  openPdfDocument,
  pdfJsErrorMessage,
  renderPageToCanvas,
} from "../../lib/pdfjs";
import { parseRangeList } from "../../lib/ranges";
import { loadPdfDocument, pdfErrorMessage } from "../../lib/pdf";
import { createSamplePdf } from "../../lib/samplePdf";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { buildZip } from "../../lib/zip";
import { getTool } from "../registry";

const meta = getTool("pdf-to-images")!;
const MAX_BYTES = 120 * 1024 * 1024;
const MAX_PAGES = 80;

type ImageFormat = "image/png" | "image/jpeg" | "image/webp";

const FORMATS: Array<{ mime: ImageFormat; label: string; extension: string; lossy: boolean }> = [
  { mime: "image/png", label: "PNG", extension: "png", lossy: false },
  { mime: "image/jpeg", label: "JPEG", extension: "jpg", lossy: true },
  { mime: "image/webp", label: "WebP", extension: "webp", lossy: true },
];

const DPIS = [
  { dpi: 96, label: "96", blurb: "Screen" },
  { dpi: 150, label: "150", blurb: "Print" },
  { dpi: 220, label: "220", blurb: "Sharp" },
  { dpi: 300, label: "300", blurb: "Poster" },
];

interface PdfSource {
  name: string;
  size: number;
  bytes: Uint8Array;
  pageCount: number;
}

interface RenderedPage {
  pageNumber: number;
  name: string;
  blob: Blob;
  url: string;
  width: number;
  height: number;
}

interface BatchResult {
  parts: RenderedPage[];
  zipUrl: string | null;
  zipBlob: Blob | null;
  zipName: string | null;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export default function PdfToImagesTool() {
  const [source, setSource] = useState<PdfSource | null>(null);
  const [format, setFormat] = useState<ImageFormat>("image/png");
  const [dpi, setDpi] = useState(150);
  const [quality, setQuality] = useState(0.9);
  const [pagesSpec, setPagesSpec] = useState("all");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [sampleBusy, setSampleBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BatchResult | null>(null);
  const resultRef = useRef<BatchResult | null>(null);

  const clearResult = useCallback(() => {
    const current = resultRef.current;
    if (!current) return;
    for (const part of current.parts) URL.revokeObjectURL(part.url);
    if (current.zipUrl) URL.revokeObjectURL(current.zipUrl);
    resultRef.current = null;
    setResult(null);
  }, []);

  useEffect(
    () => () => {
      const current = resultRef.current;
      if (!current) return;
      for (const part of current.parts) URL.revokeObjectURL(part.url);
      if (current.zipUrl) URL.revokeObjectURL(current.zipUrl);
      resultRef.current = null;
    },
    [],
  );

  const loadFile = useCallback(
    async (file: File) => {
      const run = startToolRun(meta.slug, "reading a PDF");
      setLoadError(null);
      setError(null);
      clearResult();
      if (file.size > MAX_BYTES) {
        setLoadError("That PDF is larger than 120 MB. Try splitting it first.");
        run.finish();
        return;
      }
      try {
        const bytes = await readBytes(file);
        run.guard();
        const doc = await loadPdfDocument(bytes);
        run.guard();
        const pageCount = doc.getPageCount();
        if (pageCount > MAX_PAGES) {
          setLoadError(
            `PDF to images renders up to ${MAX_PAGES} pages at a time and this file has ${pageCount}. Split it into smaller parts first, then render the parts.`,
          );
          return;
        }
        setSource({ name: file.name, size: file.size, bytes, pageCount });
        setPagesSpec("all");
      } catch (caught) {
        if (isRunCancelled(caught) || run.cancelled) return;
        setLoadError(pdfErrorMessage(caught));
      } finally {
        run.finish();
      }
    },
    [clearResult],
  );

  const loadSample = async () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "preparing a sample PDF");
    setSampleBusy(true);
    try {
      const file = await createSamplePdf();
      run.guard();
      await loadFile(file);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setLoadError(pdfErrorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  const plan = useMemo((): { pages?: number[]; error?: string; summary?: string } => {
    if (!source) return {};
    try {
      const pages = parseRangeList(pagesSpec, source.pageCount);
      const active = FORMATS.find((entry) => entry.mime === format)!;
      return {
        pages,
        summary: `${pages.length} ${pages.length === 1 ? "image" : "images"} at ${dpi} DPI as ${active.label}`,
      };
    } catch (caught) {
      return { error: caught instanceof Error ? caught.message : "That page range doesn't make sense." };
    }
  }, [source, pagesSpec, format, dpi]);

  const run = async () => {
    if (!source || !plan.pages || plan.error || busy) return;
    const job = startToolRun(meta.slug, "rendering PDF pages");
    setBusy(true);
    setError(null);
    clearResult();
    const active = FORMATS.find((entry) => entry.mime === format)!;
    const stem = safeStem(source.name, "document");
    const pages = plan.pages;
    const parts: RenderedPage[] = [];
    setProgress({ done: 0, total: pages.length });
    let doc: Awaited<ReturnType<typeof openPdfDocument>> | null = null;
    try {
      doc = await openPdfDocument(source.bytes, job);
      for (const [index, pageNumber] of pages.entries()) {
        job.guard();
        const page = await doc.getPage(pageNumber);
        job.guard();
        const canvas = await renderPageToCanvas(
          page,
          {
            scale: dpi / 72,
            background: "#ffffff",
            maxPixels: 60_000_000,
          },
          job,
        );
        job.guard();
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, active.mime, active.lossy ? quality : undefined),
        );
        job.guard();
        if (!blob) throw new Error("The browser could not encode this image.");
        const rendered: RenderedPage = {
          pageNumber,
          name: `${stem}-page-${pad(pageNumber)}.${active.extension}`,
          blob,
          url: URL.createObjectURL(blob),
          width: canvas.width,
          height: canvas.height,
        };
        parts.push(rendered);
        canvas.width = 0;
        canvas.height = 0;
        setProgress({ done: index + 1, total: pages.length });
        // Keep the UI responsive between heavy pages.
        await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        job.guard();
      }

      let zipBlob: Blob | null = null;
      let zipUrl: string | null = null;
      let zipName: string | null = null;
      if (parts.length > 1) {
        zipBlob = await buildZip(parts.map((part) => ({ name: part.name, blob: part.blob })));
        job.guard();
        zipUrl = URL.createObjectURL(zipBlob);
        zipName = `${stem}-${pages.length}-images-${dpi}dpi.zip`;
      }
      const next: BatchResult = { parts, zipUrl, zipBlob, zipName };
      resultRef.current = next;
      setResult(next);
      if (zipBlob && zipName) downloadBlob(zipBlob, zipName);
      else if (parts[0]) downloadBlob(parts[0].blob, parts[0].name);
    } catch (caught) {
      for (const part of parts) URL.revokeObjectURL(part.url);
      if (isRunCancelled(caught) || job.cancelled) {
        setProgress({ done: 0, total: 0 });
        return;
      }
      const message = caught instanceof Error ? caught.message : "";
      setError(
        message.includes("canvas") || message.includes("encode") ? message : pdfJsErrorMessage(caught),
      );
    } finally {
      await closePdfDocument(doc);
      job.finish();
      if (!job.cancelled) setBusy(false);
    }
  };

  const resetSource = () => {
    clearResult();
    setSource(null);
    setLoadError(null);
    setError(null);
  };

  const activeFormat = FORMATS.find((entry) => entry.mime === format)!;

  if (!source) {
    return (
      <ToolFrame meta={meta}>
        <div className="mx-auto max-w-2xl">
          <ToolDrop
            accept="application/pdf,.pdf"
            onFiles={(files) => {
              const file = files[0];
              if (file) void loadFile(file);
            }}
            title="Drop a PDF to render as images"
            hint=".pdf · up to 80 pages and 120 MB"
            icon={<ImageDown size={18} strokeWidth={2.2} aria-hidden="true" />}
            onSample={() => void loadSample()}
            sampleLabel="Try it with a 4-page sample PDF"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            Every page is drawn on a canvas in this tab and saved as PNG, JPEG or WebP — at screen, print or poster
            resolution.
          </p>
          {loadError && (
            <Notice tone="error" className="mt-4">
              {loadError}
            </Notice>
          )}
        </div>
      </ToolFrame>
    );
  }

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(300px,0.9fr)]">
        <div className="flex flex-col gap-4">
          <section className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[3px] border border-rule bg-[#050807] text-paper-dim">
                <FileText size={16} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-semibold text-paper" title={source.name}>
                  {source.name}
                </p>
                <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {source.pageCount} {source.pageCount === 1 ? "page" : "pages"} · {formatBytes(source.size)}
                </p>
              </div>
            </div>
            <button type="button" className="btn btn-ghost px-2.5 py-1.5" onClick={resetSource} title="Choose a different PDF">
              <X size={14} aria-hidden="true" />
              Change PDF
            </button>
          </section>

          {error && <Notice tone="error">{error}</Notice>}

          {result ? (
            <section className="panel overflow-hidden" aria-label="Rendered images">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
                <div className="min-w-0">
                  <p className="field-label">Rendered · {result.parts.length}</p>
                  <p className="mt-1 truncate font-mono text-[11.5px] text-paper-dim">
                    {result.zipName
                      ? `${result.zipName} · ${formatBytes(result.zipBlob?.size ?? 0)}`
                      : `${result.parts[0]?.name} · ${formatBytes(result.parts[0]?.blob.size ?? 0)}`}
                  </p>
                </div>
                {result.zipBlob && result.zipName ? (
                  <button
                    type="button"
                    className="btn btn-primary px-3.5 py-2 text-[12.5px]"
                    onClick={() => downloadBlob(result.zipBlob!, result.zipName!)}
                  >
                    <FileArchive size={14} aria-hidden="true" />
                    Save ZIP again
                  </button>
                ) : result.parts[0] ? (
                  <button
                    type="button"
                    className="btn btn-primary px-3.5 py-2 text-[12.5px]"
                    onClick={() => downloadBlob(result.parts[0]!.blob, result.parts[0]!.name)}
                  >
                    <Download size={14} aria-hidden="true" />
                    Save again
                  </button>
                ) : null}
              </div>
              <ul className="grid max-h-[36rem] grid-cols-1 gap-3 overflow-y-auto p-4 sm:grid-cols-2 xl:grid-cols-3">
                {result.parts.map((part) => (
                  <li key={part.pageNumber} className="overflow-hidden rounded-[4px] border border-rule-soft bg-ink">
                    <div className="flex h-44 items-center justify-center bg-[#050807] p-2">
                      <img loading="lazy" decoding="async"
                        src={part.url}
                        alt={`Page ${part.pageNumber} rendered as ${activeFormat.label}`}
                        className="max-h-full max-w-full object-contain shadow-[0_8px_20px_-10px_rgba(0,0,0,0.9)]"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-rule-soft px-3 py-2">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-[11px] text-paper-dim" title={part.name}>
                          {part.name}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                          {part.width} × {part.height} px · {formatBytes(part.blob.size)}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary px-2.5 py-1.5 text-[12px]"
                        onClick={() => downloadBlob(part.blob, part.name)}
                        aria-label={`Save ${part.name}`}
                      >
                        <Download size={13} aria-hidden="true" />
                        Save
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <Notice tone="info">
              Nothing is rendered yet. Pick a format and resolution on the right, then press{" "}
              <span className="text-paper">Render pages</span>. Pages stay in memory until you close or reload this tab.
            </Notice>
          )}
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5">
            <p className="field-label">Image format</p>
            <div className="seg mt-2 grid-cols-3" role="group" aria-label="Image format">
              {FORMATS.map((entry) => (
                <button
                  key={entry.mime}
                  type="button"
                  className="seg-btn"
                  aria-pressed={format === entry.mime}
                  onClick={() => setFormat(entry.mime)}
                  disabled={busy}
                >
                  {entry.label}
                </button>
              ))}
            </div>

            <div className="mt-4">
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor="pdf-img-quality" className="text-[12px] text-paper-dim">
                  Quality
                </label>
                <span className="font-mono text-[12px] tabular-nums text-paper">
                  {activeFormat.lossy ? `${Math.round(quality * 100)} / 100` : "Lossless"}
                </span>
              </div>
              <input
                id="pdf-img-quality"
                type="range"
                min={40}
                max={100}
                step={1}
                value={Math.round(quality * 100)}
                disabled={!activeFormat.lossy}
                onChange={(event) => setQuality(Number(event.target.value) / 100)}
                className={`range mt-1 ${activeFormat.lossy ? "" : "opacity-40"}`}
              />
              <p className="hint">PNG is lossless; quality applies to JPEG and WebP.</p>
            </div>

            <p className="field-label mt-5">Resolution</p>
            <div className="seg mt-2 grid-cols-4" role="group" aria-label="Resolution in DPI">
              {DPIS.map((entry) => (
                <button
                  key={entry.dpi}
                  type="button"
                  className="seg-btn"
                  aria-pressed={dpi === entry.dpi}
                  onClick={() => setDpi(entry.dpi)}
                  disabled={busy}
                  title={`${entry.dpi} DPI — ${entry.blurb}`}
                >
                  {entry.label}
                </button>
              ))}
            </div>
            <p className="hint">
              {dpi} DPI · {DPIS.find((entry) => entry.dpi === dpi)?.blurb} — a portrait A4 page becomes roughly{" "}
              {Math.round((595.28 * dpi) / 72)} × {Math.round((841.89 * dpi) / 72)} px.
            </p>

            <label htmlFor="pdf-img-pages" className="field-label mt-5 block">
              Pages
            </label>
            <input
              id="pdf-img-pages"
              type="text"
              value={pagesSpec}
              onChange={(event) => setPagesSpec(event.target.value)}
              className="input-dark mt-2 font-mono"
              placeholder="all"
              spellCheck={false}
              disabled={busy}
            />
            <p className="hint">
              Type <code>all</code>, or a range like <code>1-3, 5</code>. 300 DPI on many pages can use a lot of
              memory, so render in batches if the tab slows down.
            </p>

            <button
              type="button"
              className="btn btn-primary mt-5 w-full"
              onClick={() => void run()}
              disabled={busy || Boolean(plan.error)}
            >
              {busy ? (
                <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <ImageDown size={16} strokeWidth={2.3} aria-hidden="true" />
              )}
              {busy
                ? `Rendering ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…`
                : plan.summary
                  ? `Render ${plan.summary}`
                  : "Render pages"}
            </button>
            {busy && progress.total > 0 && (
              <div className="mt-3 h-1 overflow-hidden rounded-full bg-rule" aria-hidden="true">
                <div
                  className="h-full rounded-full bg-flame transition-[width]"
                  style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
                />
              </div>
            )}
            {plan.error && <p className="hint mt-2 text-amber">{plan.error}</p>}
            <p className="hint mt-2 text-center">Pages are rendered locally and never uploaded.</p>
          </section>
        </aside>
      </div>
    </ToolFrame>
  );
}
