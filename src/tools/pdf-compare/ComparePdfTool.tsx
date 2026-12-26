import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, Download, FileText, GitCompareArrows, LoaderCircle, X } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadText, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { comparePdfTexts, comparisonToText, type ComparisonResult, type PageComparison, type WordOp } from "../../lib/pdfCompare";
import { itemsToLines, toPositionedText } from "../../lib/pdfText";
import { closePdfDocument, openPdfDocument, pdfJsErrorMessage, renderPageToCanvas, type PDFDocumentProxy } from "../../lib/pdfjs";
import { createSamplePdf } from "../../lib/samplePdf";
import { isRunCancelled, startToolRun, type ToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("compare-pdf")!;
const MAX_BYTES = 150 * 1024 * 1024;
const MAX_PAGES = 80;
const THUMB_WIDTH = 150;
const THUMB_HEIGHT = 200;

interface PdfFile {
  name: string;
  size: number;
  bytes: Uint8Array;
  pageCount: number;
}

type Slot = "old" | "new";

interface PreviewUrls {
  old: string[];
  new: string[];
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Couldn't encode a preview image."))), "image/png");
  });
}

function renderRun(run: WordOp, key: string) {
  if (run.kind === "same") return <span key={key}>{run.text} </span>;
  if (run.kind === "remove") {
    return (
      <del key={key} className="rounded-[2px] bg-flame/15 px-0.5 text-flame decoration-flame/70">
        {run.text}{" "}
      </del>
    );
  }
  return (
    <ins key={key} className="rounded-[2px] bg-mint/15 px-0.5 text-mint no-underline">
      {run.text}{" "}
    </ins>
  );
}

