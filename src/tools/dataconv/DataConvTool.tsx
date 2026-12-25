import { useMemo, useState } from "react";
import { ArrowRightLeft, Download, FileArchive, LoaderCircle, Sparkles } from "lucide-react";
import { zipSync } from "fflate";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolFrame from "../../components/ToolFrame";
import { csvToJson, csvToXml, jsonToCsv, jsonToSql, jsonToXml, jsonToYaml, parseYaml, splitCsvByRows, xmlToJson } from "../../lib/dataConvert";
import { downloadBlob, downloadText } from "../../lib/files";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("data-converter")!;

type Source = "json" | "yaml" | "xml" | "csv";
type Target = "json" | "yaml" | "xml" | "csv" | "sql";

const SAMPLE_JSON = `{
  "name": "All For One",
  "version": 2.3,
  "local": true,
  "tags": ["pdf", "image", "dev"],
  "items": [
    { "id": 1, "label": "Field notebook", "price": 12.5 },
    { "id": 2, "label": "Trail camera", "price": 89 }
  ]
}`;

const SAMPLE_YAML = `name: All For One
version: 2.3
local: true
tags: [pdf, image, dev]
items:
  - id: 1
    label: Field notebook
    price: 12.5
  - id: 2
    label: Trail camera
    price: 89
`;

const SAMPLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<report>
  <title>Quarterly field report</title>
  <page>4</page>
  <rows>
    <row><region>North</region><units>120</units></row>
    <row><region>South</region><units>95</units></row>
  </rows>
