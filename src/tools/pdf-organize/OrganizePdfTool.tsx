import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Download,
  FileText,
  GripVertical,
  LayoutGrid,
  LoaderCircle,
  RotateCcw,
  RotateCw,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadBytes, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { applyPagePlan } from "../../lib/pdfOps";
import { loadPdfDocument, PDF_MIME, pdfErrorMessage } from "../../lib/pdf";
import { openPdfDocument, closePdfDocument, renderPageToCanvas } from "../../lib/pdfjs";
import { createSamplePdf } from "../../lib/samplePdf";
import { isRunCancelled, startToolRun, type ToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("organize-pdf")!;
const MAX_PAGES = 100;
const MAX_BYTES = 120 * 1024 * 1024;
const PREVIEW_BOX = { width: 204, height: 168 };

type Thumb =
  | { status: "loading" }
  | { status: "ready"; url: string; width: number; height: number }
  | { status: "error" };

interface PdfSource {
  name: string;
  size: number;
  bytes: Uint8Array;
  pageCount: number;
}

interface PageEntry {
  id: string;
  /** Zero-based index in the original document. */
  index: number;
  /** Clockwise quarter turns added by the user. */
  turn: number;
}

interface OrganizeResult {
  blob: Blob;
  name: string;
  pageCount: number;
  bytes: number;
}

function normaliseTurn(turn: number): number {
  return ((turn % 4) + 4) % 4;
}

/** Fit a thumbnail with the given pixel size into the preview box after rotation. */
function fittedSize(width: number, height: number, turn: number): { width: number; height: number } {
  const odd = turn % 2 === 1;
  const orientedWidth = odd ? height : width;
  const orientedHeight = odd ? width : height;
  const ratio = Math.min(1, PREVIEW_BOX.width / orientedWidth, PREVIEW_BOX.height / orientedHeight);
  return {
    width: Math.max(1, Math.round(orientedWidth * ratio)),
    height: Math.max(1, Math.round(orientedHeight * ratio)),
  };
}

export default function OrganizePdfTool() {
  const [source, setSource] = useState<PdfSource | null>(null);
  const [pages, setPages] = useState<PageEntry[]>([]);
  const [thumbs, setThumbs] = useState<Record<number, Thumb>>({});
  const [thumbsLoading, setThumbsLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OrganizeResult | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  const tokenRef = useRef(0);
  const urlsRef = useRef<string[]>([]);
  const pagesRef = useRef<PageEntry[]>([]);
  const resultRef = useRef<{ url: string } | null>(null);
  const renderRunRef = useRef<ToolRun | null>(null);

  const setPageList = useCallback((next: PageEntry[]) => {
    pagesRef.current = next;
    setPages(next);
  }, []);

  const clearResult = useCallback(() => {
    if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    resultRef.current = null;
    setResult(null);
  }, []);

  const revokeThumbs = useCallback(() => {
    for (const url of urlsRef.current) URL.revokeObjectURL(url);
    urlsRef.current = [];
  }, []);

  useEffect(
    () => () => {
      tokenRef.current += 1;
      revokeThumbs();
      if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    },
    [revokeThumbs],
  );

  // Render page thumbnails with pdf.js, one at a time so memory stays modest.
  useEffect(() => {
    if (!source) return;
    // Replacing an earlier render (including React StrictMode's dev remount)
    // silently stops the previous run.
    renderRunRef.current?.cancel();
    const token = tokenRef.current;
    const run = startToolRun(meta.slug, "rendering PDF thumbnails");
    renderRunRef.current = run;
    void (async () => {
      let doc: Awaited<ReturnType<typeof openPdfDocument>> | null = null;
      try {
        doc = await openPdfDocument(source.bytes, run);
        for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
          run.guard();
          if (token !== tokenRef.current) return;
          try {
            const page = await doc.getPage(pageNumber);
            run.guard();
            const base = page.getViewport({ scale: 1 });
            const scale = Math.min(1.5, 340 / base.width);
            const canvas = await renderPageToCanvas(
              page,
              { scale, background: "#ffffff", maxPixels: 3_000_000 },
              run,
            );
            run.guard();
            const width = canvas.width;
            const height = canvas.height;
            const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
            // Free the canvas backing store as soon as the thumbnail is encoded.
            canvas.width = 0;
            canvas.height = 0;
            run.guard();
            if (token !== tokenRef.current) return;
            if (blob) {
              const url = URL.createObjectURL(blob);
              urlsRef.current.push(url);
              const ready: Thumb = { status: "ready", url, width, height };
              setThumbs((previous) => ({ ...previous, [pageNumber - 1]: ready }));
            } else {
              setThumbs((previous) => ({ ...previous, [pageNumber - 1]: { status: "error" } }));
            }
          } catch (caught) {
            if (isRunCancelled(caught) || run.cancelled) return;
            if (token === tokenRef.current) {
              setThumbs((previous) => ({ ...previous, [pageNumber - 1]: { status: "error" } }));
            }
          }
        }
      } catch (caught) {
        if (isRunCancelled(caught) || run.cancelled) return;
        if (token === tokenRef.current) {
          const failed: Record<number, Thumb> = {};
          for (let index = 0; index < source.pageCount; index += 1) failed[index] = { status: "error" };
          setThumbs(failed);
        }
      } finally {
        if (renderRunRef.current === run) renderRunRef.current = null;
        await closePdfDocument(doc);
        run.finish();
        if (!run.cancelled && token === tokenRef.current) setThumbsLoading(false);
      }
    })();
  }, [source]);

  const loadFile = useCallback(
    async (file: File) => {
      const run = startToolRun(meta.slug, "reading a PDF");
      setLoadError(null);
      setError(null);
      clearResult();
      if (file.size > MAX_BYTES) {
        setLoadError("That PDF is larger than 120 MB. Split it first, then organise the parts.");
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
            `Organize PDF shows up to ${MAX_PAGES} page thumbnails at once, and this file has ${pageCount} pages. Split it first, then organise the parts.`,
          );
          return;
        }
        renderRunRef.current?.cancel();
        tokenRef.current += 1;
        revokeThumbs();
        setThumbs({});
        setThumbsLoading(true);
        setSource({ name: file.name, size: file.size, bytes, pageCount });
        setPageList(
          Array.from({ length: pageCount }, (_, index) => ({
            id: `page-${index}`,
            index,
            turn: 0,
          })),
        );
      } catch (caught) {
        if (isRunCancelled(caught) || run.cancelled) return;
        setLoadError(pdfErrorMessage(caught));
      } finally {
        run.finish();
      }
    },
    [clearResult, revokeThumbs, setPageList],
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

  const mutate = (updater: (list: PageEntry[]) => PageEntry[]) => {
    setPageList(updater(pagesRef.current));
    clearResult();
    setError(null);
  };

  const rotate = (id: string, direction: -1 | 1) =>
    mutate((list) =>
      list.map((page) => (page.id === id ? { ...page, turn: normaliseTurn(page.turn + direction) } : page)),
    );

  const remove = (id: string) => {
    if (pagesRef.current.length <= 1) return;
    mutate((list) => list.filter((page) => page.id !== id));
  };

  const move = (id: string, direction: -1 | 1) =>
    mutate((list) => {
      const index = list.findIndex((page) => page.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= list.length) return list;
      const next = [...list];
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });

  const reset = () => {
    if (!source) return;
    mutate(() =>
      Array.from({ length: source.pageCount }, (_, index) => ({ id: `page-${index}`, index, turn: 0 })),
    );
  };

  const onDragStart = (event: DragEvent<HTMLElement>, id: string) => {
    setDragId(id);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", id);
  };

  const onDragOver = (event: DragEvent<HTMLElement>, id: string) => {
    if (!dragId || dragId === id) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (overId !== id) setOverId(id);
  };

  const onDrop = (event: DragEvent<HTMLElement>, targetId: string) => {
    event.preventDefault();
    const id = dragId ?? event.dataTransfer.getData("text/plain");
    setDragId(null);
    setOverId(null);
    if (!id || id === targetId) return;
    mutate((list) => {
      const from = list.findIndex((page) => page.id === id);
      const to = list.findIndex((page) => page.id === targetId);
      if (from < 0 || to < 0) return list;
      const next = [...list];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved!);
      return next;
    });
  };

  const apply = async () => {
    if (!source || busy) return;
    const run = startToolRun(meta.slug, "saving the organised PDF");
    setBusy(true);
    setError(null);
    try {
      const plan = pagesRef.current.map((page) => ({ index: page.index, turn: page.turn }));
      const bytes = await applyPagePlan(source.bytes, plan);
      run.guard();
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy], { type: PDF_MIME });
      const name = `${safeStem(source.name, "document")}-organised.pdf`;
      clearResult();
      resultRef.current = { url: URL.createObjectURL(blob) };
      setResult({ blob, name, pageCount: plan.length, bytes: bytes.byteLength });
      downloadBytes(bytes, name, PDF_MIME);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(pdfErrorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  const resetSource = () => {
    renderRunRef.current?.cancel();
    tokenRef.current += 1;
    revokeThumbs();
    clearResult();
    setSource(null);
    setPages([]);
    setPageList([]);
    setThumbs({});
    setThumbsLoading(false);
    setLoadError(null);
    setError(null);
  };

  const summary = useMemo(() => {
    if (!source) return null;
    const kept = pages.length;
    const removed = source.pageCount - kept;
    const rotated = pages.filter((page) => page.turn !== 0).length;
    const moved = pages.some((page, position) => page.index !== position);
    return { kept, removed, rotated, moved };
  }, [pages, source]);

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
            title="Drop a PDF to organise"
            hint=".pdf · up to 100 pages and 120 MB"
            icon={<LayoutGrid size={18} strokeWidth={2.2} aria-hidden="true" />}
            onSample={() => void loadSample()}
            sampleLabel="Try it with a 4-page sample PDF"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            Every page appears as a thumbnail. Drag pages to reorder, rotate them, remove what you don&apos;t need and
            save the result.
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
      <div className="flex flex-col gap-5">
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
                {thumbsLoading ? " · rendering thumbnails…" : ""}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="btn btn-ghost px-2.5 py-1.5"
              onClick={reset}
              disabled={busy || !summary?.moved && summary?.rotated === 0 && summary?.removed === 0}
              title="Undo all changes"
            >
              <Undo2 size={14} aria-hidden="true" />
              Reset changes
            </button>
            <button type="button" className="btn btn-ghost px-2.5 py-1.5" onClick={resetSource} title="Choose a different PDF">
              <X size={14} aria-hidden="true" />
              Change PDF
            </button>
          </div>
        </section>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          <section aria-label="PDF pages">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {pages.map((page, position) => {
                const thumb = thumbs[page.index] ?? { status: "loading" };
                const displayNumber = position + 1;
                const moved = page.index !== position;
                const odd = page.turn % 2 === 1;
                const fit = thumb.status === "ready" ? fittedSize(thumb.width, thumb.height, page.turn) : null;
                return (
                  <article
                    key={page.id}
                    draggable={!busy}
                    onDragStart={(event) => onDragStart(event, page.id)}
                    onDragOver={(event) => onDragOver(event, page.id)}
                    onDrop={(event) => onDrop(event, page.id)}
                    onDragEnd={() => {
                      setDragId(null);
                      setOverId(null);
                    }}
                    data-page-card={displayNumber}
                    className="group rounded-[5px] border bg-ink-2 transition"
                    style={{
                      borderColor: overId === page.id ? "var(--color-flame)" : dragId === page.id ? "var(--color-rule)" : undefined,
                      opacity: dragId === page.id ? 0.5 : 1,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-rule-soft px-2.5 py-2">
                      <span className="flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                        <GripVertical size={12} className="cursor-grab text-rule" aria-hidden="true" />
                        <span className="text-paper">Page {displayNumber}</span>
                        {moved && <span className="text-flame">← was {page.index + 1}</span>}
                      </span>
                      <span className="font-mono text-[10px] text-mute">{page.turn !== 0 ? `+${page.turn * 90}°` : ""}</span>
                    </div>

                    <div className="flex items-center justify-center bg-[#050807] px-2" style={{ height: PREVIEW_BOX.height + 20 }}>
                      {thumb.status === "loading" && (
                        <LoaderCircle size={20} className="animate-spin text-mute" aria-label="Rendering thumbnail" />
                      )}
                      {thumb.status === "error" && (
                        <span className="flex flex-col items-center gap-1.5 text-mute">
                          <FileText size={26} aria-hidden="true" />
                          <span className="font-mono text-[10px] uppercase tracking-[0.12em]">No preview</span>
                        </span>
                      )}
                      {thumb.status === "ready" && fit && (
                        <div className="relative" style={{ width: fit.width, height: fit.height }}>
                          <img loading="lazy" decoding="async"
                            src={thumb.url}
                            alt={`Page ${page.index + 1} preview`}
                            draggable={false}
                            className="absolute left-1/2 top-1/2 max-w-none rounded-[1px] shadow-[0_6px_18px_-8px_rgba(0,0,0,0.9)]"
                            style={{
                              width: odd ? fit.height : fit.width,
                              height: odd ? fit.width : fit.height,
                              transform: `translate(-50%, -50%) rotate(${page.turn * 90}deg)`,
                            }}
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-1 border-t border-rule-soft px-1.5 py-1.5">
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          className="rounded-[2px] p-1.5 text-mute transition hover:text-flame disabled:opacity-30"
                          onClick={() => rotate(page.id, -1)}
                          disabled={busy}
                          aria-label={`Rotate page ${displayNumber} left`}
                          title="Rotate left"
                        >
                          <RotateCcw size={13.5} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="rounded-[2px] p-1.5 text-mute transition hover:text-flame disabled:opacity-30"
                          onClick={() => rotate(page.id, 1)}
                          disabled={busy}
                          aria-label={`Rotate page ${displayNumber} right`}
                          title="Rotate right"
                        >
                          <RotateCw size={13.5} aria-hidden="true" />
                        </button>
                      </div>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          className="rounded-[2px] p-1.5 text-mute transition hover:text-paper disabled:opacity-30"
                          onClick={() => move(page.id, -1)}
                          disabled={busy || position === 0}
                          aria-label={`Move page ${displayNumber} earlier`}
                          title="Move earlier"
                        >
                          <ArrowLeft size={13.5} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="rounded-[2px] p-1.5 text-mute transition hover:text-paper disabled:opacity-30"
                          onClick={() => move(page.id, 1)}
                          disabled={busy || position === pages.length - 1}
                          aria-label={`Move page ${displayNumber} later`}
                          title="Move later"
                        >
                          <ArrowRight size={13.5} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="rounded-[2px] p-1.5 text-mute transition hover:text-flame disabled:opacity-30"
                          onClick={() => remove(page.id)}
                          disabled={busy || pages.length <= 1}
                          aria-label={`Remove page ${displayNumber}`}
                          title={pages.length <= 1 ? "Keep at least one page" : "Remove page"}
                        >
                          <Trash2 size={13.5} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
            <p className="mt-3 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
              Drag a card to reorder · or use the arrow buttons
            </p>
          </section>

          <aside className="lg:sticky lg:top-20 lg:self-start">
            <section className="panel p-4 sm:p-5">
              <p className="field-label">New document</p>
              <dl className="mt-3 grid grid-cols-2 gap-2">
                <div className="rounded-[3px] border border-rule-soft bg-ink px-3 py-2.5">
                  <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-mute">Pages kept</dt>
                  <dd className="mt-1 font-display text-[22px] font-bold leading-none tracking-[-0.03em] text-paper">
                    {summary?.kept}
                    <span className="ml-1 font-mono text-[11px] font-normal text-mute">/ {source.pageCount}</span>
                  </dd>
                </div>
                <div className="rounded-[3px] border border-rule-soft bg-ink px-3 py-2.5">
                  <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-mute">Changed</dt>
                  <dd className="mt-1 font-display text-[22px] font-bold leading-none tracking-[-0.03em] text-paper">
                    {summary?.rotated}
                    <span className="ml-1 font-mono text-[11px] font-normal text-mute">rotated</span>
                  </dd>
                </div>
              </dl>

              <button
                type="button"
                className="btn btn-primary mt-5 w-full"
                onClick={() => void apply()}
                disabled={busy || pages.length === 0}
              >
                {busy ? (
                  <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Download size={16} strokeWidth={2.3} aria-hidden="true" />
                )}
                {busy ? "Rebuilding PDF…" : `Save PDF · ${pages.length} ${pages.length === 1 ? "page" : "pages"}`}
              </button>
              <p className="hint mt-2 text-center">
                {summary && summary.removed > 0 ? `${summary.removed} removed` : "No pages removed"}
                {summary?.moved ? " · order changed" : ""}
                {summary && summary.rotated > 0 ? ` · ${summary.rotated} rotated` : ""}
              </p>

              {result && (
                <Notice tone="success" className="mt-4">
                  <p className="font-medium">
                    Saved as <span className="break-all font-mono text-[12px]">{result.name}</span>
                  </p>
                  <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                    {result.pageCount} pages · {formatBytes(result.bytes)}
                  </p>
                </Notice>
              )}
              {error && (
                <Notice tone="error" className="mt-4">
                  {error}
                </Notice>
              )}
            </section>

            <Notice tone="info" className="mt-4">
              Removing a page here only removes it from the new copy you save — the original file on your disk is never
              touched.
            </Notice>
          </aside>
        </div>
      </div>
    </ToolFrame>
  );
}
