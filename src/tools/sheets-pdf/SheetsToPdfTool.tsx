import { useCallback, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { FileSpreadsheet, LoaderCircle, Printer, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { SAMPLE_CSV, SAMPLE_CSV_NAME } from "../../lib/sampleSheets";
import { readWorkbook, type LoadedWorkbook } from "../../lib/sheetIO";
import { formatCell, type SheetRow } from "../../lib/sheets";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("excel-to-pdf")!;
const MAX_BYTES = 40 * 1024 * 1024;
const MAX_ROWS = 1500;
const MAX_COLS = 30;

type Orientation = "portrait" | "landscape";
type Paper = "a4" | "letter";
type MarginKey = "narrow" | "normal" | "wide";

const MARGINS: Record<MarginKey, { mm: number; label: string }> = {
  narrow: { mm: 8, label: "Narrow · 8 mm" },
  normal: { mm: 14, label: "Normal · 14 mm" },
  wide: { mm: 22, label: "Wide · 22 mm" },
};

const PAPERS: Record<Paper, { label: string; width: number; height: number }> = {
  a4: { label: "A4", width: 210, height: 297 },
  letter: { label: "US Letter", width: 216, height: 279 },
};

interface Source {
  fileName: string;
  fileSize: number;
  kind: "xlsx" | "text";
  sheets: LoadedWorkbook["sheets"];
}

function tableFontSize(columns: number, print: boolean): string {
  if (print) {
    if (columns <= 5) return "9.5pt";
    if (columns <= 9) return "8pt";
    if (columns <= 14) return "7pt";
    return "6pt";
  }
  if (columns <= 5) return "13px";
  if (columns <= 9) return "11.5px";
  if (columns <= 14) return "10px";
  return "9px";
}

function SheetTable({
  rows,
  headerRow,
  fontSize,
  variant,
}: {
  rows: SheetRow[];
  headerRow: boolean;
  fontSize: string;
  variant: "preview" | "print";
}) {
  const hasHeader = headerRow && rows.length > 0;
  const head = hasHeader ? rows[0]! : [];
  const body = hasHeader ? rows.slice(1) : rows;
  const columns = rows.reduce((max, row) => Math.max(max, row.length), 0);

  const cellClass =
    variant === "preview"
      ? "break-words border border-[#b9b4a6] px-1.5 py-1 align-top leading-snug"
      : undefined;

  return (
    <table
      className={variant === "preview" ? "w-full table-fixed border-collapse text-left text-[#141715]" : undefined}
      style={
        variant === "preview"
          ? { fontSize }
          : { fontSize, width: "100%", tableLayout: "fixed", borderCollapse: "collapse" }
      }
    >
      {hasHeader && (
        <thead>
          <tr>
            {Array.from({ length: columns }, (_, index) => (
              <th
                key={index}
                className={variant === "preview" ? `${cellClass} bg-[#efebe1] font-semibold` : undefined}
                scope="col"
              >
                {formatCell(head[index])}
              </th>
            ))}
          </tr>
        </thead>
      )}
      <tbody>
        {body.map((row, rowIndex) => (
          <tr key={rowIndex}>
            {Array.from({ length: columns }, (_, columnIndex) => (
              <td key={columnIndex} className={cellClass}>
                {formatCell(row[columnIndex])}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function SheetsToPdfTool() {
  const [source, setSource] = useState<Source | null>(null);
  const [active, setActive] = useState(0);
  const [title, setTitle] = useState("");
  const [showTitle, setShowTitle] = useState(true);
  const [headerRow, setHeaderRow] = useState(true);
  const [paper, setPaper] = useState<Paper>("a4");
  const [orientation, setOrientation] = useState<Orientation>("landscape");
  const [marginKey, setMarginKey] = useState<MarginKey>("normal");
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadFile = useCallback(async (file: File) => {
    setLoadError(null);
    if (file.size > MAX_BYTES) {
      setLoadError("That spreadsheet is larger than 40 MB. Split it into smaller files first.");
      return;
    }
    const run = startToolRun(meta.slug, "reading the spreadsheet");
    setBusy(true);
    try {
      const bytes = await readBytes(file);
      run.guard();
      const workbook = await readWorkbook(file.name, bytes);
      run.guard();
      setSource({ fileName: file.name, fileSize: file.size, kind: workbook.kind, sheets: workbook.sheets });
      setActive(0);
      setTitle(safeStem(file.name, "Sheet"));
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setLoadError(
        caught instanceof Error && caught.message.length > 0
          ? caught.message
          : "Couldn't read that spreadsheet. Only .xlsx, .csv and .tsv files are supported.",
      );
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  }, []);

  const loadSample = async () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "preparing a sample spreadsheet");
    setSampleBusy(true);
    try {
      await loadFile(new File([SAMPLE_CSV], SAMPLE_CSV_NAME, { type: "text/csv", lastModified: Date.now() }));
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  const sheet = source?.sheets[Math.min(active, (source?.sheets.length ?? 1) - 1)];

  const layout = useMemo(() => {
    const rows = sheet?.rows ?? [];
    const columnCount = rows.reduce((max, row) => Math.max(max, row.length), 0);
    const clippedRows = rows.length > MAX_ROWS;
    const clippedCols = columnCount > MAX_COLS;
    const printed: SheetRow[] = rows.slice(0, MAX_ROWS).map((row) => row.slice(0, MAX_COLS));
    const dataRows = headerRow ? Math.max(0, printed.length - 1) : printed.length;
    return { rows, columnCount, clippedRows, clippedCols, printed, dataRows };
  }, [headerRow, sheet]);

  const hasContent = layout.printed.length > 0 && layout.columnCount > 0;
  const margin = MARGINS[marginKey];
  const trimmedTitle = title.trim();
  const pageRule = `@page { size: ${paper} ${orientation}; margin: ${margin.mm}mm; }`;
  const paperLandscape = orientation === "landscape";
  const previewMaxWidth = paperLandscape
    ? `${Math.round((PAPERS[paper].height / PAPERS[paper].width) * 760)}px`
    : "760px";

  const resetSource = () => {
    setSource(null);
    setLoadError(null);
  };

  if (!source || !sheet) {
    return (
      <ToolFrame meta={meta}>
        <div className="mx-auto max-w-2xl">
          <ToolDrop
            accept=".xlsx,.csv,.tsv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/tab-separated-values"
            onFiles={(files) => {
              const file = files[0];
              if (file) void loadFile(file);
            }}
            title="Drop a spreadsheet to print it as a clean PDF"
            hint=".xlsx · .csv · .tsv · up to 40 MB"
            icon={
              busy ? (
                <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
              ) : (
                <FileSpreadsheet size={18} strokeWidth={2.2} aria-hidden="true" />
              )
            }
            disabled={busy}
            onSample={() => void loadSample()}
            sampleLabel="Try it with a sample sales CSV"
            sampleBusy={sampleBusy || busy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            Each sheet becomes a clean printed table. All For One Tool opens your browser&apos;s print dialog — choose{" "}
            <span className="text-paper-dim">Save as PDF</span> as the destination. No upload, no account.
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
      <style>{pageRule}</style>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(300px,0.7fr)]">
        <section className="panel flex min-h-[28rem] flex-col overflow-hidden" aria-label="Print preview">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
            <div>
              <p className="field-label">Paper preview</p>
              <p className="mt-1 font-mono text-[11px] text-paper-dim">
                {PAPERS[paper].label} · {paperLandscape ? "landscape" : "portrait"} · {margin.mm} mm margin
              </p>
            </div>
            <span className="tag tag-mint">
              {layout.dataRows.toLocaleString("en-US")} {layout.dataRows === 1 ? "row" : "rows"} ·{" "}
              {Math.min(layout.columnCount, MAX_COLS)} {Math.min(layout.columnCount, MAX_COLS) === 1 ? "col" : "cols"}
            </span>
          </div>

          <div className="flex-1 overflow-auto bg-[#070a09] p-3 sm:p-5">
            <div
              className="mx-auto w-full rounded-[2px] bg-white p-5 text-[#141715] shadow-[0_22px_50px_-24px_rgba(0,0,0,0.95)] sm:p-7"
              style={{ maxWidth: previewMaxWidth }}
            >
              {showTitle && trimmedTitle.length > 0 && (
                <h2 className="mb-3 font-sans text-[17px] font-bold tracking-[-0.01em] text-[#141715]">
                  {trimmedTitle}
                </h2>
              )}
              {hasContent ? (
                <SheetTable
                  rows={layout.printed}
                  headerRow={headerRow}
                  fontSize={tableFontSize(Math.min(layout.columnCount, MAX_COLS), false)}
                  variant="preview"
                />
              ) : (
                <p className="py-10 text-center text-[13px] text-[#6b6f6a]">This sheet is empty.</p>
              )}
            </div>
          </div>
        </section>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[3px] border border-rule bg-[#050807] text-paper-dim">
                  <FileSpreadsheet size={16} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-paper" title={source.fileName}>
                    {source.fileName}
                  </p>
                  <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                    {source.kind === "xlsx" ? "Excel workbook" : "Delimited text"} · {formatBytes(source.fileSize)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="rounded-[2px] p-1.5 text-mute transition hover:text-paper"
                onClick={resetSource}
                aria-label="Choose a different spreadsheet"
                title="Choose a different spreadsheet"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>

            {source.sheets.length > 1 && (
              <div className="mt-4">
                <p className="field-label">Sheet</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {source.sheets.map((item, index) => (
                    <button
                      key={`${item.name}-${index}`}
                      type="button"
                      className="chip"
                      aria-pressed={index === active}
                      onClick={() => setActive(index)}
                    >
                      {item.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <p className="field-label">Orientation</p>
                <div className="seg mt-2 grid-cols-2" role="group" aria-label="Orientation">
                  <button
                    type="button"
                    className="seg-btn"
                    aria-pressed={orientation === "portrait"}
                    onClick={() => setOrientation("portrait")}
                  >
                    Portrait
                  </button>
                  <button
                    type="button"
                    className="seg-btn"
                    aria-pressed={orientation === "landscape"}
                    onClick={() => setOrientation("landscape")}
                  >
                    Landscape
                  </button>
                </div>
              </div>
              <div>
                <p className="field-label">Paper</p>
                <div className="seg mt-2 grid-cols-2" role="group" aria-label="Paper size">
                  <button type="button" className="seg-btn" aria-pressed={paper === "a4"} onClick={() => setPaper("a4")}>
                    A4
                  </button>
                  <button
                    type="button"
                    className="seg-btn"
                    aria-pressed={paper === "letter"}
                    onClick={() => setPaper("letter")}
                  >
                    Letter
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="s2p-margin" className="text-[12px] text-paper-dim">
                  Margin
                </label>
                <select
                  id="s2p-margin"
                  className="select-dark mt-1.5"
                  value={marginKey}
                  onChange={(event) => setMarginKey(event.target.value as MarginKey)}
                >
                  {(Object.keys(MARGINS) as MarginKey[]).map((key) => (
                    <option key={key} value={key}>
                      {MARGINS[key].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="s2p-title" className="text-[12px] text-paper-dim">
                  Sheet heading
                </label>
                <input
                  id="s2p-title"
                  type="text"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  maxLength={90}
                  className="input-dark mt-1.5"
                  placeholder="Optional heading"
                />
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-2.5">
              <label className="flex items-center gap-2 text-[13px] text-paper-dim">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={showTitle}
                  onChange={(event) => setShowTitle(event.target.checked)}
                />
                Print the heading above the table
              </label>
              <label className="flex items-center gap-2 text-[13px] text-paper-dim">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={headerRow}
                  onChange={(event) => setHeaderRow(event.target.checked)}
                />
                First row is a header (repeats on every page)
              </label>
            </div>
          </section>

          <section className="panel p-4 sm:p-5">
            <button type="button" className="btn btn-primary w-full" onClick={() => window.print()} disabled={!hasContent}>
              <Printer size={16} strokeWidth={2.3} aria-hidden="true" />
              Print / Save as PDF
            </button>
            <p className="hint text-center">
              In the print dialog pick <span className="text-paper-dim">Save as PDF</span> as the destination. Keep
              margins on Default so the page setup above is used.
            </p>
          </section>

          {(layout.clippedRows || layout.clippedCols) && (
            <Notice tone="warn">
              <p className="font-medium">Only the top-left window prints</p>
              <p className="mt-1 text-paper-dim">
                This sheet has {layout.rows.length.toLocaleString("en-US")} rows and {layout.columnCount} columns. The
                printout is capped at {MAX_ROWS.toLocaleString("en-US")} rows × {MAX_COLS} columns so the browser stays
                responsive — split the file for the rest.
              </p>
            </Notice>
          )}

          {!hasContent && (
            <Notice tone="warn">
              <p className="font-medium">This sheet is empty</p>
              <p className="mt-1 text-paper-dim">Pick another sheet or load a different file.</p>
            </Notice>
          )}

          <Notice tone="info">
            The preview mirrors the printed page: fixed-width columns wrap long cells, the header row repeats across
            pages and text is always black on white. Formulas arrive as the values your spreadsheet saved.
          </Notice>
        </aside>
      </div>

      {createPortal(
        <div className="print-sheet" aria-hidden="true">
          {showTitle && trimmedTitle.length > 0 && <h2>{trimmedTitle}</h2>}
          {hasContent && (
            <SheetTable
              rows={layout.printed}
              headerRow={headerRow}
              fontSize={tableFontSize(Math.min(layout.columnCount, MAX_COLS), true)}
              variant="print"
            />
          )}
        </div>,
        document.body,
      )}
    </ToolFrame>
  );
}
