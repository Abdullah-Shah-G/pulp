import { useDeferredValue, useMemo, useState } from "react";
import { Braces, CircleCheck, Download, Eraser, LoaderCircle, Sparkles } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolFrame from "../../components/ToolFrame";
import { downloadText } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { formatJson, JsonFormatError, type JsonFormatResult } from "../../lib/jsonTools";
import { getTool } from "../registry";

const meta = getTool("json-formatter")!;

const SAMPLE_JSON =
  '{"project":"All For One Tool","version":2,"localOnly":true,"tools":["image-press","merge-pdf","json-formatter"],"limits":{"maxUploadMb":null,"retries":2},"tags":[{"name":"offline","votes":128},{"name":"private","votes":94}],"note":"Runs entirely in your browser — no uploads."}';

type IndentOption = "2" | "4" | "tab";
type OutputView = "formatted" | "minified";

type ParseState =
  | { kind: "empty" }
  | { kind: "ok"; result: JsonFormatResult }
  | { kind: "error"; message: string; line: number | null; column: number | null; context: string | null; caret: string | null };

function parseInput(text: string, indent: IndentOption, sortKeys: boolean): ParseState {
  if (text.trim().length === 0) return { kind: "empty" };
  try {
    const result = formatJson(text, { indent: indent === "tab" ? "tab" : indent === "4" ? 4 : 2, sortKeys });
    return { kind: "ok", result };
  } catch (caught) {
    if (caught instanceof JsonFormatError) {
      return {
        kind: "error",
        message: caught.message,
        line: caught.line,
        column: caught.column,
        context: caught.context,
        caret: caught.caret,
      };
    }
    return {
      kind: "error",
      message: caught instanceof Error ? caught.message : "That isn't valid JSON.",
      line: null,
      column: null,
      context: null,
      caret: null,
    };
  }
}

