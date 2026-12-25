import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Download, FileSpreadsheet, Filter, LoaderCircle, Replace, SlidersHorizontal, Sparkles, Table2, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import {
  dedupeRows,
  dropColumns,
  dropEmptyRows,
  filterRows,
  parseCsvTable,
  replaceInCells,
  sortRows,
  tableToCsv,
  toTypedSheet,
  trimCells,
  type CsvTable,
  type SortDirection,
} from "../../lib/csvTools";
import { decodeText, downloadBlob, downloadText, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { writeWorkbook } from "../../lib/sheetIO";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("csv-viewer")!;
const MAX_BYTES = 30 * 1024 * 1024;
const MAX_ROWS = 100_000;
const PAGE_SIZE = 50;
const ACCEPT = ".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain";

type DelimiterChoice = "auto" | "," | ";" | "\t";

interface Source {
  name: string;
  size: number;
  bytes: Uint8Array;
  text: string;
}

const SAMPLE_CSV = `Name,Region,Units,Revenue,Notes
Ada Lovelace,North,120,4800,Trail camera order
Grace Hopper,South,95,3800,
Alan Turing,East,140,5600,Rush delivery
Katherine Johnson,West,110,4400,
Ada Lovelace,North,120,4800,Trail camera order
  Margaret Hamilton ,North,88, 3520 ,  spare batteries  
Barbara Liskov,East,,4100,backorder
`;

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong while reading this file.";
}