</report>`;

const SAMPLE_CSV = `Name,Region,Units,Active
Ada,North,120,true
Grace,South,95,false
Alan,East,,true
`;

function sampleFor(source: Source): string {
  if (source === "yaml") return SAMPLE_YAML;
  if (source === "xml") return SAMPLE_XML;
  if (source === "csv") return SAMPLE_CSV;
  return SAMPLE_JSON;
}

const TARGETS: Record<Source, Target[]> = {
  json: ["yaml", "xml", "csv", "sql"],
  yaml: ["json", "yaml", "xml", "csv", "sql"],
  xml: ["json", "yaml", "xml", "csv", "sql"],
  csv: ["json", "xml", "yaml", "sql", "csv"],
};

const SOURCE_LABELS: Record<Source, string> = { json: "JSON", yaml: "YAML", xml: "XML", csv: "CSV" };
const TARGET_LABELS: Record<Target, string> = { json: "JSON", yaml: "YAML", xml: "XML", csv: "CSV", sql: "SQL INSERTs" };

interface ConvertState {
  output: string;
  error: string | null;
  detected: string;
}

function detectSource(input: string): Source | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return "json";
  if (trimmed.startsWith("<")) return "xml";
  if (trimmed.startsWith("---") || /^[A-Za-z_][\w.-]*\s*:(\s|$)/m.test(trimmed)) return "yaml";
  return "csv";
}

function convert(source: Source, target: Target, input: string, options: { delimiter: "," | ";" | "\t"; header: boolean; rootName: string; table: string }): ConvertState {
  const trimmed = input.trim();
  if (trimmed.length === 0) return { output: "", error: null, detected: "" };
  let detected = SOURCE_LABELS[source];
  try {
    let value: unknown;
    if (source === "json") {
      try {
        value = JSON.parse(trimmed);
      } catch (caught) {
        throw new Error(`Invalid JSON: ${caught instanceof Error ? caught.message : "syntax error"}`, { cause: caught });
      }
    } else if (source === "yaml") {
      const parsed: unknown = parseYaml(input);
      value = parsed;
    } else if (source === "xml") {
      value = xmlToJson(input);
      detected = "XML → JSON object (attributes as @name, text as #text)";
    } else {
      value = csvToJson(input, { delimiter: options.delimiter, header: options.header });
      detected = `CSV · ${options.header ? "header row" : "no header"}`;
    }
    if (target === "json") return { output: `${JSON.stringify(value, null, 2)}\n`, error: null, detected };
    if (target === "yaml") return { output: jsonToYaml(value), error: null, detected };
    if (target === "xml") {
      if (source === "csv") return { output: csvToXml(input, { delimiter: options.delimiter, header: options.header }), error: null, detected };
      return { output: jsonToXml(value, { rootName: options.rootName || "root" }), error: null, detected };
    }
    if (target === "csv") {
      if (source === "csv") {
        // Normalise quoting/line endings through the parsed representation.
        const parsedRows = csvToJson(input, { delimiter: options.delimiter, header: options.header }) as unknown[];
        return { output: parsedRows.length === 0 ? "" : `${jsonToCsv(parsedRows, options.delimiter)}`, error: null, detected };
      }
      const arrayValue = Array.isArray(value) ? value : isObject(value) && Array.isArray((value as Record<string, unknown>).items) ? (value as Record<string, unknown>).items : null;
      if (!arrayValue) {
        throw new Error("CSV output needs a JSON array of objects (or YAML/XML that converts to one). Convert to JSON first and pick the array you want.");
      }
      return { output: jsonToCsv(arrayValue, options.delimiter), error: null, detected };
    }
    // SQL
    const arrayValue = Array.isArray(value) ? value : isObject(value) && Array.isArray((value as Record<string, unknown>).items) ? (value as Record<string, unknown>).items : null;
    if (!arrayValue) throw new Error("SQL output needs a JSON array of objects (or an object with an items array).");
    return { output: jsonToSql(arrayValue, options.table || "items"), error: null, detected };
  } catch (caught) {
    return { output: "", error: caught instanceof Error ? caught.message : "That couldn't be converted.", detected };
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export default function DataConvTool() {
  const [source, setSource] = useState<Source>("json");
  const [target, setTarget] = useState<Target>("yaml");
  const [input, setInput] = useState(SAMPLE_JSON);
  const [delimiter, setDelimiter] = useState<"," | ";" | "\t">(",");
  const [header, setHeader] = useState(true);
  const [rootName, setRootName] = useState("root");
  const [table, setTable] = useState("items");
  const [busy, setBusy] = useState(false);
  const [, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [splitRows, setSplitRows] = useState("1000");
  const [splitResult, setSplitResult] = useState<string | null>(null);

  const state = useMemo(() => convert(source, target, input, { delimiter, header, rootName, table }), [delimiter, header, input, rootName, source, table, target]);
  const guessed = useMemo(() => detectSource(input), [input]);
  const needsArray = target === "csv" || target === "sql";

  const pickSource = (next: Source) => {
    setSource(next);
    const targets = TARGETS[next];
    if (!targets.includes(target)) setTarget(next === "csv" ? "json" : "yaml");
    setInput(sampleFor(next));
    setSaved(null);
    setError(null);
    setSplitResult(null);
  };

  const loadSample = () => {
    setInput(sampleFor(source));
    setSaved(null);
    setError(null);
  };

  const swap = () => {
    if (!state.output) return;
    // After swapping, flip the source/target when the output is itself a source format.
    const outputLooksLike = target === "sql" ? null : (target as Source);
    setInput(state.output);
    setSaved(null);
    setError(null);
    setSplitResult(null);
    if (outputLooksLike && outputLooksLike !== source) {
      setSource(outputLooksLike);
      if (!TARGETS[outputLooksLike].includes(target)) setTarget(outputLooksLike === "csv" ? "json" : "yaml");
    }
  };

  const download = () => {
    if (!state.output) return;
    const extension: Record<Target, string> = { json: "json", yaml: "yaml", xml: "xml", csv: delimiter === "\t" ? "tsv" : "csv", sql: "sql" };
    const name = `allforone-data.${extension[target]}`;
    downloadText(state.output, name, target === "json" ? "application/json" : "text/plain;charset=utf-8");
    setSaved(name);
  };

  const splitCsv = async () => {
    if (busy) return;
    setError(null);
    setSplitResult(null);
    const perFile = Number(splitRows);
    if (!Number.isInteger(perFile) || perFile < 1) {
      setError("Rows per file must be a whole number of at least 1.");
      return;
    }
    const run = startToolRun(meta.slug, "splitting CSV rows");
    setBusy(true);
    try {
      const chunks = splitCsvByRows(input, perFile, delimiter);
      if (chunks.length === 0) {
        setError("There are no data rows to split (the header row alone is not split).");
        return;
      }
      if (chunks.length > 100) {
        setError(`That would create ${chunks.length} files — the cap is 100 parts per ZIP. Increase rows per file.`);
        return;
      }
      const files: Record<string, Uint8Array> = {};
      chunks.forEach((chunk, index) => {
        files[`part-${String(index + 1).padStart(3, "0")}.${delimiter === "\t" ? "tsv" : "csv"}`] = new TextEncoder().encode(chunk);
      });
      const zipped = zipSync(files, { level: 0 });
      const copy = new Uint8Array(zipped.length);
      copy.set(zipped);
      const name = `allforone-csv-split-${chunks.length}parts.zip`;
      downloadBlob(new Blob([copy], { type: "application/zip" }), name);
      setSplitResult(`${name} · ${chunks.length} parts · ${chunks.length * perFile >= 0 ? "each keeps the header row" : ""}`);
      setSaved(name);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(caught instanceof Error ? caught.message : "Couldn't split that CSV.");
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  const targets = TARGETS[source];
  const canSwap = Boolean(state.output) && target !== "sql";

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(310px,0.95fr)]">
        <div className="flex flex-col gap-4">
          <section className="panel overflow-hidden" aria-label="Data converter">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                  <ArrowRightLeft size={15} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="field-label">Data converter</p>
                  <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                    {SOURCE_LABELS[source]} → {TARGET_LABELS[target]}
                    {guessed && guessed !== source ? ` · looks like ${SOURCE_LABELS[guessed]}` : ""}
                  </p>
                </div>
              </div>
              <span className={`inline-flex items-center gap-1.5 rounded-[2px] border px-2 py-1 font-mono text-[10px] uppercase tracking-[0.08em] ${state.error ? "border-flame/50 bg-flame/10 text-flame" : "border-mint/40 bg-mint/10 text-mint"}`} data-testid="conv-status">
                {state.error ? "Fix input" : state.output ? `${state.output.length.toLocaleString("en-GB")} chars` : "Waiting"}
              </span>
            </div>

            <div className="flex flex-col gap-4 p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="field-label">From</p>
                  <div className="seg mt-2 grid-cols-4" role="group" aria-label="Source format">
                    {(["json", "yaml", "xml", "csv"] as const).map((format) => (
                      <button key={format} type="button" className="seg-btn text-[11.5px]" aria-pressed={source === format} onClick={() => pickSource(format)} data-testid={`conv-source-${format}`}>
                        {SOURCE_LABELS[format]}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="field-label">To</p>
                  <div className="seg mt-2 grid-cols-5" role="group" aria-label="Target format">
                    {targets.map((format) => (
                      <button key={format} type="button" className="seg-btn px-1 text-[11.5px]" aria-pressed={target === format} onClick={() => { setTarget(format); setSaved(null); setError(null); }} data-testid={`conv-target-${format}`}>
                        {format === "sql" ? "SQL" : TARGET_LABELS[format]}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {needsArray && (
                <p className="rounded-[3px] border border-rule bg-ink-2/40 px-3 py-2 text-[11.5px] leading-relaxed text-paper-dim">
                  {TARGET_LABELS[target]} output needs an array of objects. An object with an <code className="font-mono text-[11px] text-paper">items</code> array is unwrapped automatically;
                  otherwise convert to JSON and pick the array first.
                </p>
              )}

              <div>
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="conv-input" className="field-label">
                    Input ({SOURCE_LABELS[source]})
                  </label>
                  <button type="button" className="btn btn-ghost px-2 py-1 text-[11px]" onClick={loadSample} data-testid="conv-sample">
                    <Sparkles size={11} aria-hidden="true" /> Load {SOURCE_LABELS[source]} sample
                  </button>
                </div>
                <textarea
                  id="conv-input"
                  value={input}
                  onChange={(event) => {
                    setInput(event.target.value);
                    setSaved(null);
                    setError(null);
                    setSplitResult(null);
                  }}
                  spellCheck={false}
                  rows={12}
                  placeholder={`Paste ${SOURCE_LABELS[source]} here…`}
                  className={`input-dark mt-1.5 w-full resize-y font-mono text-[12.5px] leading-relaxed ${state.error ? "border-flame" : ""}`}
                  data-testid="conv-input"
                />
              </div>

              {state.error ? (
                <Notice tone="error">
                  <span data-testid="conv-error">{state.error}</span>
                </Notice>
              ) : (
                <div className="rounded-[3px] border border-mint/35 bg-mint/5 p-3" data-testid="conv-output-box">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">Output ({TARGET_LABELS[target]}){state.detected ? ` · ${state.detected}` : ""}</p>
                    <div className="flex flex-wrap gap-1.5">
                      <CopyButton text={state.output} label="Copy" className="btn btn-ghost px-2 py-1 text-[11px]" />
                      <button type="button" className="btn btn-ghost px-2 py-1 text-[11px]" onClick={swap} disabled={!canSwap} data-testid="conv-swap">
                        <ArrowRightLeft size={11} aria-hidden="true" /> Use as input
                      </button>
                      <button type="button" className="btn btn-primary px-2.5 py-1 text-[11px]" onClick={download} disabled={!state.output} data-testid="conv-download">
                        <Download size={11} aria-hidden="true" /> Save
                      </button>
                    </div>
                  </div>
                  <pre className="mt-2 max-h-[26rem] overflow-auto whitespace-pre-wrap break-words rounded-[3px] border border-rule bg-[#050807] p-3 font-mono text-[12px] leading-relaxed text-paper" data-testid="conv-output">
                    {state.output || "The converted output appears here as you type or paste."}
                  </pre>
                </div>
              )}
              {saved && (
                <p className="break-all font-mono text-[10.5px] text-mint" data-testid="conv-saved">
                  Saved {saved}
                </p>
              )}
            </div>
          </section>

          {source === "csv" && (
            <section className="panel overflow-hidden" aria-label="Split CSV into parts">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-2.5">
                <p className="field-label">
                  <FileArchive size={12} className="mr-1 inline" aria-hidden="true" /> Split CSV into a ZIP
                </p>
                <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-mute">header repeated in every part · up to 100 parts</span>
              </div>
              <div className="flex flex-wrap items-end gap-3 p-4">
                <div>
                  <label htmlFor="conv-split-rows" className="field-label block">
                    Rows per file
                  </label>
                  <input id="conv-split-rows" type="number" min={1} max={100000} value={splitRows} onChange={(event) => setSplitRows(event.target.value)} className="input-dark mt-1.5 w-32 font-mono text-[13px]" data-testid="conv-split-rows" />
                </div>
                <button type="button" className="btn btn-secondary px-3 py-2 text-[12.5px] disabled:opacity-50" onClick={() => void splitCsv()} disabled={busy || input.trim().length === 0} data-testid="conv-split-go">
                  {busy ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : <FileArchive size={14} aria-hidden="true" />}
                  Build split ZIP
                </button>
                {splitResult && (
                  <p className="break-all font-mono text-[10.5px] text-mint" data-testid="conv-split-result">
                    Saved {splitResult}
                  </p>
                )}
              </div>
            </section>
          )}

          <Notice tone="info">
            <p className="font-medium">How the conversion works</p>
            <p className="mt-1 text-paper-dim">
              Everything is parsed and written in JavaScript — no js-yaml, no XML parser package, no network. <strong className="font-semibold text-paper">JSON ↔ YAML</strong> covers
              block mappings and sequences, flow arrays/objects, quoted and plain scalars, comments, nulls and booleans (a practical YAML 1.2 subset; anchors, merge keys and custom tags
              aren&apos;t expanded). <strong className="font-semibold text-paper">XML</strong> output indents elements, turns keys starting with <code className="font-mono text-[11px] text-paper">@</code> into
              attributes, <code className="font-mono text-[11px] text-paper">#text</code> into text and arrays into repeated <code className="font-mono text-[11px] text-paper">&lt;item&gt;</code>{" "}
              elements; parsing wraps the root in an object and marks attributes with <code className="font-mono text-[11px] text-paper">@</code>. XML has no numeric or boolean types, so
              values come back as strings. <strong className="font-semibold text-paper">CSV</strong> handles quoted fields, escaped quotes and embedded newlines, coerces numbers/booleans/null on
              import and quotes values on export. <strong className="font-semibold text-paper">SQL</strong> writes one INSERT per object with single quotes doubled.
            </p>
          </Notice>
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="Conversion options">
            <div className="flex items-center gap-2">
              <ArrowRightLeft size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Options</p>
            </div>

            {(source === "csv" || target === "csv") && (
              <>
                <p className="field-label mt-4">CSV delimiter</p>
                <div className="seg mt-2 grid-cols-3" role="group" aria-label="CSV delimiter">
                  {([",", ";", "\t"] as const).map((value) => (
                    <button key={value} type="button" className="seg-btn" aria-pressed={delimiter === value} onClick={() => setDelimiter(value)} data-testid={`conv-delimiter-${value === "\t" ? "tab" : value === ";" ? "semi" : "comma"}`}>
                      {value === "," ? "Comma" : value === ";" ? "Semicolon" : "Tab"}
                    </button>
                  ))}
                </div>
                <label className="mt-3 flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                  <input type="checkbox" className="checkbox" checked={header} onChange={(event) => setHeader(event.target.checked)} data-testid="conv-header" />
                  First row is a header
                </label>
              </>
            )}

            {target === "xml" && source !== "csv" && (
              <div className="mt-4">
                <label htmlFor="conv-root" className="field-label block">
                  Root element name
                </label>
                <input id="conv-root" type="text" value={rootName} onChange={(event) => setRootName(event.target.value)} spellCheck={false} className="input-dark mt-1.5 w-full font-mono text-[13px]" data-testid="conv-root" />
                <p className="hint mt-1">Used as the outer tag when the value isn&apos;t already a single-key object.</p>
              </div>
            )}

            {target === "sql" && (
              <div className="mt-4">
                <label htmlFor="conv-table" className="field-label block">
                  Table name
                </label>
                <input id="conv-table" type="text" value={table} onChange={(event) => setTable(event.target.value)} spellCheck={false} className="input-dark mt-1.5 w-full font-mono text-[13px]" data-testid="conv-table" />
                <p className="hint mt-1">Letters, digits and underscores; every row in the array becomes one INSERT.</p>
              </div>
            )}

            <div className="mt-4 rounded-[3px] border border-rule bg-ink-2/50 px-3 py-2.5 text-[12px] leading-relaxed text-paper-dim" data-testid="conv-summary">
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">Conversion</p>
              <p className="mt-1">
                <span className="font-semibold text-paper">{SOURCE_LABELS[source]}</span> → <span className="font-semibold text-mint">{TARGET_LABELS[target]}</span>
                {state.output ? ` · ${state.output.length.toLocaleString("en-GB")} characters out` : state.error ? " · waiting for valid input" : " · paste or load a sample to start"}
              </p>
            </div>

            {state.error && (
              <Notice tone="error" className="mt-3">
                <span data-testid="conv-error-aside">{state.error}</span>
              </Notice>
            )}
          </section>

          <Notice tone="warn">
            <p className="font-medium">Honest limits</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
              <li>YAML support is a practical subset: block/flow collections, quoted and plain scalars, comments and literal/folded block scalars. Anchors, aliases, merge keys and explicit tags aren&apos;t expanded; multi-document streams take the first document.</li>
              <li>XML parsing is not a full schema-aware parser: namespaces are kept as part of the element name, attributes use the <code className="font-mono text-[11px]">@name</code> prefix, text uses <code className="font-mono text-[11px]">#text</code>, and all values are strings.</li>
              <li>CSV/XML/SQL output from JSON expects an array of objects (or an object with an <code className="font-mono text-[11px]">items</code> array). Nested objects inside CSV cells are written as JSON text.</li>
              <li>SQL is plain INSERT statements with no schema or dialect-specific quoting beyond double-quoted identifiers; check reserved words for your database.</li>
            </ul>
          </Notice>
        </aside>
      </div>
    </ToolFrame>
  );
}
