import { useCallback, useMemo, useState } from "react";
import { ArrowLeftRight, Download, FileJson, FileSpreadsheet, LoaderCircle, X } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { decodeText, downloadBlob, downloadText, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { SAMPLE_CSV, SAMPLE_CSV_NAME, SAMPLE_JSON, SAMPLE_JSON_NAME } from "../../lib/sampleSheets";
import { readWorkbook, spreadsheetExtension, typedRows, writeWorkbook } from "../../lib/sheetIO";
import {
  coerceCell,
  formatCell,
  jsonToSheet,
  rowsToJson,
  toCsv,
  type Delimiter,
  type SheetRow,
} from "../../lib/sheets";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("spreadsheet-converter")!;
const MAX_BYTES = 40 * 1024 * 1024;
const PREVIEW_ROWS = 80;
const PREVIEW_COLS = 20;
const PREVIEW_CHARS = 12_000;

type Target = "csv" | "json" | "xlsx";

interface Source {
  fileName: string;
  fileSize: number;
  kind: "xlsx" | "text" | "json";
  sheets: Array<{ name: string; rows: SheetRow[] }>;
  /** For JSON input: whether the first row supplies keys. */
  jsonHeader: boolean;
}

const DELIMITERS: Array<{ value: Delimiter; label: string; short: string }> = [
  { value: ",", label: "Comma · .csv", short: "CSV" },
  { value: ";", label: "Semicolon · .csv", short: "CSV" },
  { value: "\t", label: "Tab · .tsv", short: "TSV" },
];

function coerceRows(rows: SheetRow[]): SheetRow[] {
  return rows.map((row) => row.map((cell) => (typeof cell === "string" ? coerceCell(cell) : cell)));
}

function kindLabel(kind: Source["kind"]): string {
  if (kind === "xlsx") return "Excel workbook";
  if (kind === "json") return "JSON data";
  return "Delimited text";
}

export default function SheetsConvertTool() {
  const [source, setSource] = useState<Source | null>(null);
  const [active, setActive] = useState(0);
  const [target, setTarget] = useState<Target>("json");
  const [delimiter, setDelimiter] = useState<Delimiter>(",");
  const [jsonHeader, setJsonHeader] = useState(true);
  const [coerce, setCoerce] = useState(true);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ name: string; size: number } | null>(null);

  const loadFile = useCallback(async (file: File) => {
    setLoadError(null);
    setError(null);
    setSaved(null);
    if (file.size > MAX_BYTES) {
      setLoadError("That file is larger than 40 MB. Split it into smaller files first.");
      return;
    }
    const ext = spreadsheetExtension(file.name);
    if (ext === "" || ext === "txt") {
      setLoadError("Unsupported file type. Drop an .xlsx, .csv, .tsv or .json file.");
      return;
    }
    const run = startToolRun(meta.slug, "reading the file");
    setBusy(true);
    try {
      const bytes = await readBytes(file);
      run.guard();
      if (ext === "json") {
        const parsed = jsonToSheet(decodeText(bytes));
        run.guard();
        setSource({
          fileName: file.name,
          fileSize: file.size,
          kind: "json",
          sheets: [{ name: safeStem(file.name, "data"), rows: parsed.rows }],
          jsonHeader: parsed.header,
        });
        setJsonHeader(parsed.header);
        setTarget("csv");
      } else {
        const workbook = await readWorkbook(file.name, bytes);
        run.guard();
        setSource({
          fileName: file.name,
          fileSize: file.size,
          kind: workbook.kind,
          sheets: workbook.sheets,
          jsonHeader: true,
        });
        setJsonHeader(true);
        setTarget(workbook.kind === "xlsx" ? "csv" : "json");
      }
      setActive(0);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setLoadError(
        caught instanceof Error && caught.message.length > 0
          ? caught.message
          : "Couldn't read that file. Check that it is a valid .xlsx, .csv, .tsv or .json file.",
      );
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  }, []);

  const loadSampleCsv = async () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "reading a sample CSV");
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

  const loadSampleJson = async () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "reading a sample JSON file");
    setSampleBusy(true);
    try {
      await loadFile(new File([SAMPLE_JSON], SAMPLE_JSON_NAME, { type: "application/json", lastModified: Date.now() }));
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  const sheet = source?.sheets[Math.min(active, (source?.sheets.length ?? 1) - 1)];
  const rows = useMemo(() => sheet?.rows ?? [], [sheet]);

  const preview = useMemo(() => {
    if (!sheet) return { text: "", tableRows: [] as SheetRow[], columns: 0, clipped: false };
    const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
    const clipped = rows.length > PREVIEW_ROWS || width > PREVIEW_COLS;
    if (target === "csv") {
      const full = toCsv(rows, delimiter);
      return {
        text: full.length > PREVIEW_CHARS ? `${full.slice(0, PREVIEW_CHARS)}\n… preview shortened` : full,
        tableRows: [],
        columns: width,
        clipped,
      };
    }
    if (target === "json") {
      try {
        const input = coerce ? coerceRows(rows) : rows;
        const full = rowsToJson(input, jsonHeader);
        return {
          text: full.length > PREVIEW_CHARS ? `${full.slice(0, PREVIEW_CHARS)}\n… preview shortened` : full,
          tableRows: [],
          columns: width,
          clipped,
        };
      } catch {
        return { text: "", tableRows: [] as SheetRow[], columns: width, clipped };
      }
    }
    const tableRows = rows
      .slice(0, PREVIEW_ROWS)
      .map((row) => row.slice(0, PREVIEW_COLS))
      .map((row, rowIndex) =>
        coerce && rowIndex > 0 ? row.map((cell) => (typeof cell === "string" ? coerceCell(cell) : cell)) : row,
      );
    return { text: "", tableRows, columns: Math.min(width, PREVIEW_COLS), clipped };
  }, [coerce, delimiter, jsonHeader, rows, sheet, target]);

  const outStem = safeStem(source?.fileName ?? "data", "data");
  const outName =
    target === "csv" ? `${outStem}.${delimiter === "\t" ? "tsv" : "csv"}` : target === "json" ? `${outStem}.json` : `${outStem}.xlsx`;

  const exportSheets = useCallback((): Array<{ name: string; rows: SheetRow[] }> => {
    if (!source) return [];
    const allSheets =
      source.kind === "xlsx"
        ? source.sheets.map((item) => ({
            name: item.name,
            rows: coerce ? coerceRows(item.rows) : typedRows(item.rows.map((row) => row.map(formatCell)), false),
          }))
        : [{ name: sheet?.name ?? outStem, rows: coerce ? coerceRows(rows) : rows }];
    return allSheets;
  }, [coerce, outStem, rows, sheet, source]);

  const download = async () => {
    if (!source || exporting) return;
    const run = startToolRun(meta.slug, "converting and saving");
    setError(null);
    setSaved(null);
    setExporting(true);
    try {
      if (target === "csv") {
        if (rows.length === 0) throw new Error("There are no rows to convert.");
        const text = toCsv(rows, delimiter);
        downloadText(text, outName, delimiter === "\t" ? "text/tab-separated-values;charset=utf-8" : "text/csv;charset=utf-8");
        setSaved({ name: outName, size: new Blob([text]).size });
      } else if (target === "json") {
        if (rows.length === 0) throw new Error("There are no rows to convert.");
        const input = coerce ? coerceRows(rows) : rows;
        const text = rowsToJson(input, jsonHeader);
        downloadText(text, outName, "application/json;charset=utf-8");
        setSaved({ name: outName, size: new Blob([text]).size });
      } else {
        const sheets = exportSheets();
        if (sheets.every((item) => item.rows.length === 0)) throw new Error("There are no rows to convert.");
        const headerRow = source.kind === "json" ? source.jsonHeader : true;
        const blob = await writeWorkbook(sheets, { headerRow });
        run.guard();
        downloadBlob(blob, outName);
        setSaved({ name: outName, size: blob.size });
      }
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(caught instanceof Error && caught.message.length > 0 ? caught.message : "Couldn't convert that file.");
    } finally {
      run.finish();
      if (!run.cancelled) setExporting(false);
    }
  };

  const resetSource = () => {
    setSource(null);
    setLoadError(null);
    setError(null);
    setSaved(null);
  };

  if (!source || !sheet) {
    return (
      <ToolFrame meta={meta}>
        <div className="mx-auto max-w-2xl">
          <ToolDrop
            accept=".xlsx,.csv,.tsv,.json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/tab-separated-values,application/json"
            onFiles={(files) => {
              const file = files[0];
              if (file) void loadFile(file);
            }}
            title="Drop a spreadsheet or JSON file to convert"
            hint=".xlsx · .csv · .tsv · .json · up to 40 MB"
            icon={
              busy ? (
                <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
              ) : (
                <ArrowLeftRight size={18} strokeWidth={2.2} aria-hidden="true" />
              )
            }
            disabled={busy}
            onSample={() => void loadSampleCsv()}
            sampleLabel="Try it with a sample sales CSV"
            sampleBusy={sampleBusy || busy}
          />
          <div className="mt-2 flex justify-center">
            <button
              type="button"
              className="btn btn-ghost px-3 py-1.5 text-[12.5px]"
              onClick={() => void loadSampleJson()}
              disabled={sampleBusy || busy}
            >
              <FileJson size={14} aria-hidden="true" />
              Or try a sample JSON file
            </button>
          </div>
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            XLSX, CSV and TSV go to CSV, JSON or XLSX — and JSON goes to CSV or XLSX. Only the first worksheet of an Excel
            workbook is exported to CSV or JSON; choose a sheet after loading.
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

  const previewError =
    target === "json" && preview.text.length === 0
      ? "There are no rows to turn into JSON."
      : null;

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(300px,0.75fr)]">
        <section className="panel flex min-h-[28rem] flex-col overflow-hidden" aria-label="Conversion preview">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
            <div className="min-w-0">
              <p className="field-label">Output preview</p>
              <p className="mt-1 truncate font-mono text-[11.5px] text-paper-dim">
                {sheet.name} · {rows.length.toLocaleString("en-US")} {rows.length === 1 ? "row" : "rows"} ·{" "}
                {preview.columns.toLocaleString("en-US")} {preview.columns === 1 ? "column" : "columns"} → {target.toUpperCase()}
              </p>
            </div>
            {target !== "xlsx" && preview.text.length > 0 && (
              <CopyButton text={preview.text} label="Copy" className="btn btn-secondary px-3 py-2 text-[12.5px]" />
            )}
          </div>

          {target === "xlsx" ? (
            <div className="flex-1 overflow-auto bg-[#070a09] p-3 sm:p-5">
              <div className="mx-auto max-w-[900px] overflow-x-auto rounded-[2px] bg-white p-4 text-[#141715] shadow-[0_22px_50px_-24px_rgba(0,0,0,0.95)] sm:p-6">
                <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.14em] text-[#6b6f6a]">
                  {source.kind === "xlsx" && source.sheets.length > 1
                    ? `Workbook export keeps all ${source.sheets.length} sheets · previewing ${sheet.name}`
                    : `Sheet “${sheet.name}” · first row bold${coerce ? " · numbers detected" : ""}`}
                </p>
                {preview.tableRows.length > 0 ? (
                  <table className="w-full border-collapse text-left text-[12px] leading-snug">
                    <tbody>
                      {preview.tableRows.map((row, rowIndex) => (
                        <tr key={rowIndex} className={rowIndex === 0 ? "bg-[#efebe1] font-semibold" : undefined}>
                          {Array.from({ length: Math.max(1, preview.columns) }, (_, columnIndex) => (
                            <td key={columnIndex} className="break-words border border-[#b9b4a6] px-2 py-1 align-top">
                              {formatCell(row[columnIndex])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="py-10 text-center text-[13px] text-[#6b6f6a]">This sheet is empty.</p>
                )}
              </div>
            </div>
          ) : preview.text.length > 0 ? (
            <pre className="min-h-[22rem] flex-1 overflow-auto whitespace-pre-wrap break-words px-4 py-4 font-mono text-[12px] leading-relaxed text-paper">
              {preview.text}
            </pre>
          ) : (
            <div className="flex flex-1 items-center justify-center px-6 py-16 text-center text-[13.5px] text-mute">
              {previewError ?? "Nothing to preview yet."}
            </div>
          )}

          {preview.clipped && (
            <p className="border-t border-rule-soft px-4 py-2.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
              Preview is shortened · the download gets every row
            </p>
          )}
        </section>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[3px] border border-rule bg-[#050807] text-paper-dim">
                  {source.kind === "json" ? <FileJson size={16} aria-hidden="true" /> : <FileSpreadsheet size={16} aria-hidden="true" />}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-paper" title={source.fileName}>
                    {source.fileName}
                  </p>
                  <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                    {kindLabel(source.kind)} · {formatBytes(source.fileSize)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="rounded-[2px] p-1.5 text-mute transition hover:text-paper"
                onClick={resetSource}
                aria-label="Choose a different file"
                title="Choose a different file"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>

            {source.sheets.length > 1 && (
              <div className="mt-4">
                <p className="field-label">Sheet to preview & export as CSV/JSON</p>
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

            <div className="mt-4">
              <p className="field-label">Convert to</p>
              <div className="seg mt-2 grid-cols-3" role="group" aria-label="Output format">
                {(
                  [
                    ["csv", "CSV"],
                    ["json", "JSON"],
                    ["xlsx", "XLSX"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className="seg-btn"
                    aria-pressed={target === value}
                    onClick={() => {
                      setTarget(value);
                      setSaved(null);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {target === "csv" && (
              <div className="mt-4">
                <label htmlFor="sc-delimiter" className="text-[12px] text-paper-dim">
                  Delimiter
                </label>
                <select
                  id="sc-delimiter"
                  className="select-dark mt-1.5"
                  value={delimiter}
                  onChange={(event) => setDelimiter(event.target.value as Delimiter)}
                >
                  {DELIMITERS.map((item) => (
                    <option key={item.short + item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <p className="hint">Fields with commas, quotes or line breaks are quoted automatically.</p>
              </div>
            )}

            {target === "json" && (
              <div className="mt-4 flex flex-col gap-2.5">
                <label className="flex items-start gap-2 text-[13px] text-paper-dim">
                  <input
                    type="checkbox"
                    className="checkbox mt-0.5"
                    checked={jsonHeader}
                    onChange={(event) => setJsonHeader(event.target.checked)}
                  />
                  <span>
                    First row supplies column names
                    <span className="block font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                      Off = an array of arrays
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2 text-[13px] text-paper-dim">
                  <input
                    type="checkbox"
                    className="checkbox mt-0.5"
                    checked={coerce}
                    onChange={(event) => setCoerce(event.target.checked)}
                  />
                  <span>
                    Turn numbers and true/false into real JSON values
                    <span className="block font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                      Empty cells become null · long IDs stay text
                    </span>
                  </span>
                </label>
              </div>
            )}

            {target === "xlsx" && (
              <div className="mt-4 flex flex-col gap-2.5">
                <label className="flex items-start gap-2 text-[13px] text-paper-dim">
                  <input
                    type="checkbox"
                    className="checkbox mt-0.5"
                    checked={coerce}
                    onChange={(event) => setCoerce(event.target.checked)}
                  />
                  <span>
                    Store numbers as numbers
                    <span className="block font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                      Off = everything stays text · first row is bold
                    </span>
                  </span>
                </label>
              </div>
            )}
          </section>

          <section className="panel p-4 sm:p-5">
            <button type="button" className="btn btn-primary w-full" onClick={() => void download()} disabled={exporting || rows.length === 0}>
              {exporting ? (
                <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <Download size={16} strokeWidth={2.2} aria-hidden="true" />
              )}
              {exporting ? "Converting…" : `Convert & save .${outName.split(".").pop()}`}
            </button>
            <p className="hint text-center">Output file: <span className="font-mono text-paper-dim">{outName}</span></p>
            {saved && (
              <Notice tone="success" className="mt-4">
                <p className="break-all font-medium">
                  Saved <span className="font-mono text-[12px]">{saved.name}</span>
                </p>
                <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">{formatBytes(saved.size)}</p>
              </Notice>
            )}
            {error && (
              <Notice tone="error" className="mt-4">
                {error}
              </Notice>
            )}
          </section>

          {rows.length === 0 && (
            <Notice tone="warn">
              <p className="font-medium">This sheet is empty</p>
              <p className="mt-1 text-paper-dim">Pick another sheet or load a different file.</p>
            </Notice>
          )}

          <Notice tone="info">
            XLSX and CSV are read locally in the tab. Only <code>.xlsx</code> is supported on the Excel side — legacy{" "}
            <code>.xls</code> and <code>.ods</code> files should be re-saved as <code>.xlsx</code> first. Column widths
            and the bold header are applied automatically when writing XLSX.
          </Notice>
        </aside>
      </div>
    </ToolFrame>
  );
}