export default function CsvTool() {
  const [source, setSource] = useState<Source | null>(null);
  const [delimiterChoice, setDelimiterChoice] = useState<DelimiterChoice>("auto");
  const [encoding, setEncoding] = useState<"utf-8" | "utf-16le" | "windows-1252">("utf-8");
  const [useHeader, setUseHeader] = useState(true);
  const [coerce, setCoerce] = useState(true);
  const [trimEnabled, setTrimEnabled] = useState(false);
  const [collapseSpaces, setCollapseSpaces] = useState(false);
  const [dropEmpty, setDropEmpty] = useState(false);
  const [dedupe, setDedupe] = useState(false);
  const [dropCols, setDropCols] = useState<number[]>([]);
  const [sortColumn, setSortColumn] = useState<number | "none">("none");
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");
  const [filterText, setFilterText] = useState("");
  const [filterColumn, setFilterColumn] = useState<number | "any">("any");
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [replaceCase, setReplaceCase] = useState(false);
  const [replaceWhole, setReplaceWhole] = useState(false);
  const [page, setPage] = useState(0);
  const [exportDelimiter, setExportDelimiter] = useState<"," | ";" | "\t">(",");
  const [lineEnding, setLineEnding] = useState<"\n" | "\r\n">("\n");
  const [includeHeader, setIncludeHeader] = useState(true);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const exportUrlRef = useRef<string | null>(null);

  const revokeExport = useCallback(() => {
    if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current);
    exportUrlRef.current = null;
  }, []);

  useEffect(
    () => () => {
      if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current);
    },
    [],
  );

  const clearSaved = useCallback(() => {
    revokeExport();
    setSaved(null);
    setError(null);
  }, [revokeExport]);

  const loadText = useCallback(
    async (file: File) => {
      const run = startToolRun(meta.slug, "reading a table");
      setBusy(true);
      setLoadError(null);
      clearSaved();
      try {
        if (file.size > MAX_BYTES) throw new Error("That file is larger than 30 MB. Split it first, then clean each part.");
        const bytes = await readBytes(file);
        run.guard();
        // Decode on demand: utf-8 is the default, UTF-16LE handles Excel's BOM output, windows-1252 maps single bytes for legacy Excel CSVs.
        const text =
          encoding === "utf-8"
            ? decodeText(bytes)
            : encoding === "utf-16le"
              ? new TextDecoder("utf-16le").decode(bytes)
              : new TextDecoder("windows-1252").decode(bytes);
        run.guard();
        setSource({ name: file.name, size: file.size, bytes, text });
        setDelimiterChoice("auto");
        setUseHeader(true);
        setTrimEnabled(false);
        setCollapseSpaces(false);
        setDropEmpty(false);
        setDedupe(false);
        setDropCols([]);
        setSortColumn("none");
        setFilterText("");
        setFilterColumn("any");
        setFindText("");
        setReplaceText("");
        setPage(0);
        setExportDelimiter(",");
        setLineEnding("\n");
        setIncludeHeader(true);
      } catch (caught) {
        if (isRunCancelled(caught) || run.cancelled) return;
        setLoadError(errorMessage(caught));
      } finally {
        run.finish();
        if (!run.cancelled) setBusy(false);
      }
    },
    [clearSaved, encoding],
  );

  const loadSample = async () => {
    if (sampleBusy || busy) return;
    const run = startToolRun(meta.slug, "preparing a sample CSV");
    setSampleBusy(true);
    setLoadError(null);
    try {
      const bytes = new TextEncoder().encode(SAMPLE_CSV);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const file = new File([copy], "allforone-sample-sales.csv", { type: "text/csv", lastModified: Date.now() });
      run.guard();
      run.finish();
      await loadText(file);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setLoadError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  const parsed: CsvTable | null = useMemo(() => {
    if (!source) return null;
    try {
      const delimiter = delimiterChoice === "auto" ? undefined : delimiterChoice;
      return parseCsvTable(source.text, { useHeader, delimiter });
    } catch (caught) {
      return { headers: [], rows: [], delimiter: ",", notes: [errorMessage(caught)] };
    }
  }, [delimiterChoice, source, useHeader]);

  const working = useMemo(() => {
    if (!parsed) return null;
    const original = parsed.rows.slice(0, MAX_ROWS);
    let rows = original.map((row) => row.slice());
    if (trimEnabled) rows = trimCells(rows, collapseSpaces);
    if (dropEmpty) rows = dropEmptyRows(rows);
    let removed = 0;
    if (dedupe) {
      const result = dedupeRows(rows);
      rows = result.rows;
      removed = result.removed;
    }
    const narrow = dropCols.length > 0 ? dropColumns(parsed.headers, rows, dropCols) : { headers: parsed.headers.slice(), rows };
    rows = narrow.rows;
    const headers = narrow.headers;
    if (sortColumn !== "none" && sortColumn < parsed.headers.length) {
      // Sorting happens on the full parsed table column indexes; when columns were dropped, map to the kept index.
      const kept = parsed.headers.map((_, index) => index).filter((index) => !dropCols.includes(index));
      const at = kept.indexOf(sortColumn);
      if (at >= 0) rows = sortRows(rows, at, sortDirection);
    }
    let replacements = 0;
    if (findText.length > 0) {
      const result = replaceInCells(rows, findText, replaceText, { matchCase: replaceCase, wholeCell: replaceWhole });
      rows = result.rows;
      replacements = result.replacements;
    }
    const beforeFilter = rows.length;
    rows = filterRows(rows, { contains: filterText, column: filterColumn === "any" ? "any" : Math.max(0, parsed.headers.map((_, index) => index).filter((index) => !dropCols.includes(index)).indexOf(filterColumn)) });
    return { headers, rows, removed, replacements, hiddenByFilter: beforeFilter - rows.length };
  }, [collapseSpaces, dedupe, dropCols, dropEmpty, filterColumn, filterText, findText, parsed, replaceCase, replaceText, replaceWhole, sortColumn, sortDirection, trimEnabled]);

  const totalPages = working ? Math.max(1, Math.ceil(working.rows.length / PAGE_SIZE)) : 1;
  const safePage = Math.min(page, totalPages - 1);
  const visible = working ? working.rows.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE) : [];
  const changed = Boolean(
    parsed &&
      working &&
      (trimEnabled || dropEmpty || dedupe || dropCols.length > 0 || sortColumn !== "none" || findText.length > 0 || filterText.length > 0),
  );

  const resetTransforms = () => {
    setTrimEnabled(false);
    setCollapseSpaces(false);
    setDropEmpty(false);
    setDedupe(false);
    setDropCols([]);
    setSortColumn("none");
    setFilterText("");
    setFilterColumn("any");
    setFindText("");
    setReplaceText("");
    setPage(0);
    clearSaved();
  };

  const resetSource = () => {
    revokeExport();
    setSaved(null);
    setError(null);
    setSource(null);
    setLoadError(null);
    setPage(0);
  };

  const exportCsv = () => {
    if (!source || !parsed || !working || exporting) return;
    clearSaved();
    const csv = tableToCsv(working.headers, working.rows, exportDelimiter, includeHeader, lineEnding);
    const name = `${safeStem(source.name, "table")}-cleaned.${exportDelimiter === "\t" ? "tsv" : "csv"}`;
    downloadText(csv, name);
    setSaved(name);
  };

  const exportXlsx = async () => {
    if (!source || !parsed || !working || exporting) return;
    const run = startToolRun(meta.slug, "writing an Excel workbook");
    setExporting(true);
    setError(null);
    clearSaved();
    try {
      const sheetRows = toTypedSheet(working.headers, working.rows, includeHeader);
      const blob = await writeWorkbook([{ name: "Cleaned data", rows: sheetRows }], { headerRow: includeHeader });
      run.guard();
      const name = `${safeStem(source.name, "table")}-cleaned.xlsx`;
      downloadBlob(blob, name);
      setSaved(name);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setExporting(false);
    }
  };

  const toggleDropColumn = (index: number) => {
    clearSaved();
    setDropCols((current) => (current.includes(index) ? current.filter((value) => value !== index) : [...current, index]));
  };

  if (!source) {
    return (
      <ToolFrame meta={meta}>
        <div className="mx-auto max-w-2xl">
          <ToolDrop
            accept={ACCEPT}
            onFiles={(files) => {
              const file = files[0];
              if (file) void loadText(file);
            }}
            title="Drop a CSV or TSV file to view and clean it"
            hint=".csv · .tsv · .txt · up to 30 MB · stays on this device"
            icon={busy || sampleBusy ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <Table2 size={18} aria-hidden="true" />}
            disabled={busy || sampleBusy}
            onSample={() => void loadSample()}
            sampleLabel="Try it with a messy sample CSV"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            A table preview with sorting, filtering, find &amp; replace, trimming, blank-row and duplicate removal, column
            dropping, and CSV/TSV/XLSX export. Nothing is uploaded.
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

  const width = parsed?.headers.length ?? 0;
  const allColumnsDropped = parsed !== null && parsed.headers.length > 0 && parsed.headers.every((_, index) => dropCols.includes(index));

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(310px,0.88fr)]">
        <div className="flex flex-col gap-4">
          <section className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[3px] border border-rule bg-[#050807] text-paper-dim">
                <FileSpreadsheet size={16} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-semibold text-paper" title={source.name}>
                  {source.name}
                </p>
                <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {parsed?.rows.length ?? 0} rows · {width} {width === 1 ? "column" : "columns"} · {formatBytes(source.size)}
                </p>
              </div>
            </div>
            <button type="button" className="btn btn-ghost shrink-0 px-2.5 py-1.5 text-[12px]" onClick={resetSource} disabled={busy || exporting}>
              <X size={13} aria-hidden="true" /> Different CSV
            </button>
          </section>

          <section className="panel overflow-hidden" aria-label="Table preview">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-2.5">
              <p className="field-label">Preview</p>
              <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-mute" data-testid="csv-counts">
                {working ? `${working.rows.length} ${working.rows.length === 1 ? "row" : "rows"} shown` : ""}
                {working && working.hiddenByFilter > 0 ? ` · ${working.hiddenByFilter} filtered out` : ""}
                {working && working.removed > 0 ? ` · ${working.removed} duplicates removed` : ""}
                {working && working.replacements > 0 ? ` · ${working.replacements} replacements` : ""}
              </span>
            </div>

            {parsed && parsed.notes.length > 0 && (
              <div className="border-b border-rule-soft px-4 py-2.5">
                {parsed.notes.map((note) => (
                  <p key={note} className="text-[11.5px] leading-relaxed text-amber">
                    {note}
                  </p>
                ))}
              </div>
            )}

            <div className="max-h-[30rem] overflow-auto">
              {allColumnsDropped ? (
                <p className="px-4 py-10 text-center text-[12.5px] text-amber">Every column is dropped — re-enable at least one in the column list.</p>
              ) : (
                <table className="w-full border-collapse text-left text-[12px]" data-testid="csv-table">
                  <thead className="sticky top-0 z-10 bg-[#0a0e0d]">
                    <tr>
                      <th className="border-b border-rule px-2.5 py-2 font-mono text-[9.5px] font-medium uppercase tracking-[0.1em] text-mute">#</th>
                      {working?.headers.map((header, index) => {
                        const originalIndex = parsed ? parsed.headers.map((_, i) => i).filter((i) => !dropCols.includes(i))[index] ?? index : index;
                        const sorted = sortColumn === originalIndex;
                        return (
                          <th key={`${header}-${index}`} className="whitespace-nowrap border-b border-rule px-2.5 py-2 font-semibold text-paper">
                            <button
                              type="button"
                              className="inline-flex items-center gap-1 hover:text-mint"
                              onClick={() => {
                                clearSaved();
                                if (sortColumn !== originalIndex) {
                                  setSortColumn(originalIndex);
                                  setSortDirection("asc");
                                } else {
                                  setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
                                }
                              }}
                              title={`Sort by ${header}`}
                            >
                              {header}
                              {sorted ? sortDirection === "asc" ? <ArrowUp size={11} aria-hidden="true" /> : <ArrowDown size={11} aria-hidden="true" /> : null}
                            </button>
                            {dropCols.includes(originalIndex) && <span className="ml-1 font-mono text-[9px] uppercase text-amber">dropped</span>}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((row, rowIndex) => (
                      <tr key={safePage * PAGE_SIZE + rowIndex} className="odd:bg-ink-2/25">
                        <td className="border-b border-rule-soft px-2.5 py-1.5 font-mono text-[10px] tabular-nums text-mute">{safePage * PAGE_SIZE + rowIndex + 1}</td>
                        {row.map((cell, cellIndex) => (
                          <td key={cellIndex} className="max-w-[16rem] truncate border-b border-rule-soft px-2.5 py-1.5 text-paper-dim" title={cell}>
                            {cell === "" ? <span className="text-mute/60">—</span> : cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                    {visible.length === 0 && !allColumnsDropped && (
                      <tr>
                        <td colSpan={(working?.headers.length ?? 0) + 1} className="px-4 py-10 text-center text-[12.5px] text-mute" data-testid="csv-no-rows">
                          No rows match the current filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule-soft px-4 py-2.5">
              <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                {working ? `Rows ${working.rows.length === 0 ? 0 : safePage * PAGE_SIZE + 1}–${Math.min(working.rows.length, (safePage + 1) * PAGE_SIZE)} of ${working.rows.length}` : ""}
                {parsed && parsed.rows.length > MAX_ROWS ? ` · first ${MAX_ROWS.toLocaleString("en-GB")} rows are processed` : ""}
              </span>
              <div className="flex items-center gap-1.5">
                <button type="button" className="btn btn-ghost px-2.5 py-1 text-[11.5px]" onClick={() => setPage((current) => Math.max(0, current - 1))} disabled={safePage === 0}>
                  Previous
                </button>
                <span className="font-mono text-[10.5px] tabular-nums text-mute" data-testid="csv-page">
                  Page {safePage + 1} / {totalPages}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost px-2.5 py-1 text-[11.5px]"
                  onClick={() => setPage((current) => Math.min(totalPages - 1, current + 1))}
                  disabled={safePage >= totalPages - 1}
                >
                  Next
                </button>
              </div>
            </div>
          </section>

          <Notice tone="info">
            <p className="font-medium">How the preview works</p>
            <p className="mt-1 text-paper-dim">
              The file is parsed on this device with the same quoted-field parser used by the spreadsheet tools (quoted commas,
              escaped quotes and newlines inside quotes are handled). The preview pages through {PAGE_SIZE} rows at a time so
              large files stay responsive. Changes are applied in a fixed order: trim, drop blank rows, remove duplicates, drop
              columns, sort, find &amp; replace, then filter. Exports contain exactly the rows shown after filtering.
            </p>
          </Notice>
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="Clean and export">
            <div className="flex items-center gap-2">
              <SlidersHorizontal size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Parse &amp; clean</p>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="csv-encoding" className="field-label">
                  Text encoding
                </label>
                <select
                  id="csv-encoding"
                  value={encoding}
                  onChange={(event) => setEncoding(event.currentTarget.value as typeof encoding)}
                  className="input-dark mt-1.5 w-full text-[12.5px]"
                  data-testid="csv-encoding"
                >
                  <option value="utf-8">UTF-8</option>
                  <option value="utf-16le">UTF-16 LE</option>
                  <option value="windows-1252">Windows-1252</option>
                </select>
              </div>
              <div>
                <label htmlFor="csv-delimiter" className="field-label">
                  Input delimiter
                </label>
                <select
                  id="csv-delimiter"
                  value={delimiterChoice}
                  onChange={(event) => {
                    setDelimiterChoice(event.currentTarget.value as DelimiterChoice);
                    clearSaved();
                    setPage(0);
                  }}
                  className="input-dark mt-1.5 w-full text-[12.5px]"
                  data-testid="csv-delimiter"
                >
                  <option value="auto">Auto-detect</option>
                  <option value=",">Comma ( , )</option>
                  <option value=";">Semicolon ( ; )</option>
                  <option value={"\t"}>Tab ( ⇥ )</option>
                </select>
              </div>
            </div>
            <p className="hint mt-1.5">
              Detected delimiter: <span className="font-mono text-paper-dim">{parsed?.delimiter === "\t" ? "tab" : parsed?.delimiter === ";" ? "semicolon" : "comma"}</span>. Change encoding and reload the file if accented characters look wrong.
            </p>

            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
              <label className="flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                <input type="checkbox" className="checkbox" checked={useHeader} onChange={(event) => { setUseHeader(event.target.checked); clearSaved(); setPage(0); }} data-testid="csv-header" />
                First row is a header
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                <input type="checkbox" className="checkbox" checked={trimEnabled} onChange={(event) => { setTrimEnabled(event.target.checked); clearSaved(); setPage(0); }} data-testid="csv-trim" />
                Trim cell spaces
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                <input type="checkbox" className="checkbox" checked={collapseSpaces} onChange={(event) => { setCollapseSpaces(event.target.checked); clearSaved(); }} data-testid="csv-collapse" />
                Collapse inner spaces
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                <input type="checkbox" className="checkbox" checked={dropEmpty} onChange={(event) => { setDropEmpty(event.target.checked); clearSaved(); setPage(0); }} data-testid="csv-drop-empty" />
                Drop empty rows
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                <input type="checkbox" className="checkbox" checked={dedupe} onChange={(event) => { setDedupe(event.target.checked); clearSaved(); setPage(0); }} data-testid="csv-dedupe" />
                Remove duplicate rows
              </label>
            </div>

            <p className="field-label mt-4">Columns to keep</p>
            <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Drop columns">
              {parsed?.headers.map((header, index) => {
                const dropped = dropCols.includes(index);
                return (
                  <button
                    key={`${header}-${index}`}
                    type="button"
                    aria-pressed={!dropped}
                    onClick={() => { toggleDropColumn(index); setPage(0); if (filterColumn === index) setFilterColumn("any"); }}
                    data-testid={`csv-col-${index}`}
                    className={`rounded-[3px] border px-2 py-1 font-mono text-[10px] uppercase tracking-[0.06em] transition ${
                      dropped ? "border-rule bg-ink-2/30 text-mute line-through" : "border-mint/40 bg-mint/10 text-paper"
                    }`}
                    title={dropped ? `Include ${header}` : `Drop ${header}`}
                  >
                    {header}
                  </button>
                );
              })}
            </div>
            <p className="hint mt-1.5">Click a column to hide it from the preview and exports.</p>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="csv-sort" className="field-label">
                  Sort by
                </label>
                <select
                  id="csv-sort"
                  value={sortColumn}
                  onChange={(event) => { clearSaved(); const value = event.currentTarget.value; setSortColumn(value === "none" ? "none" : Number(value)); setPage(0); }}
                  className="input-dark mt-1.5 w-full text-[12.5px]"
                  data-testid="csv-sort"
                >
                  <option value="none">Original order</option>
                  {parsed?.headers.map((header, index) => (
                    <option key={`${header}-${index}`} value={index}>
                      {header}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <p className="field-label">Direction</p>
                <div className="seg mt-1.5 grid-cols-2" role="group" aria-label="Sort direction">
                  <button type="button" className="seg-btn" aria-pressed={sortDirection === "asc"} onClick={() => { setSortDirection("asc"); clearSaved(); }} data-testid="csv-sort-asc">
                    A → Z / 0–9
                  </button>
                  <button type="button" className="seg-btn" aria-pressed={sortDirection === "desc"} onClick={() => { setSortDirection("desc"); clearSaved(); }} data-testid="csv-sort-desc">
                    Z → A / 9–0
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-4">
              <label htmlFor="csv-filter-text" className="field-label">
                <Filter size={11} className="mr-1 inline" aria-hidden="true" /> Filter rows
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="csv-filter-text"
                  type="text"
                  value={filterText}
                  onChange={(event) => { setFilterText(event.target.value); clearSaved(); setPage(0); }}
                  placeholder="Show rows containing…"
                  className="input-dark min-w-0 flex-1 text-[12.5px]"
                  data-testid="csv-filter-text"
                />
                <select
                  value={filterColumn}
                  onChange={(event) => { clearSaved(); const value = event.currentTarget.value; setFilterColumn(value === "any" ? "any" : Number(value)); setPage(0); }}
                  aria-label="Filter column"
                  className="input-dark w-28 text-[12.5px]"
                  data-testid="csv-filter-column"
                >
                  <option value="any">Any column</option>
                  {parsed?.headers.map((header, index) => (
                    <option key={`${header}-${index}`} value={index}>
                      {header}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4">
              <p className="field-label">
                <Replace size={11} className="mr-1 inline" aria-hidden="true" /> Find &amp; replace
              </p>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={findText}
                  onChange={(event) => { setFindText(event.target.value); clearSaved(); }}
                  placeholder="Find"
                  aria-label="Find text"
                  className="input-dark w-full text-[12.5px]"
                  data-testid="csv-find"
                />
                <input
                  type="text"
                  value={replaceText}
                  onChange={(event) => { setReplaceText(event.target.value); clearSaved(); }}
                  placeholder="Replace with"
                  aria-label="Replace with"
                  className="input-dark w-full text-[12.5px]"
                  data-testid="csv-replace"
                />
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
                <label className="flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                  <input type="checkbox" className="checkbox" checked={replaceCase} onChange={(event) => { setReplaceCase(event.target.checked); clearSaved(); }} data-testid="csv-replace-case" />
                  Match case
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                  <input type="checkbox" className="checkbox" checked={replaceWhole} onChange={(event) => { setReplaceWhole(event.target.checked); clearSaved(); }} data-testid="csv-replace-whole" />
                  Whole cells only
                </label>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-2">
              <button type="button" className="btn btn-ghost px-2.5 py-1.5 text-[12px]" onClick={resetTransforms} disabled={exporting} data-testid="csv-reset">
                Reset cleaning
              </button>
              {changed && <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-mint">Cleaning active</span>}
            </div>
          </section>

          <section className="panel p-4 sm:p-5" aria-label="Export cleaned table">
            <div className="flex items-center gap-2">
              <Download size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Export cleaned table</p>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="csv-export-delimiter" className="field-label">
                  CSV delimiter
                </label>
                <select
                  id="csv-export-delimiter"
                  value={exportDelimiter}
                  onChange={(event) => setExportDelimiter(event.currentTarget.value as typeof exportDelimiter)}
                  className="input-dark mt-1.5 w-full text-[12.5px]"
                  data-testid="csv-export-delimiter"
                >
                  <option value=",">Comma ( , )</option>
                  <option value=";">Semicolon ( ; )</option>
                  <option value={"\t"}>Tab ( ⇥ )</option>
                </select>
              </div>
              <div>
                <label htmlFor="csv-line-ending" className="field-label">
                  Line endings
                </label>
                <select
                  id="csv-line-ending"
                  value={lineEnding}
                  onChange={(event) => setLineEnding(event.currentTarget.value as typeof lineEnding)}
                  className="input-dark mt-1.5 w-full text-[12.5px]"
                  data-testid="csv-line-ending"
                >
                  <option value={"\n"}>LF (Unix / macOS)</option>
                  <option value={"\r\n"}>CRLF (Windows / Excel)</option>
                </select>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
              <label className="flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                <input type="checkbox" className="checkbox" checked={includeHeader} onChange={(event) => setIncludeHeader(event.target.checked)} data-testid="csv-export-header" />
                Include header row
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                <input type="checkbox" className="checkbox" checked={coerce} onChange={(event) => setCoerce(event.target.checked)} data-testid="csv-coerce" />
                Type numbers &amp; booleans in XLSX
              </label>
            </div>

            <button
              type="button"
              className="btn btn-primary mt-4 w-full justify-center px-3 py-2.5 text-[13px]"
              onClick={exportCsv}
              disabled={!working || allColumnsDropped || exporting}
              data-testid="csv-export-csv"
            >
              <Download size={15} aria-hidden="true" /> Download cleaned {exportDelimiter === "\t" ? "TSV" : "CSV"}
            </button>
            <button
              type="button"
              className="btn btn-secondary mt-2 w-full justify-center px-3 py-2.5 text-[13px]"
              onClick={() => void exportXlsx()}
              disabled={!working || allColumnsDropped || exporting}
              data-testid="csv-export-xlsx"
            >
              {exporting ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}
              Download cleaned XLSX
            </button>
            <p className="mt-2 text-center font-mono text-[10px] uppercase tracking-[0.1em] text-mute" data-testid="csv-export-summary">
              {working ? `${working.rows.length} ${working.rows.length === 1 ? "row" : "rows"} × ${working.headers.length} ${working.headers.length === 1 ? "column" : "columns"} will be exported` : ""}
            </p>
            {saved && (
              <p className="mt-2 break-all text-center font-mono text-[10.5px] text-mint" data-testid="csv-saved">
                Saved {saved}
              </p>
            )}
            {error && (
              <Notice tone="error" className="mt-3">
                {error}
              </Notice>
            )}
          </section>

          <Notice tone="warn">
            <p className="font-medium">Limits and honest notes</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
              <li>Up to 30 MB per file. Rows are all cleaned and exported, but only {PAGE_SIZE} appear per preview page and the first {MAX_ROWS.toLocaleString("en-GB")} rows are shown in the row count when a file is larger.</li>
              <li>Quoted fields, escaped quotes and newlines inside quotes are supported; broken quotes produce an error instead of a guess.</li>
              <li>XLSX export types numeric-looking cells and true/false as numbers and booleans when the type option is on; CSV export always writes text exactly as shown.</li>
              <li>Everything runs on this device. No spreadsheet library is loaded until you click XLSX export.</li>
            </ul>
          </Notice>

          <div className="flex items-center justify-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-mute">
            <Sparkles size={12} aria-hidden="true" />
            Parsed, cleaned and exported on this device
          </div>
        </aside>
      </div>
    </ToolFrame>
  );
}
