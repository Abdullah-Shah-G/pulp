import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, FileSpreadsheet, LoaderCircle, RotateCcw, Table2, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadBlob, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { loadPdfDocument, pdfErrorMessage } from "../../lib/pdf";
import { closePdfDocument, openPdfDocument, pdfJsErrorMessage } from "../../lib/pdfjs";
import { itemsToTable, toPositionedText } from "../../lib/pdfText";
import { formatPageList, parseRangeList } from "../../lib/ranges";
import { createSamplePdf } from "../../lib/samplePdf";
import { writeWorkbook } from "../../lib/sheetIO";
import { isRunCancelled, startToolRun, type ToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("pdf-to-excel")!;
const MAX_BYTES = 150 * 1024 * 1024;
const PREVIEW_ROWS = 60;
const PREVIEW_COLS = 14;

interface PdfSource {
  name: string;
  size: number;
  bytes: Uint8Array;
  pageCount: number;
}

interface PageTable {
  pageNumber: number;
  rows: string[][];
  columnCount: number;
}

function dropSingleCellRows(rows: string[][]): string[][] {
  if (rows.length === 0) return rows;
  const widest = rows.reduce((max, row) => Math.max(max, row.length), 0);
  if (widest < 2) return rows;
  const kept = rows.filter((row) => row.filter((cell) => cell.trim().length > 0).length > 1);
  return kept.length > 0 ? kept : rows;
}

export default function PdfToExcelTool() {
  const [source, setSource] = useState<PdfSource | null>(null);
  const [pagesSpec, setPagesSpec] = useState("all");
  const [dropStrayLines, setDropStrayLines] = useState(true);
  const [mode, setMode] = useState<"sheets" | "single">("sheets");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [sampleBusy, setSampleBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tables, setTables] = useState<PageTable[] | null>(null);
  const [previewPage, setPreviewPage] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [savedName, setSavedName] = useState<string | null>(null);
  const tokenRef = useRef(0);
  const extractRunRef = useRef<ToolRun | null>(null);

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
    extractRunRef.current?.cancel();
    const token = ++tokenRef.current;
    const job = startToolRun(meta.slug, "reading PDF tables");
    extractRunRef.current = job;
    setBusy(true);
    setError(null);
    setExportError(null);
    setSavedName(null);
    setTables(null);
    setProgress({ done: 0, total: pages.length });
    let doc: Awaited<ReturnType<typeof openPdfDocument>> | null = null;
    try {
      doc = await openPdfDocument(current.bytes, job);
      const collected: PageTable[] = [];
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
        const table = itemsToTable(items);
        collected.push({ pageNumber, rows: table.rows, columnCount: table.columnCount });
        if (token !== tokenRef.current) return;
        setProgress({ done: index + 1, total: pages.length });
      }
      setTables(collected);
      // Open on the most table-like page (widest row count) rather than a title page.
      const widest = collected
        .filter((page) => page.rows.length > 0)
        .reduce<PageTable | null>((top, page) => (!top || page.columnCount > top.columnCount ? page : top), null);
      setPreviewPage(widest?.pageNumber ?? collected[0]?.pageNumber ?? null);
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
      setTables(null);
      setSavedName(null);
      setExportError(null);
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

  const processed = useMemo(() => {
    if (!tables) return null;
    const pages = tables.map((page) => {
      const rows = dropStrayLines ? dropSingleCellRows(page.rows) : page.rows;
      const columnCount = rows.reduce((max, row) => Math.max(max, row.length), 0);
      return { pageNumber: page.pageNumber, rows, columnCount };
    });
    const filled = pages.filter((page) => page.rows.length > 0);
    const rowCount = filled.reduce((sum, page) => sum + page.rows.length, 0);
    const maxColumns = filled.reduce((max, page) => Math.max(max, page.columnCount), 0);
    return { pages, filled, rowCount, maxColumns };
  }, [dropStrayLines, tables]);

  const activePreview = useMemo(() => {
    if (!processed) return null;
    return processed.pages.find((page) => page.pageNumber === previewPage) ?? processed.pages[0] ?? null;
  }, [previewPage, processed]);

  const buildWorkbook = useCallback((): Promise<Blob> | null => {
    if (!source || !processed || processed.rowCount === 0) return null;
    const sheets =
      mode === "sheets"
        ? processed.filled.map((page) => ({ name: `Page ${page.pageNumber}`, rows: page.rows }))
        : [
            {
              name: "Tables",
              rows:
                processed.filled.length > 1
                  ? processed.filled.flatMap((page) => [[`Page ${page.pageNumber}`], ...page.rows])
                  : (processed.filled[0]?.rows ?? []),
            },
          ];
    return writeWorkbook(sheets, { headerRow: true });
  }, [mode, processed, source]);

  const download = async () => {
    if (!source || exporting) return;
    const run = startToolRun(meta.slug, "building the Excel workbook");
    setExporting(true);
    setExportError(null);
    setSavedName(null);
    try {
      const pending = buildWorkbook();
      if (!pending) throw new Error("There are no rows to save yet.");
      const blob = await pending;
      run.guard();
      const name = `${safeStem(source.name, "document")}-tables.xlsx`;
      downloadBlob(blob, name);
      setSavedName(name);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setExportError(caught instanceof Error ? caught.message : "Couldn't build the workbook.");
    } finally {
      run.finish();
      if (!run.cancelled) setExporting(false);
    }
  };

  const saveAgain = async () => {
    const run = startToolRun(meta.slug, "building the Excel workbook");
    try {
      const pending = buildWorkbook();
      if (!pending) return;
      const blob = await pending;
      run.guard();
      downloadBlob(blob, outName);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setExportError(caught instanceof Error ? caught.message : "Couldn't build the workbook.");
    } finally {
      run.finish();
    }
  };

  const resetSource = () => {
    extractRunRef.current?.cancel();
    tokenRef.current += 1;
    setSource(null);
    setTables(null);
    setError(null);
    setLoadError(null);
    setExportError(null);
    setSavedName(null);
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
            title="Drop a PDF to rebuild its tables as a spreadsheet"
            hint=".pdf · text-based tables · up to 150 MB"
            icon={<Table2 size={18} strokeWidth={2.2} aria-hidden="true" />}
            onSample={() => void loadSample()}
            sampleLabel="Try it with a sample PDF containing a table"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            All For One Tool reads the PDF&apos;s text layer and lines the fragments up into rows and columns. There is no OCR: scans
            and photos stay empty. Always check the preview before relying on a table.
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

  const outName = `${safeStem(source.name, "document")}-tables.xlsx`;
  const previewRows = activePreview ? activePreview.rows.slice(0, PREVIEW_ROWS) : [];
  const previewColumns = activePreview
    ? Math.max(1, Math.min(PREVIEW_COLS, activePreview.columnCount || 1))
    : 1;
  const previewClipped =
    activePreview !== null && (activePreview.rows.length > PREVIEW_ROWS || activePreview.columnCount > PREVIEW_COLS);

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(300px,0.75fr)]">
        <section className="panel flex min-h-[28rem] flex-col overflow-hidden" aria-label="Rebuilt table preview">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
            <div className="min-w-0">
              <p className="field-label">Table preview</p>
              <p className="mt-1 truncate font-mono text-[11.5px] text-paper-dim">
                {processed
                  ? `${processed.filled.length} of ${processed.pages.length} pages with rows · ${processed.rowCount} rows · up to ${processed.maxColumns} columns`
                  : busy
                    ? "Reading the text layer…"
                    : "No table yet"}
              </p>
            </div>
            {processed && processed.filled.length > 1 && (
              <div className="flex max-w-full flex-wrap gap-1.5">
                {processed.filled.map((page) => (
                  <button
                    key={page.pageNumber}
                    type="button"
                    className="chip"
                    aria-pressed={previewPage === page.pageNumber}
                    onClick={() => setPreviewPage(page.pageNumber)}
                  >
                    Page {page.pageNumber}
                  </button>
                ))}
              </div>
            )}
          </div>

          {busy && !tables ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
              <LoaderCircle size={24} className="animate-spin text-flame" aria-hidden="true" />
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-mute">
                Page {Math.min(progress.done + 1, progress.total)} of {progress.total}
              </p>
            </div>
          ) : activePreview && activePreview.rows.length > 0 ? (
            <>
              <div className="flex-1 overflow-auto bg-[#070a09] p-3 sm:p-5">
                <div className="mx-auto max-w-[900px] overflow-x-auto rounded-[2px] bg-white p-4 text-[#141715] shadow-[0_22px_50px_-24px_rgba(0,0,0,0.95)] sm:p-6">
                  <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.14em] text-[#6b6f6a]">
                    Page {activePreview.pageNumber} · {activePreview.rows.length}{" "}
                    {activePreview.rows.length === 1 ? "row" : "rows"}
                    {activePreview.columnCount > 0 ? ` · ${activePreview.columnCount} columns` : ""}
                  </p>
                  <table className="w-full border-collapse text-left text-[12px] leading-snug">
                    <tbody>
                      {previewRows.map((row, rowIndex) => (
                        <tr key={rowIndex} className={rowIndex === 0 ? "bg-[#efebe1] font-semibold" : undefined}>
                          {Array.from({ length: previewColumns }, (_, columnIndex) => (
                            <td
                              key={columnIndex}
                              className="break-words border border-[#b9b4a6] px-2 py-1 align-top"
                            >
                              {row[columnIndex] ?? ""}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              {previewClipped && (
                <p className="border-t border-rule-soft px-4 py-2.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                  Preview shows the first {PREVIEW_ROWS} rows × {PREVIEW_COLS} columns · the .xlsx gets every extracted row
                </p>
              )}
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center px-6 py-16 text-center text-[13.5px] text-mute">
              {busy
                ? "Extracting…"
                : error
                  ? "Extraction failed — see the message on the right."
                  : processed
                    ? "No table-like text turned up on those pages."
                    : "Choose Extract to rebuild the tables."}
            </div>
          )}
        </section>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[3px] border border-rule bg-[#050807] text-paper-dim">
                  <Table2 size={16} aria-hidden="true" />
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

            <label htmlFor="p2x-pages" className="field-label mt-5 block">
              Pages to read
            </label>
            <input
              id="p2x-pages"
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
              <code>all</code>, or a range like <code>1-3, 5</code>. Press Enter to read again.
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
                <RotateCcw size={15} strokeWidth={2.2} aria-hidden="true" />
              )}
              {busy ? `Reading ${progress.done} / ${progress.total}…` : "Extract tables again"}
            </button>

            <div className="mt-5">
              <p className="field-label">Workbook layout</p>
              <div className="seg mt-2 grid-cols-2" role="group" aria-label="Workbook layout">
                <button
                  type="button"
                  className="seg-btn"
                  aria-pressed={mode === "sheets"}
                  onClick={() => setMode("sheets")}
                >
                  Sheet per page
                </button>
                <button
                  type="button"
                  className="seg-btn"
                  aria-pressed={mode === "single"}
                  onClick={() => setMode("single")}
                >
                  One sheet
                </button>
              </div>
              <p className="hint">
                {mode === "sheets"
                  ? "Every page with text becomes its own sheet, named Page 1, Page 2…"
                  : "All pages stack into one sheet, with a Page N label between them when there is more than one."}
              </p>
            </div>

            <label className="mt-4 flex items-start gap-2 text-[13px] text-paper-dim">
              <input
                type="checkbox"
                className="checkbox mt-0.5"
                checked={dropStrayLines}
                onChange={(event) => setDropStrayLines(event.target.checked)}
              />
              <span>
                Drop single-cell lines (titles, captions)
                <span className="block font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                  Applied when the table has two or more columns
                </span>
              </span>
            </label>
          </section>

          <section className="panel p-4 sm:p-5">
            <button
              type="button"
              className="btn btn-primary w-full"
              onClick={() => void download()}
              disabled={busy || exporting || !processed || processed.rowCount === 0}
            >
              {exporting ? (
                <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <FileSpreadsheet size={16} strokeWidth={2.2} aria-hidden="true" />
              )}
              {exporting ? "Building the .xlsx…" : "Save as .xlsx"}
            </button>
            <p className="hint text-center">
              {processed && processed.rowCount > 0
                ? `${processed.rowCount.toLocaleString("en-US")} rows · header row bold · column widths fitted`
                : "Rows appear here once a table has been extracted."}
            </p>
            {savedName && (
              <Notice tone="success" className="mt-4">
                <p className="break-all font-medium">
                  Saved <span className="font-mono text-[12px]">{savedName}</span>
                </p>
                <button
                  type="button"
                  className="btn btn-secondary mt-3 px-3 py-2 text-[12.5px]"
                  onClick={() => void saveAgain()}
                >
                  <Download size={14} aria-hidden="true" />
                  Save again
                </button>
              </Notice>
            )}
            {exportError && (
              <Notice tone="error" className="mt-4">
                {exportError}
              </Notice>
            )}
          </section>

          {error && <Notice tone="error">{error}</Notice>}

          {processed && processed.filled.length === 0 && !busy && (
            <Notice tone="warn">
              <p className="font-medium">No text-based tables found</p>
              <p className="mt-1 text-paper-dim">
                {processed.pages.length === 1
                  ? "That page has"
                  : `Pages ${formatPageList(processed.pages.map((page) => page.pageNumber))} have`}{" "}
                no selectable text, or the text is not arranged in rows and columns. Scanned PDFs need OCR; try{" "}
                <span className="text-paper">PDF to images</span> or <span className="text-paper">PDF to text</span>.
              </p>
            </Notice>
          )}

          {processed && processed.filled.length > 0 && processed.filled.length < processed.pages.length && (
            <Notice tone="warn">
              <p className="font-medium">
                {processed.pages.length - processed.filled.length} of {processed.pages.length} pages had no rows
              </p>
              <p className="mt-1 text-paper-dim">
                Those are probably images, scans or blank pages. They are left out of the workbook.
              </p>
            </Notice>
          )}

          <Notice tone="info">
            <p className="font-medium">Careful beta</p>
            <p className="mt-1 text-paper-dim">
              Tables are rebuilt from text positions, not from the PDF&apos;s internal structure. Neatly aligned tables
              come out well; merged cells, multi-line cells, rotated text and decorative layouts may shift or merge.
              Numbers stay as text unless you clean them up in Excel. Check the preview first.
            </p>
          </Notice>
        </aside>
      </div>
    </ToolFrame>
  );
}
