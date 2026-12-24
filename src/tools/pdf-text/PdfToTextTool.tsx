import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, FileText, LoaderCircle, X } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadText, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { loadPdfDocument, pdfErrorMessage } from "../../lib/pdf";
import {
  closePdfDocument,
  openPdfDocument,
  pdfJsErrorMessage,
} from "../../lib/pdfjs";
import { itemsToLines, toPositionedText } from "../../lib/pdfText";
import { formatPageList, parseRangeList } from "../../lib/ranges";
import { createSamplePdf } from "../../lib/samplePdf";
import { isRunCancelled, startToolRun, type ToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("pdf-to-text")!;
const MAX_BYTES = 150 * 1024 * 1024;

interface PdfSource {
  name: string;
  size: number;
  bytes: Uint8Array;
  pageCount: number;
}

interface PageText {
  pageNumber: number;
  text: string;
}

interface TextResult {
  pages: PageText[];
  combined: string;
}

function buildCombined(pages: PageText[]): string {
  return pages
    .map((page) => `--- Page ${page.pageNumber} ---\n${page.text.trim().length > 0 ? page.text : "(no selectable text)"}`)
    .join("\n\n");
}

export default function PdfToTextTool() {
  const [source, setSource] = useState<PdfSource | null>(null);
  const [pagesSpec, setPagesSpec] = useState("all");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [sampleBusy, setSampleBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TextResult | null>(null);
  const tokenRef = useRef(0);
  const extractRunRef = useRef<ToolRun | null>(null);

  // Bump the token on unmount so in-flight extractions stop updating state.
  useEffect(
    () => () => {
      tokenRef.current += 1;
    },
    [],
  );

  const extract = useCallback(async (current: PdfSource, spec: string) => {
    let pages: number[];
    try {
      pages = parseRangeList(spec, current.pageCount);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That page range doesn't make sense.");
      return;
    }
    // A new extraction supersedes the old one without counting as closed work.
    extractRunRef.current?.cancel();
    const token = ++tokenRef.current;
    const job = startToolRun(meta.slug, "extracting PDF text");
    extractRunRef.current = job;
    setBusy(true);
    setError(null);
    setProgress({ done: 0, total: pages.length });
    let doc: Awaited<ReturnType<typeof openPdfDocument>> | null = null;
    try {
      doc = await openPdfDocument(current.bytes, job);
      const collected: PageText[] = [];
      for (const [index, pageNumber] of pages.entries()) {
        job.guard();
        if (token !== tokenRef.current) return;
        const page = await doc.getPage(pageNumber);
        job.guard();
        const content = await page.getTextContent();
        job.guard();
        const items = toPositionedText(
          content.items as ReadonlyArray<{ str?: string; transform?: number[]; width?: number; height?: number }>,
        );
        collected.push({ pageNumber, text: itemsToLines(items).join("\n") });
        if (token !== tokenRef.current) return;
        setProgress({ done: index + 1, total: pages.length });
      }
      setResult({ pages: collected, combined: buildCombined(collected) });
    } catch (caught) {
      if (isRunCancelled(caught) || job.cancelled) return;
      if (token === tokenRef.current) {
        const message = caught instanceof Error ? caught.message : "";
        setError(message.includes("range") || message.includes("page") ? message : pdfJsErrorMessage(caught));
      }
    } finally {
      await closePdfDocument(doc);
      if (extractRunRef.current === job) extractRunRef.current = null;
      job.finish();
      if (token === tokenRef.current) setBusy(false);
    }
  }, []);

  const loadFile = useCallback(
    async (file: File) => {
      setLoadError(null);
      setError(null);
      setResult(null);
      if (file.size > MAX_BYTES) {
        setLoadError("That PDF is larger than 150 MB. Split it into smaller parts first.");
        return;
      }
      const run = startToolRun(meta.slug, "reading a PDF");
      let next: PdfSource | null = null;
      try {
        const bytes = await readBytes(file);
        run.guard();
        const doc = await loadPdfDocument(bytes);
        run.guard();
        next = { name: file.name, size: file.size, bytes, pageCount: doc.getPageCount() };
        setSource(next);
        setPagesSpec("all");
      } catch (caught) {
        if (isRunCancelled(caught) || run.cancelled) return;
        setLoadError(pdfErrorMessage(caught));
      } finally {
        run.finish();
      }
      if (next) void extract(next, "all");
    },
    [extract],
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

  const stats = useMemo(() => {
    if (!result) return null;
    const totalChars = result.pages.reduce((sum, page) => sum + page.text.length, 0);
    const words = result.pages.reduce((sum, page) => sum + (page.text.match(/\S+/g)?.length ?? 0), 0);
    const empty = result.pages.filter((page) => page.text.trim().length === 0).length;
    return { pages: result.pages.length, chars: totalChars, words, empty };
  }, [result]);

  const resetSource = () => {
    extractRunRef.current?.cancel();
    tokenRef.current += 1;
    setSource(null);
    setResult(null);
    setError(null);
    setLoadError(null);
    setBusy(false);
  };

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
            title="Drop a PDF to pull out its text"
            hint=".pdf · up to 150 MB"
            icon={<FileText size={18} strokeWidth={2.2} aria-hidden="true" />}
            onSample={() => void loadSample()}
            sampleLabel="Try it with a text-based sample PDF"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            All For One Tool reads the selectable text layer — no scanning and no OCR. If nothing comes out, the PDF is probably a
            scan or photos.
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

  const txtName = `${safeStem(source.name, "document")}-text.txt`;

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(290px,0.75fr)]">
        <section className="panel flex min-h-[26rem] flex-col overflow-hidden" aria-label="Extracted text">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
            <div className="min-w-0">
              <p className="field-label">Text</p>
              <p className="mt-1 truncate font-mono text-[11.5px] text-paper-dim">
                {result ? `${stats?.words} words · ${stats?.chars} characters` : busy ? "Reading the text layer…" : "No text yet"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <CopyButton text={result?.combined ?? ""} label="Copy all" className="btn btn-secondary px-3 py-2 text-[12.5px]" />
              <button
                type="button"
                className="btn btn-primary px-3 py-2 text-[12.5px]"
                onClick={() => result && downloadText(result.combined, txtName)}
                disabled={!result}
              >
                <Download size={14} strokeWidth={2.2} aria-hidden="true" />
                Save .txt
              </button>
            </div>
          </div>

          {busy && !result ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
              <LoaderCircle size={24} className="animate-spin text-flame" aria-hidden="true" />
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-mute">
                Page {Math.min(progress.done + 1, progress.total)} of {progress.total}
              </p>
            </div>
          ) : result ? (
            <textarea
              readOnly
              value={result.combined}
              aria-label="Extracted text"
              spellCheck={false}
              className="min-h-[22rem] w-full flex-1 resize-y border-0 bg-transparent px-4 py-4 font-mono text-[12.5px] leading-relaxed text-paper outline-none"
            />
          ) : (
            <div className="flex flex-1 items-center justify-center px-6 py-16 text-center text-[13.5px] text-mute">
              {error ? "Extraction failed — see the message on the right." : "Press Extract to read the text layer."}
            </div>
          )}
        </section>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[3px] border border-rule bg-[#050807] text-paper-dim">
                  <FileText size={16} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-paper" title={source.name}>
                    {source.name}
                  </p>
                  <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                    {source.pageCount} {source.pageCount === 1 ? "page" : "pages"} · {formatBytes(source.size)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="rounded-[2px] p-1.5 text-mute transition hover:text-paper"
                onClick={resetSource}
                aria-label="Choose a different PDF"
                title="Choose a different PDF"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>

            <label htmlFor="pdf-text-pages" className="field-label mt-5 block">
              Pages
            </label>
            <input
              id="pdf-text-pages"
              type="text"
              value={pagesSpec}
              onChange={(event) => setPagesSpec(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !busy) void extract(source, pagesSpec);
              }}
              className="input-dark mt-2 font-mono"
              placeholder="all"
              spellCheck={false}
            />
            <p className="hint">
              <code>all</code>, or a range like <code>1-3, 5</code>. Press Enter to extract again.
            </p>

            <button
              type="button"
              className="btn btn-secondary mt-4 w-full"
              onClick={() => void extract(source, pagesSpec)}
              disabled={busy}
            >
              {busy ? (
                <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <FileText size={15} strokeWidth={2.2} aria-hidden="true" />
              )}
              {busy ? `Extracting ${progress.done} / ${progress.total}…` : "Extract text"}
            </button>

            {stats && (
              <dl className="mt-5 grid grid-cols-3 gap-2">
                {[
                  ["Pages", String(stats.pages)],
                  ["Words", stats.words.toLocaleString("en-US")],
                  ["Empty", String(stats.empty)],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-[3px] border border-rule-soft bg-ink px-3 py-2.5">
                    <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-mute">{label}</dt>
                    <dd className="mt-1 font-display text-[20px] font-bold leading-none tracking-[-0.03em] text-paper">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </section>

          {error && <Notice tone="error">{error}</Notice>}

          {result && stats && stats.empty === stats.pages && stats.pages > 0 && (
            <Notice tone="warn">
              <p className="font-medium">No selectable text found</p>
              <p className="mt-1 text-paper-dim">
                Pages {formatPageList(result.pages.map((page) => page.pageNumber))}{" "}
                {result.pages.length === 1 ? "has" : "have"} no text layer. This is usually a scanned document or a
                photo saved as PDF. All For One Tool has no OCR — try <span className="text-paper">PDF to images</span> instead.
              </p>
            </Notice>
          )}

          {result && stats && stats.empty > 0 && stats.empty < stats.pages && (
            <Notice tone="warn">
              <p className="font-medium">
                {stats.empty} of {stats.pages} {stats.pages === 1 ? "page has" : "pages have"} no text
              </p>
              <p className="mt-1 text-paper-dim">
                Those pages are probably images or scans. They are marked “(no selectable text)” in the output.
              </p>
            </Notice>
          )}

          <Notice tone="info">
            Text comes out in reading order, line by line. Multi-column layouts, tables and decorative lettering can
            come out jumbled — check the preview before you rely on it.
          </Notice>
        </aside>
      </div>
    </ToolFrame>
  );
}
