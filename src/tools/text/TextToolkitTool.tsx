import { useMemo, useState } from "react";
import { ArrowUpFromLine, Download, Eraser, Sparkles, Trash2 } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolFrame from "../../components/ToolFrame";
import { downloadText } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import {
  CASE_MODES,
  changeCase,
  collapseSpaces,
  dedupeLines,
  formatDuration,
  loremIpsum,
  removeBlankLines,
  reverseLines,
  slugify,
  sortLines,
  textStats,
  trimLines,
  type CaseMode,
} from "../../lib/textTools";
import { getTool } from "../registry";

const meta = getTool("text-toolkit")!;

const SAMPLE_TEXT = `THE QUICK BROWN FOX jumps over the lazy dog.
  the quick brown fox jumps over the lazy dog.  
All For One Tool keeps every file on your device — no uploads, no accounts.
All For One Tool keeps every file on your device — no uploads, no accounts.


Second paragraph with    extra   spaces and a trailing tab.\t
Zebra
apple
Mango
10 items
2 items
Banana`;

type LineAction = "sort-asc" | "sort-desc" | "dedupe" | "no-blank" | "trim" | "spaces" | "reverse";

export default function TextToolkitTool() {
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [lastAction, setLastAction] = useState<string | null>(null);
  const [ignoreCase, setIgnoreCase] = useState(true);
  const [numeric, setNumeric] = useState(true);
  const [loremWords, setLoremWords] = useState("80");

  const stats = useMemo(() => textStats(input), [input]);
  const outputStats = useMemo(() => textStats(output), [output]);
  const loremCount = Number(loremWords);
  const loremValid = Number.isInteger(loremCount) && loremCount >= 1 && loremCount <= 5000;
  const hasInput = input.trim().length > 0;

  const apply = (label: string, transform: (text: string) => string) => {
    if (!hasInput) return;
    try {
      setOutput(transform(input));
      setLastAction(label);
    } catch (caught) {
      setOutput(caught instanceof Error ? caught.message : "That action failed.");
      setLastAction(label);
    }
  };

  const applyCase = (mode: CaseMode, label: string) => apply(label, (text) => changeCase(text, mode));

  const applyLineAction = (action: LineAction) => {
    switch (action) {
      case "sort-asc":
        apply("Sort A → Z", (text) => sortLines(text, { ignoreCase, numeric }));
        break;
      case "sort-desc":
        apply("Sort Z → A", (text) => sortLines(text, { descending: true, ignoreCase, numeric }));
        break;
      case "dedupe":
        apply("Remove duplicates", (text) => dedupeLines(text, { ignoreCase }));
        break;
      case "no-blank":
        apply("Remove blank lines", removeBlankLines);
        break;
      case "trim":
        apply("Trim each line", trimLines);
        break;
      case "spaces":
        apply("Clean up spaces", collapseSpaces);
        break;
      case "reverse":
        apply("Reverse lines", reverseLines);
        break;
    }
  };

  const makeLorem = () => {
    if (!loremValid) return;
    const generated = loremIpsum(loremCount);
    setOutput(generated);
    setLastAction(`Lorem ipsum · ${loremCount} words`);
  };

  const loadSample = () => {
    setInput(SAMPLE_TEXT);
    setOutput("");
    setLastAction(null);
  };

  const useOutputAsInput = () => {
    if (output.length === 0) return;
    setInput(output);
    setOutput("");
    setLastAction(null);
  };

  const clearAll = () => {
    setInput("");
    setOutput("");
    setLastAction(null);
  };

  const lineActions: Array<{ action: LineAction; label: string }> = [
    { action: "sort-asc", label: "Sort A → Z" },
    { action: "sort-desc", label: "Sort Z → A" },
    { action: "dedupe", label: "Remove duplicates" },
    { action: "no-blank", label: "Remove blank lines" },
    { action: "trim", label: "Trim each line" },
    { action: "spaces", label: "Clean up spaces" },
    { action: "reverse", label: "Reverse lines" },
  ];

  return (
    <ToolFrame meta={meta}>
      <div className="flex flex-col gap-5">
        <section className="panel p-4 sm:p-5" aria-label="Text actions">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="field-label">Change case</p>
              <p className="hint mt-1">Pick a style — the result appears in the output box beside the text.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-secondary px-3 py-2 text-[12.5px]" onClick={loadSample}>
                <Sparkles size={14} aria-hidden="true" />
                Try sample text
              </button>
              <button
                type="button"
                className="btn btn-ghost px-3 py-2 text-[12.5px]"
                onClick={clearAll}
                disabled={input.length === 0 && output.length === 0}
              >
                <Eraser size={14} aria-hidden="true" />
                Clear all
              </button>
            </div>
          </div>

          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {CASE_MODES.map((item) => (
              <button
                key={item.mode}
                type="button"
                className="flex flex-col items-start gap-0.5 rounded-[3px] border border-rule bg-ink px-3 py-2 text-left transition hover:border-flame disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-rule"
                onClick={() => applyCase(item.mode, item.label)}
                disabled={!hasInput}
                title={`Example: ${item.example}`}
              >
                <span className="text-[13px] font-semibold text-paper">{item.label}</span>
                <span className="font-mono text-[10.5px] text-mute">{item.example}</span>
              </button>
            ))}
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(260px,0.85fr)]">
            <div>
              <p className="field-label">Lines & whitespace</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {lineActions.map((item) => (
                  <button
                    key={item.action}
                    type="button"
                    className="btn btn-secondary px-3 py-1.5 text-[12.5px]"
                    onClick={() => applyLineAction(item.action)}
                    disabled={!hasInput}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
                <label className="flex items-center gap-2 text-[12.5px] text-paper-dim">
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={ignoreCase}
                    onChange={(event) => setIgnoreCase(event.target.checked)}
                  />
                  Ignore case (sort & duplicates)
                </label>
                <label className="flex items-center gap-2 text-[12.5px] text-paper-dim">
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={numeric}
                    onChange={(event) => setNumeric(event.target.checked)}
                  />
                  Natural number order (2 before 10)
                </label>
              </div>
            </div>

            <div>
              <p className="field-label">Slug & lorem ipsum</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn btn-secondary px-3 py-1.5 text-[12.5px]"
                  onClick={() => apply("Slugify", (text) => slugify(text))}
                  disabled={!hasInput}
                >
                  Make URL slug
                </button>
                <span className="text-[12px] text-mute">e.g. “Café &amp; Co — Menu” → café-co-menu</span>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <label htmlFor="lorem-words" className="text-[12.5px] text-paper-dim">
                  Words
                </label>
                <input
                  id="lorem-words"
                  type="number"
                  min={1}
                  max={5000}
                  step={1}
                  value={loremWords}
                  onChange={(event) => setLoremWords(event.target.value)}
                  className={`input-dark w-24 py-1.5 text-center font-mono tabular-nums ${loremValid ? "" : "border-flame"}`}
                />
                <button
                  type="button"
                  className="btn btn-secondary px-3 py-1.5 text-[12.5px]"
                  onClick={makeLorem}
                  disabled={!loremValid}
                >
                  Make lorem ipsum
                </button>
              </div>
              {!loremValid && <p className="hint text-amber">Enter a whole number from 1 to 5000.</p>}
            </div>
          </div>
        </section>

        <div className="grid gap-5 lg:grid-cols-2">
          <section className="panel flex flex-col overflow-hidden" aria-label="Input text">
            <div className="flex items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <p className="field-label">Input</p>
              <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                {stats.words.toLocaleString("en-US")} {stats.words === 1 ? "word" : "words"} ·{" "}
                {stats.characters.toLocaleString("en-US")} chars
              </span>
            </div>
            <textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              aria-label="Input text"
              spellCheck={false}
              placeholder="Paste or type text here, then choose an action above…"
              className="min-h-[21rem] w-full flex-1 resize-y border-0 bg-transparent px-4 py-4 font-mono text-[13px] leading-relaxed text-paper outline-none"
            />
            <dl className="grid grid-cols-3 gap-px border-t border-rule-soft bg-rule-soft sm:grid-cols-6">
              {[
                ["Words", stats.words.toLocaleString("en-US")],
                ["Chars", stats.characters.toLocaleString("en-US")],
                ["No spaces", stats.charactersNoSpaces.toLocaleString("en-US")],
                ["Sentences", stats.sentences.toLocaleString("en-US")],
                ["Lines", stats.lines.toLocaleString("en-US")],
                ["Read aloud", input.length === 0 ? "—" : formatDuration(stats.speakingSeconds)],
              ].map(([label, value]) => (
                <div key={label} className="bg-ink-2 px-3 py-2.5">
                  <dt className="font-mono text-[9.5px] uppercase tracking-[0.13em] text-mute">{label}</dt>
                  <dd className="mt-0.5 truncate text-[13px] font-semibold tabular-nums text-paper">{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="panel flex flex-col overflow-hidden" aria-label="Output text">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <p className="field-label">Output</p>
                {lastAction && <span className="tag tag-mint">{lastAction}</span>}
              </div>
              <div className="flex items-center gap-1.5">
                <CopyButton text={output} label="Copy" className="btn btn-secondary px-2.5 py-1.5 text-[12px]" />
                <button
                  type="button"
                  className="btn btn-secondary px-2.5 py-1.5 text-[12px]"
                  onClick={useOutputAsInput}
                  disabled={output.length === 0}
                  title="Move the result into the input box"
                >
                  <ArrowUpFromLine size={13} aria-hidden="true" />
                  Use as input
                </button>
                <button
                  type="button"
                  className="btn btn-secondary px-2.5 py-1.5 text-[12px]"
                  onClick={() => downloadText(output, "text-toolkit.txt")}
                  disabled={output.length === 0}
                >
                  <Download size={13} aria-hidden="true" />
                  .txt
                </button>
                <button
                  type="button"
                  className="btn btn-ghost px-2 py-1.5 text-[12px]"
                  onClick={() => {
                    setOutput("");
                    setLastAction(null);
                  }}
                  disabled={output.length === 0}
                  aria-label="Clear output"
                  title="Clear output"
                >
                  <Trash2 size={13} aria-hidden="true" />
                </button>
              </div>
            </div>
            <textarea
              readOnly
              value={output}
              aria-label="Output text"
              spellCheck={false}
              placeholder="The result lands here. Choose a case style, a line action, or make lorem ipsum."
              className="min-h-[21rem] w-full flex-1 resize-y border-0 bg-transparent px-4 py-4 font-mono text-[13px] leading-relaxed text-paper outline-none placeholder:text-mute/70"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule-soft px-4 py-2.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
              <span>
                {outputStats.words.toLocaleString("en-US")} {outputStats.words === 1 ? "word" : "words"} ·{" "}
                {outputStats.characters.toLocaleString("en-US")} chars
              </span>
              <span>{formatBytes(new Blob([output]).size)}</span>
            </div>
          </section>
        </div>

        <Notice tone="info">
          Everything runs in this tab and nothing is uploaded. Case actions work on the whole text; camel, Pascal, snake,
          kebab and CONSTANT case rebuild words without punctuation. Title and sentence case keep line breaks and
          punctuation.
        </Notice>
      </div>
    </ToolFrame>
  );
}