export default function JsonTool() {
  const [input, setInput] = useState("");
  const [view, setView] = useState<OutputView>("formatted");
  const [indent, setIndent] = useState<IndentOption>("2");
  const [sortKeys, setSortKeys] = useState(false);

  // Keep typing snappy on large documents: format lags one render behind.
  const deferredInput = useDeferredValue(input);
  const lagging = deferredInput !== input;
  const state = useMemo(() => parseInput(deferredInput, indent, sortKeys), [deferredInput, indent, sortKeys]);

  const output = state.kind === "ok" ? state.result[view] : "";
  const inputBytes = useMemo(() => new Blob([input]).size, [input]);
  const outputBytes = state.kind === "ok" ? new Blob([output]).size : 0;
  const inputLines = input.length === 0 ? 0 : input.split(/\r\n|\r|\n/).length;

  const loadSample = () => {
    setInput(SAMPLE_JSON);
    setView("formatted");
  };

  const stats = state.kind === "ok" ? state.result.stats : null;

  return (
    <ToolFrame meta={meta}>
      <div className="flex flex-col gap-5">
        <section className="panel p-4 sm:p-5" aria-label="Formatting options">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-4">
              <div>
                <p className="field-label">Output</p>
                <div className="seg mt-2 grid-cols-2" role="group" aria-label="Output style">
                  <button
                    type="button"
                    className="seg-btn"
                    aria-pressed={view === "formatted"}
                    onClick={() => setView("formatted")}
                  >
                    Pretty
                  </button>
                  <button
                    type="button"
                    className="seg-btn"
                    aria-pressed={view === "minified"}
                    onClick={() => setView("minified")}
                  >
                    Minified
                  </button>
                </div>
              </div>
              <div>
                <label htmlFor="json-indent" className="field-label">
                  Indent
                </label>
                <select
                  id="json-indent"
                  className="select-dark mt-2 w-36"
                  value={indent}
                  onChange={(event) => setIndent(event.target.value as IndentOption)}
                  disabled={view === "minified"}
                >
                  <option value="2">2 spaces</option>
                  <option value="4">4 spaces</option>
                  <option value="tab">Tab</option>
                </select>
              </div>
              <label className="flex h-[42px] items-center gap-2 text-[13px] text-paper-dim">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={sortKeys}
                  onChange={(event) => setSortKeys(event.target.checked)}
                />
                Sort keys A → Z
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-secondary px-3 py-2 text-[12.5px]" onClick={loadSample}>
                <Sparkles size={14} aria-hidden="true" />
                Try sample JSON
              </button>
              <button
                type="button"
                className="btn btn-ghost px-3 py-2 text-[12.5px]"
                onClick={() => setInput("")}
                disabled={input.length === 0}
              >
                <Eraser size={14} aria-hidden="true" />
                Clear
              </button>
            </div>
          </div>
        </section>

        <div className="grid gap-5 lg:grid-cols-2">
          <section className="panel flex flex-col overflow-hidden" aria-label="JSON input">
            <div className="flex items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <p className="field-label">Input</p>
              <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                {inputLines.toLocaleString("en-US")} {inputLines === 1 ? "line" : "lines"} · {formatBytes(inputBytes)}
              </span>
            </div>
            <textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              aria-label="JSON input"
              spellCheck={false}
              placeholder='Paste JSON here — for example {"hello":"world"} — or load the sample.'
              className="min-h-[24rem] w-full flex-1 resize-y border-0 bg-transparent px-4 py-4 font-mono text-[12.5px] leading-relaxed text-paper outline-none placeholder:text-mute/70"
            />
          </section>

          <section className="panel flex flex-col overflow-hidden" aria-label="Formatted JSON output">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <p className="field-label">Output</p>
                {state.kind === "ok" && (
                  <span className="tag tag-mint">
                    <CircleCheck size={11} aria-hidden="true" />
                    {state.result.typeLabel}
                  </span>
                )}
                {lagging && (
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                    <LoaderCircle size={11} className="animate-spin" aria-hidden="true" />
                    Formatting
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <CopyButton text={output} label="Copy" className="btn btn-secondary px-2.5 py-1.5 text-[12px]" />
                <button
                  type="button"
                  className="btn btn-primary px-2.5 py-1.5 text-[12px]"
                  onClick={() => downloadText(output, "formatted.json", "application/json;charset=utf-8")}
                  disabled={state.kind !== "ok"}
                >
                  <Download size={13} aria-hidden="true" />
                  Save .json
                </button>
              </div>
            </div>

            {state.kind === "ok" ? (
              <>
                <textarea
                  readOnly
                  value={output}
                  aria-label={view === "formatted" ? "Formatted JSON" : "Minified JSON"}
                  spellCheck={false}
                  className="min-h-[24rem] w-full flex-1 resize-y border-0 bg-transparent px-4 py-4 font-mono text-[12.5px] leading-relaxed text-paper outline-none"
                />
                {stats && (
                  <dl className="grid grid-cols-3 gap-px border-t border-rule-soft bg-rule-soft sm:grid-cols-6">
                    {[
                      ["Keys", stats.keys.toLocaleString("en-US")],
                      ["Objects", stats.objects.toLocaleString("en-US")],
                      ["Arrays", stats.arrays.toLocaleString("en-US")],
                      ["Values", stats.nodes.toLocaleString("en-US")],
                      ["Depth", stats.depth.toLocaleString("en-US")],
                      ["Size", formatBytes(outputBytes)],
                    ].map(([label, value]) => (
                      <div key={label} className="bg-ink-2 px-3 py-2.5">
                        <dt className="font-mono text-[9.5px] uppercase tracking-[0.13em] text-mute">{label}</dt>
                        <dd className="mt-0.5 truncate text-[13px] font-semibold tabular-nums text-paper">{value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </>
            ) : state.kind === "error" ? (
              <div className="flex flex-1 flex-col gap-3 px-4 py-4">
                <Notice tone="error">
                  <p className="font-medium">That isn&apos;t valid JSON</p>
                  <p className="mt-1 break-words text-paper-dim">
                    {state.message}
                    {state.line !== null && state.column !== null && (
                      <span className="mt-1 block font-mono text-[11px] uppercase tracking-[0.12em] text-amber">
                        Line {state.line} · column {state.column}
                      </span>
                    )}
                  </p>
                </Notice>
                {state.context !== null && state.caret !== null && (
                  <pre className="overflow-x-auto rounded-[3px] border border-rule bg-[#070a09] px-3 py-3 font-mono text-[12px] leading-relaxed text-paper-dim">
                    <span className="block text-mute">{state.line}</span>
                    <span className="block">{state.context}</span>
                    <span className="block whitespace-pre text-flame">{state.caret}</span>
                  </pre>
                )}
                <p className="text-[12.5px] leading-relaxed text-mute">
                  Usual suspects: a trailing comma before a closing bracket, single quotes instead of double quotes,
                  unquoted keys, or a missing bracket. Comments aren&apos;t part of JSON.
                </p>
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
                <span className="grid h-11 w-11 place-items-center rounded-full border border-rule bg-ink text-flame">
                  <Braces size={18} aria-hidden="true" />
                </span>
                <p className="max-w-xs text-[13.5px] leading-relaxed text-mute">
                  Paste or type JSON on the left. It is validated and formatted here as you type — nothing is sent
                  anywhere.
                </p>
              </div>
            )}
          </section>
        </div>

        <Notice tone="info">
          JSON is checked with your browser&apos;s own parser. Errors show the line, column and a caret under the spot.
          Sorting keys recurses into nested objects; arrays keep their order. Duplicate keys keep the last value, as
          browsers do.
        </Notice>
      </div>
    </ToolFrame>
  );
}