function pageToPair(page: PageComparison, urls: { old?: string; new?: string }, changedOnly: boolean) {
  const blocks = page.ops.filter((op) => op.kind !== "same");
  return (
    <article key={page.page} className="panel overflow-hidden" data-testid={`compare-page-${page.page}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-paper">Page {page.page}</span>
          {page.onlyIn && (
            <span className="rounded-[2px] border border-amber/40 bg-amber/10 px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.08em] text-amber">
              Only in {page.onlyIn === "new" ? "second" : "first"} PDF
            </span>
          )}
        </div>
        <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-mute">
          <span className="text-flame">−{page.removed}</span> · <span className="text-mint">+{page.added}</span> · {page.oldWords} → {page.newWords} words
        </span>
      </div>
      <div className="grid gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <figure className="overflow-hidden rounded-[3px] border border-rule bg-[#050807]">
          <div className="flex h-40 items-center justify-center p-2">
            {urls.old ? (
              <img loading="lazy" decoding="async" src={urls.old} alt={`First PDF page ${page.page}`} className="max-h-full max-w-full object-contain" data-testid={`compare-old-thumb-${page.page}`} />
            ) : (
              <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-mute">No page in first PDF</span>
            )}
          </div>
          <figcaption className="border-t border-rule-soft px-2 py-1 font-mono text-[9.5px] uppercase tracking-[0.08em] text-mute">First PDF · before</figcaption>
        </figure>
        <figure className="overflow-hidden rounded-[3px] border border-rule bg-[#050807]">
          <div className="flex h-40 items-center justify-center p-2">
            {urls.new ? (
              <img loading="lazy" decoding="async" src={urls.new} alt={`Second PDF page ${page.page}`} className="max-h-full max-w-full object-contain" data-testid={`compare-new-thumb-${page.page}`} />
            ) : (
              <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-mute">No page in second PDF</span>
            )}
          </div>
          <figcaption className="border-t border-rule-soft px-2 py-1 font-mono text-[9.5px] uppercase tracking-[0.08em] text-mute">Second PDF · after</figcaption>
        </figure>
      </div>
      <div className="border-t border-rule-soft px-4 py-3" data-testid={`compare-diff-${page.page}`}>
        {blocks.length === 0 ? (
          <p className="text-[12.5px] text-mute">Same words on both sides.</p>
        ) : changedOnly ? (
          <p className="text-[13px] leading-relaxed text-paper-dim">{blocks.map((op, index) => renderRun(op, `${page.page}-${index}`))}</p>
        ) : (
          <p className="text-[13px] leading-relaxed text-paper-dim">{page.ops.map((op, index) => renderRun(op, `${page.page}-full-${index}`))}</p>
        )}
      </div>
    </article>
  );
}

export default function ComparePdfTool() {
  const [files, setFiles] = useState<{ old: PdfFile | null; new: PdfFile | null }>({ old: null, new: null });
  const [activeSlot, setActiveSlot] = useState<Slot>("old");
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<{ slot: Slot; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ComparisonResult | null>(null);
  const [previews, setPreviews] = useState<PreviewUrls>({ old: [], new: [] });
  const [onlyChanged, setOnlyChanged] = useState(true);
  const [changedOnly, setChangedOnly] = useState(true);
  const [previewBusy, setPreviewBusy] = useState(false);

  const previewUrlsRef = useRef<string[]>([]);
  const previewRunRef = useRef<ToolRun | null>(null);

  const revokePreviews = useCallback(() => {
    previewRunRef.current?.cancel();
    previewRunRef.current = null;
    for (const url of previewUrlsRef.current) URL.revokeObjectURL(url);
    previewUrlsRef.current = [];
    setPreviews({ old: [], new: [] });
    setPreviewBusy(false);
  }, []);

  useEffect(
    () => () => {
      previewRunRef.current?.cancel();
      for (const url of previewUrlsRef.current) URL.revokeObjectURL(url);
      previewUrlsRef.current = [];
    },
    [],
  );

  const clearResult = useCallback(() => {
    revokePreviews();
    setResult(null);
    setError(null);
    setProgress(null);
  }, [revokePreviews]);

  const loadPdf = useCallback(
    async (slot: Slot, file: File) => {
      setLoadError(null);
      clearResult();
      if (file.size > MAX_BYTES) {
        setLoadError({ slot, message: "That PDF is larger than 150 MB. Try splitting it first." });
        return;
      }
      const run = startToolRun(meta.slug, `reading the ${slot === "old" ? "first" : "second"} PDF`);
      setBusy(true);
      try {
        const bytes = await readBytes(file);
        run.guard();
        const doc = await openPdfDocument(bytes, run);
        try {
          run.guard();
          const pageCount = doc.numPages;
          const next: PdfFile = { name: file.name, size: file.size, bytes, pageCount };
          setFiles((current) => ({ ...current, [slot]: next }));
        } finally {
          await closePdfDocument(doc);
        }
      } catch (caught) {
        if (isRunCancelled(caught) || run.cancelled) return;
        setLoadError({ slot, message: pdfJsErrorMessage(caught) });
      } finally {
        run.finish();
        if (!run.cancelled) setBusy(false);
      }
    },
    [clearResult],
  );

  const loadSamplePair = async () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "preparing sample PDFs to compare");
    setSampleBusy(true);
    setLoadError(null);
    clearResult();
    try {
      const original = await createSamplePdf();
      run.guard();
      // Build a lightly edited second copy from the sample's bytes using pdf-lib.
      const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
      const baseBytes = await readBytes(original);
      const doc = await PDFDocument.load(baseBytes, { updateMetadata: false });
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const page2 = doc.getPage(1);
      page2.drawText("Revised note: West region units were restated after audit.", { x: 48, y: 60, size: 10, font, color: rgb(1, 0.35, 0.21) });
      const revisedBytes = await doc.save();
      const revisedBytesCopy = new Uint8Array(revisedBytes.byteLength);
      revisedBytesCopy.set(revisedBytes);
      const revised = new File([revisedBytesCopy], "allforone-sample-report-revised.pdf", { type: "application/pdf", lastModified: Date.now() });
      run.guard();
      // Read both files through the normal loader so page counts come from pdf.js.
      const firstDoc = await openPdfDocument(baseBytes, run);
      const firstPages = firstDoc.numPages;
      await closePdfDocument(firstDoc);
      run.guard();
      const secondDoc = await openPdfDocument(revisedBytesCopy, run);
      const secondPages = secondDoc.numPages;
      await closePdfDocument(secondDoc);
      run.guard();
      setFiles({
        old: { name: original.name, size: original.size, bytes: baseBytes, pageCount: firstPages },
        new: { name: revised.name, size: revised.size, bytes: revisedBytesCopy, pageCount: secondPages },
      });
      setActiveSlot("new");
      void revised;
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setLoadError({ slot: "old", message: caught instanceof Error ? caught.message : "Couldn't prepare the sample PDFs." });
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  const removeFile = (slot: Slot) => {
    clearResult();
    setFiles((current) => ({ ...current, [slot]: null }));
    setActiveSlot(slot);
  };

  const swapFiles = () => {
    clearResult();
    setFiles((current) => ({ old: current.new, new: current.old }));
  };

  const canCompare = Boolean(files.old && files.new && !busy && !sampleBusy);
  const working = busy || sampleBusy;

  const compare = async () => {
    if (!files.old || !files.new || working) return;
    const run = startToolRun(meta.slug, "comparing two PDFs");
    setBusy(true);
    setError(null);
    setProgress(null);
    revokePreviews();
    setResult(null);
    let oldDoc: PDFDocumentProxy | null = null;
    let newDoc: PDFDocumentProxy | null = null;
    try {
      const readPages = async (bytes: Uint8Array, label: string): Promise<string[]> => {
        const doc = await openPdfDocument(bytes, run);
        try {
          const total = Math.min(doc.numPages, MAX_PAGES);
          if (doc.numPages > MAX_PAGES) {
            throw new Error(`The ${label} PDF has ${doc.numPages} pages — the cap here is ${MAX_PAGES} pages. Split it and compare the parts.`);
          }
          const texts: string[] = [];
          for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
            run.guard();
            setProgress(`Reading text from the ${label} PDF — page ${pageNumber} of ${total}…`);
            const page = await doc.getPage(pageNumber);
            run.guard();
            const content = await page.getTextContent();
            run.guard();
            const positioned = toPositionedText(content.items as ReadonlyArray<{ str?: string; transform?: number[]; width?: number; height?: number }>);
            texts.push(itemsToLines(positioned).join("\n"));
            await new Promise((resolve) => setTimeout(resolve, 0));
          }
          return texts;
        } finally {
          await closePdfDocument(doc);
        }
      };
      const oldTexts = await readPages(files.old.bytes, "first");
      run.guard();
      const newTexts = await readPages(files.new.bytes, "second");
      run.guard();
      const comparison = comparePdfTexts(oldTexts, newTexts);
      setResult(comparison);
      setChangedOnly(true);
      setProgress("Rendering page previews…");

      // Render previews for changed pages (or the first few pages when identical).
      const changedPages = comparison.pages.filter((page) => page.changed).map((page) => page.page);
      const previewPages = (changedPages.length > 0 ? changedPages : comparison.pages.slice(0, 2).map((page) => page.page)).slice(0, 12);
      if (previewPages.length > 0) {
        setPreviewBusy(true);
        const renderSide = async (slot: Slot, bytes: Uint8Array, docRef: { current: PDFDocumentProxy | null }) => {
          const doc = await openPdfDocument(bytes, run);
          docRef.current = doc;
          for (const pageNumber of previewPages) {
            run.guard();
            if (pageNumber > doc.numPages) continue;
            const page = await doc.getPage(pageNumber);
            run.guard();
            const base = page.getViewport({ scale: 1 });
            const scale = Math.min(THUMB_WIDTH / base.width, THUMB_HEIGHT / base.height, 1.2);
            const canvas = await renderPageToCanvas(page, { scale: Math.max(0.1, scale) }, run);
            const blob = await canvasToPngBlob(canvas);
            canvas.width = 0;
            canvas.height = 0;
            run.guard();
            const url = URL.createObjectURL(blob);
            previewUrlsRef.current.push(url);
            setPreviews((current) => ({ ...current, [slot]: slot === "old" ? [...current.old, url] : [...current.new, url] }));
          }
        };
        // Render sequentially so the two sides' arrays stay aligned with previewPages.
        await renderSide("old", files.old.bytes, { current: oldDoc });
        await closePdfDocument(oldDoc);
        oldDoc = null;
        run.guard();
        await renderSide("new", files.new.bytes, { current: newDoc });
        await closePdfDocument(newDoc);
        newDoc = null;
      }
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(pdfJsErrorMessage(caught));
    } finally {
      await closePdfDocument(oldDoc);
      await closePdfDocument(newDoc);
      run.finish();
      if (!run.cancelled) {
        setBusy(false);
        setPreviewBusy(false);
        setProgress(null);
      }
    }
  };

  const reportText = useMemo(() => (result ? comparisonToText(result) : ""), [result]);
  const visiblePages = useMemo(() => {
    if (!result) return [];
    return onlyChanged ? result.pages.filter((page) => page.changed) : result.pages;
  }, [onlyChanged, result]);
  const previewPageNumbers = useMemo(() => {
    if (!result) return [];
    const changed = result.pages.filter((page) => page.changed).map((page) => page.page);
    return (changed.length > 0 ? changed : result.pages.slice(0, 2).map((page) => page.page)).slice(0, 12);
  }, [result]);

  const slotCard = (slot: Slot) => {
    const file = files[slot];
    const label = slot === "old" ? "First PDF (before)" : "Second PDF (after)";
    return (
      <div className="flex flex-col gap-2">
        <p className="field-label">{label}</p>
        {file ? (
          <div className="flex items-center justify-between gap-3 rounded-[3px] border border-rule bg-ink-2/45 px-3 py-2.5" data-testid={`slot-${slot}`}>
            <div className="flex min-w-0 items-center gap-2.5">
              <FileText size={15} className="shrink-0 text-flame" aria-hidden="true" />
              <div className="min-w-0">
                <p className="truncate text-[12.5px] font-semibold text-paper" title={file.name}>
                  {file.name}
                </p>
                <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                  {file.pageCount} {file.pageCount === 1 ? "page" : "pages"} · {formatBytes(file.size)}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 gap-1">
              <button
                type="button"
                className="btn btn-ghost px-2 py-1.5 text-[11.5px]"
                onClick={() => {
                  setActiveSlot(slot);
                  setLoadError(null);
                }}
                disabled={working}
                data-testid={`replace-${slot}`}
              >
                Replace
              </button>
              <button type="button" className="btn btn-ghost px-2 py-1.5 text-[11.5px]" onClick={() => removeFile(slot)} disabled={working} aria-label={`Remove ${label}`}>
                <X size={13} aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <p className="rounded-[3px] border border-dashed border-rule bg-ink-2/25 px-3 py-3 text-[12px] text-mute">Nothing loaded yet.</p>
        )}
      </div>
    );
  };

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.08fr)_minmax(310px,0.92fr)]">
        <div className="flex flex-col gap-4">
          <section className="panel overflow-hidden" aria-label="PDF files to compare">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                  <GitCompareArrows size={15} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="field-label">Two PDFs</p>
                  <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                    {files.old && files.new ? `${files.old.pageCount} vs ${files.new.pageCount} pages` : "Load a first PDF and a second PDF"}
                  </p>
                </div>
              </div>
              {(files.old || files.new) && (
                <div className="flex shrink-0 gap-2">
                  <button type="button" className="btn btn-ghost px-2.5 py-1.5 text-[12px]" onClick={swapFiles} disabled={working || !files.old || !files.new} data-testid="compare-swap">
                    <ArrowLeftRight size={13} aria-hidden="true" /> Swap
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost px-2.5 py-1.5 text-[12px]"
                    onClick={() => {
                      clearResult();
                      setFiles({ old: null, new: null });
                      setActiveSlot("old");
                      setLoadError(null);
                    }}
                    disabled={working}
                    data-testid="compare-clear"
                  >
                    Clear both
                  </button>
                </div>
              )}
            </div>
            <div className="flex flex-col gap-4 p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                {slotCard("old")}
                {slotCard("new")}
              </div>

              {!(files.old && files.new) || activeSlot === "old" || activeSlot === "new" ? (
                <div>
                  <div className="seg mb-3 grid-cols-2" role="group" aria-label="Which PDF to load">
                    <button type="button" className="seg-btn" aria-pressed={activeSlot === "old"} onClick={() => setActiveSlot("old")} data-testid="load-slot-old">
                      Load as first PDF (before)
                    </button>
                    <button type="button" className="seg-btn" aria-pressed={activeSlot === "new"} onClick={() => setActiveSlot("new")} data-testid="load-slot-new">
                      Load as second PDF (after)
                    </button>
                  </div>
                  <ToolDrop
                    accept="application/pdf,.pdf"
                    onFiles={(picked) => {
                      const file = picked[0];
                      if (file) void loadPdf(activeSlot, file);
                    }}
                    title={activeSlot === "old" ? "Drop the first PDF (the original)" : "Drop the second PDF (the revised version)"}
                    hint=".pdf · up to 150 MB each · text is compared on this device"
                    icon={working ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <FileText size={18} aria-hidden="true" />}
                    disabled={working}
                    onSample={() => void loadSamplePair()}
                    sampleLabel="Try it with the sample report and a revised copy"
                    sampleBusy={sampleBusy}
                  />
                </div>
              ) : null}
              {loadError && (
                <Notice tone="error">
                  <span data-testid="compare-load-error">
                    {loadError.slot === "old" ? "First PDF: " : "Second PDF: "}
                    {loadError.message}
                  </span>
                </Notice>
              )}
            </div>
          </section>

          {result ? (
            <section className="flex flex-col gap-3" aria-label="Comparison results" data-testid="compare-results">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <p className="field-label">Page-by-page differences</p>
                  {previewBusy && (
                    <span className="inline-flex items-center gap-1 font-mono text-[9.5px] uppercase tracking-[0.1em] text-mute">
                      <LoaderCircle size={11} className="animate-spin" aria-hidden="true" /> previews
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <label className="flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                    <input type="checkbox" className="checkbox" checked={onlyChanged} onChange={(event) => setOnlyChanged(event.target.checked)} data-testid="compare-only-changed" />
                    Only changed pages
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                    <input type="checkbox" className="checkbox" checked={!changedOnly} onChange={(event) => setChangedOnly(!event.target.checked)} data-testid="compare-full-text" />
                    Show unchanged words too
                  </label>
                </div>
              </div>
              {visiblePages.length === 0 ? (
                <div className="panel px-4 py-8 text-center" data-testid="compare-identical">
                  <p className="text-[14px] font-semibold text-mint">The text on every page matches.</p>
                  <p className="mx-auto mt-1.5 max-w-md text-[12.5px] leading-relaxed text-paper-dim">
                    No words were added or removed. Layout, fonts, images and formatting aren&apos;t compared by this tool — only the
                    extracted words.
                  </p>
                </div>
              ) : (
                visiblePages.map((page) => {
                  const at = previewPageNumbers.indexOf(page.page);
                  return pageToPair(
                    page,
                    { old: at >= 0 ? previews.old[at] : undefined, new: at >= 0 ? previews.new[at] : undefined },
                    changedOnly,
                  );
                })
              )}
            </section>
          ) : (
            <Notice tone="info">
              <p className="font-medium">How the comparison works</p>
              <p className="mt-1 text-paper-dim">
                Text is extracted from every page of both PDFs with the local pdf.js worker and compared word by word (ignoring
                line wraps and spacing). Removed words appear in flame with a strike-through, added words in mint. Changed pages
                show side-by-side thumbnails of the corresponding pages. Scanned image-only PDFs have no text layer, so they
                will look identical here — compare them with a page preview or OCR first.
              </p>
            </Notice>
          )}
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="Compare settings">
            <div className="flex items-center gap-2">
              <GitCompareArrows size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Compare</p>
            </div>

            <div className="mt-3 rounded-[3px] border border-rule bg-ink-2/50 px-3 py-2.5" data-testid="compare-summary">
              {!files.old || !files.new ? (
                <p className="text-[12.5px] leading-relaxed text-paper-dim">
                  Load both PDFs — the first as the original, the second as the revised copy — and the comparison summary appears
                  here.
                </p>
              ) : result ? (
                <>
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">Result</p>
                  {result.identical ? (
                    <p className="mt-1 text-[13px] font-semibold text-mint">Identical text on all {result.oldPages} pages.</p>
                  ) : (
                    <>
                      <p className="mt-1 text-[13px] font-semibold text-paper">
                        <span className="text-flame">{result.changedPages}</span> changed of {Math.max(result.oldPages, result.newPages)}{" "}
                        {Math.max(result.oldPages, result.newPages) === 1 ? "page" : "pages"}
                      </p>
                      <p className="mt-1 font-mono text-[11.5px] tabular-nums text-paper-dim">
                        <span className="text-mint">+{result.added}</span> words added · <span className="text-flame">−{result.removed}</span> removed
                      </p>
                    </>
                  )}
                  <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                    {result.oldPages} page(s) before → {result.newPages} page(s) after
                  </p>
                </>
              ) : (
                <>
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">Ready</p>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-paper-dim">
                    {files.old.pageCount} pages in the first PDF, {files.new.pageCount} in the second. Up to {MAX_PAGES} pages each.
                  </p>
                </>
              )}
            </div>

            <button
              type="button"
              className="btn btn-primary mt-4 w-full justify-center px-3 py-2.5 text-[13px]"
              onClick={() => void compare()}
              disabled={!canCompare}
              data-testid="compare-run"
            >
              {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <GitCompareArrows size={15} aria-hidden="true" />}
              {result ? "Compare again" : "Compare PDFs"}
            </button>
            {progress && (
              <p className="mt-2 text-center font-mono text-[10.5px] uppercase tracking-[0.1em] text-amber" data-testid="compare-progress">
                {progress}
              </p>
            )}
            {error && (
              <Notice tone="error" className="mt-3">
                {error}
              </Notice>
            )}

            {result && (
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-rule-soft pt-3">
                <CopyButton text={reportText} label="Copy report" className="btn btn-secondary px-2.5 py-1.5 text-[12px]" />
                <button
                  type="button"
                  className="btn btn-secondary px-2.5 py-1.5 text-[12px]"
                  onClick={() => downloadText(reportText, `${safeStem(files.old!.name, "document")}-vs-${safeStem(files.new!.name, "document")}-comparison.txt`)}
                  data-testid="compare-download-report"
                >
                  <Download size={13} aria-hidden="true" /> Download report
                </button>
              </div>
            )}
          </section>

          <Notice tone="warn">
            <p className="font-medium">Limits and honest notes</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
              <li>Only extracted text is compared, word by word. Line wrapping and spacing are ignored; formatting, fonts, images, drawings and page order beyond position are not compared.</li>
              <li>Scanned PDFs without a text layer, or text stored as curves, extract as blank pages — both sides then look identical.</li>
              <li>Up to {MAX_PAGES} pages and 12,000 words per page, and 150 MB per PDF; the first 12 changed pages get preview thumbnails.</li>
              <li>Each PDF is read and rendered on this device with the bundled pdf.js worker. Nothing is uploaded.</li>
            </ul>
          </Notice>
        </aside>
      </div>
    </ToolFrame>
  );
}
