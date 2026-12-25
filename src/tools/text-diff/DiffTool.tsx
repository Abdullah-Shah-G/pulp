import { useMemo, useState } from "react";
import { ArrowLeftRight, Download, FileDiff, Sparkles, Trash2 } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolFrame from "../../components/ToolFrame";
import {
  MAX_DIFF_LINES,
  diffLines,
  diffStats,
  sideBySideRows,
  splitDiffLines,
  toUnifiedPatch,
  type DiffLine,
} from "../../lib/diff";
import { downloadText } from "../../lib/files";
import { getTool } from "../registry";

const meta = getTool("text-diff")!;

const SAMPLE_BEFORE = `# Release checklist — All For One

- [x] Lazy-load every tool
- [x] Keep the shell under 1.5 MB
- [ ] Add social sharing cards
- [ ] Write release notes

Archive format: ZIP
Watermark: none
`;

const SAMPLE_AFTER = `# Release checklist — All For One

- [x] Lazy-load every tool
- [x] Keep the shell under 1.5 MB
- [x] Add social sharing cards
- [x] Write release notes
- [ ] Announce on the blog

Archive format: ZIP (create + extract)
Watermark: text overlay
`;

type ViewMode = "side" | "unified";

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Couldn't compare those texts.";
}

function lineCount(text: string): number {
  return splitDiffLines(text).length;
}

function toneClass(line: DiffLine | null): string {
  if (!line) return "bg-[#070a09]";
  if (line.kind === "add") return "bg-mint/10";
  if (line.kind === "remove") return "bg-flame/10";
  return "bg-transparent";
}

function Sign({ kind }: { kind: DiffLine["kind"] }) {
  return (
    <span
      className={`w-3 shrink-0 select-none font-mono text-[11.5px] leading-[1.65] ${
        kind === "add" ? "text-mint" : kind === "remove" ? "text-flame" : "text-mute"
      }`}
      aria-hidden="true"
    >
      {kind === "add" ? "+" : kind === "remove" ? "-" : " "}
    </span>
  );
}

function SideCell({ line, side }: { line: DiffLine | null; side: "left" | "right" }) {
  const number = line ? (side === "left" ? line.oldLine : line.newLine) : null;
  const hidden = side === "left" ? line?.kind === "add" : line?.kind === "remove";
  const shown = hidden ? null : line;
  return (
    <div className={`flex min-w-0 gap-2 border-l border-rule-soft px-2.5 py-0.5 first:border-l-0 ${toneClass(shown)}`}>
      <span
        className="w-7 shrink-0 select-none text-right font-mono text-[10px] leading-[1.9] tabular-nums text-mute"
        aria-hidden="true"
      >
        {shown && number !== null && number !== undefined ? number : ""}
      </span>
      {shown ? (
        <>
          <Sign kind={shown.kind} />
          <span className="min-w-0 flex-1 whitespace-pre-wrap break-words font-mono text-[11.5px] leading-[1.65] text-paper">
            {shown.text.length > 0 ? shown.text : "\u00a0"}
          </span>
        </>
      ) : (
        <span className="min-w-0 flex-1 font-mono text-[11.5px] leading-[1.65] text-mute" aria-hidden="true">
          {"\u00a0"}
        </span>
      )}
    </div>
  );
}

export default function DiffTool() {
  const [before, setBefore] = useState("");
  const [after, setAfter] = useState("");
  const [view, setView] = useState<ViewMode>("side");

  const result = useMemo(() => {
    if (before.length === 0 && after.length === 0) return { kind: "empty" as const };
    try {
      const lines = diffLines(before, after);
      const stats = diffStats(lines);
      return {
        kind: "ok" as const,
        lines,
        stats,
        rows: sideBySideRows(lines),
        patch: toUnifiedPatch(before, after, "before.txt", "after.txt", 3),
      };
    } catch (caught) {
      return { kind: "error" as const, message: errorMessage(caught) };
    }
  }, [before, after]);

  const loadSample = () => {
    setBefore(SAMPLE_BEFORE);
    setAfter(SAMPLE_AFTER);
  };

  const swapSides = () => {
    setBefore(after);
    setAfter(before);
  };

  const clearAll = () => {
    setBefore("");
    setAfter("");
  };

  const hasChanges = result.kind === "ok" && result.stats.added + result.stats.removed > 0;
  const identical = result.kind === "ok" && !hasChanges;

  return (
    <ToolFrame meta={meta}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-secondary px-3 py-1.5 text-[12.5px]" onClick={loadSample}>
              <Sparkles size={13} strokeWidth={2.2} aria-hidden="true" />
              Load a sample pair
            </button>
            <button
              type="button"
              className="btn btn-secondary px-3 py-1.5 text-[12.5px]"
              onClick={swapSides}
              disabled={before.length === 0 && after.length === 0}
            >
              <ArrowLeftRight size={13} aria-hidden="true" />
              Swap sides
            </button>
            <button
              type="button"
              className="btn btn-ghost px-2.5 py-1.5 text-[12.5px]"
              onClick={clearAll}
              disabled={before.length === 0 && after.length === 0}
            >
              <Trash2 size={13} aria-hidden="true" />
              Clear
            </button>
          </div>
          <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
            Up to {MAX_DIFF_LINES.toLocaleString("en-GB")} lines per side · compares on this device
          </p>
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          <section className="panel flex flex-col overflow-hidden" aria-label="Original text">
            <div className="flex items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <label htmlFor="diff-before" className="field-label">
                Original
              </label>
              <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                {lineCount(before)} {lineCount(before) === 1 ? "line" : "lines"}
              </span>
            </div>
            <div className="p-4">
              <textarea
                id="diff-before"
                value={before}
                onChange={(event) => setBefore(event.target.value)}
                rows={9}
                spellCheck={false}
                autoComplete="off"
                placeholder="Paste the first version here…"
                className="textarea-dark min-h-[210px] resize-y font-mono text-[12.5px] leading-relaxed"
              />
            </div>
          </section>

          <section className="panel flex flex-col overflow-hidden" aria-label="Changed text">
            <div className="flex items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <label htmlFor="diff-after" className="field-label">
                Changed
              </label>
              <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                {lineCount(after)} {lineCount(after) === 1 ? "line" : "lines"}
              </span>
            </div>
            <div className="p-4">
              <textarea
                id="diff-after"
                value={after}
                onChange={(event) => setAfter(event.target.value)}
                rows={9}
                spellCheck={false}
                autoComplete="off"
                placeholder="Paste the second version here…"
                className="textarea-dark min-h-[210px] resize-y font-mono text-[12.5px] leading-relaxed"
              />
            </div>
          </section>
        </div>

        <section className="panel overflow-hidden" aria-label="Diff result">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
            <div className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                <FileDiff size={15} aria-hidden="true" />
              </span>
              <div>
                <p className="field-label">Differences</p>
                <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {result.kind === "ok"
                    ? identical
                      ? "No changed lines"
                      : `+${result.stats.added} added · −${result.stats.removed} removed · ${result.stats.unchanged} unchanged`
                    : result.kind === "error"
                      ? "Too large to compare"
                      : "Waiting for two versions"}
                </p>
              </div>
            </div>

            {result.kind === "ok" && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="seg grid-cols-2" role="group" aria-label="Diff view">
                  <button
                    type="button"
                    className="seg-btn"
                    aria-pressed={view === "side"}
                    onClick={() => setView("side")}
                  >
                    Side by side
                  </button>
                  <button
                    type="button"
                    className="seg-btn"
                    aria-pressed={view === "unified"}
                    onClick={() => setView("unified")}
                  >
                    Unified
                  </button>
                </div>
                <CopyButton
                  text={result.patch}
                  label="Copy patch"
                  className="btn btn-secondary px-3 py-1.5 text-[12px]"
                />
                <button
                  type="button"
                  className="btn btn-primary px-3 py-1.5 text-[12px]"
                  onClick={() => downloadText(result.patch, "allforone-changes.patch")}
                  disabled={!hasChanges}
                >
                  <Download size={13} aria-hidden="true" />
                  Save .patch
                </button>
              </div>
            )}
          </div>

          {result.kind === "empty" && (
            <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
              <p className="text-[14px] font-medium text-paper">Paste two versions above to compare them</p>
              <p className="max-w-xl text-[13px] leading-relaxed text-paper-dim">
                Lines that only exist in the original are marked in orange with a minus; lines that only exist in the
                changed text are marked in mint with a plus. Or press &ldquo;Load a sample pair&rdquo; to try it.
              </p>
            </div>
          )}

          {result.kind === "error" && (
            <div className="p-4 sm:p-5">
              <Notice tone="error">
                <p className="font-medium">That&apos;s too much text to diff in one go</p>
                <p className="mt-1 text-paper-dim">{result.message}</p>
              </Notice>
            </div>
          )}

          {result.kind === "ok" && identical && (
            <div className="p-4 sm:p-5">
              <Notice tone="success">
                <p className="font-medium">These texts are identical line for line</p>
                <p className="mt-1 text-paper-dim">
                  {before.length === 0 || after.length === 0
                    ? "Both sides are empty, so there's nothing to change."
                    : "There are no added or removed lines — only a trailing final newline would be ignored."}
                </p>
              </Notice>
            </div>
          )}

          {result.kind === "ok" && hasChanges && view === "side" && (
            <div className="overflow-x-auto">
              <div className="min-w-[320px]">
                <div className="grid grid-cols-2 border-b border-rule-soft bg-ink-2/60 font-mono text-[10px] uppercase tracking-[0.13em] text-mute">
                  <div className="border-r border-rule-soft px-3 py-1.5">Original</div>
                  <div className="px-3 py-1.5">Changed</div>
                </div>
                <div className="max-h-[520px] overflow-y-auto">
                  {result.rows.map((row, index) => (
                    <div key={index} className="grid grid-cols-2 border-b border-rule-soft/60 last:border-b-0">
                      <SideCell line={row.left} side="left" />
                      <SideCell line={row.right} side="right" />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {result.kind === "ok" && hasChanges && view === "unified" && (
            <div className="max-h-[520px] overflow-y-auto">
              <ul>
                {result.lines.map((line, index) => (
                  <li
                    key={index}
                    className={`flex gap-2 border-b border-rule-soft/40 px-3 py-0.5 last:border-b-0 ${toneClass(line)}`}
                  >
                    <span
                      className="w-8 shrink-0 select-none text-right font-mono text-[10px] leading-[1.9] tabular-nums text-mute"
                      aria-hidden="true"
                    >
                      {line.oldLine ?? ""}
                    </span>
                    <span
                      className="w-8 shrink-0 select-none text-right font-mono text-[10px] leading-[1.9] tabular-nums text-mute"
                      aria-hidden="true"
                    >
                      {line.newLine ?? ""}
                    </span>
                    <Sign kind={line.kind} />
                    <span className="min-w-0 flex-1 whitespace-pre-wrap break-words font-mono text-[11.5px] leading-[1.65] text-paper">
                      {line.text.length > 0 ? line.text : "\u00a0"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {result.kind === "ok" && hasChanges && (
            <p className="border-t border-rule-soft px-4 py-2.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-mute">
              Patch header uses before.txt / after.txt · 3 lines of context
            </p>
          )}
        </section>

        <div className="grid gap-4 lg:grid-cols-2">
          <Notice tone="info">
            <p className="font-medium">Line-level, exact and local</p>
            <p className="mt-1 text-paper-dim">
              Comparing happens in this tab with an LCS line diff — nothing is uploaded. Up to{" "}
              {MAX_DIFF_LINES.toLocaleString("en-GB")} lines per side. It compares whole lines exactly, so trailing
              spaces, indentation and letter case all count. A single final newline at the end of a text is ignored; mid-file
              blank lines are compared.
            </p>
          </Notice>
          <Notice tone="warn">
            <p className="font-medium">Not a word diff or merge tool</p>
            <p className="mt-1 text-paper-dim">
              Reworded lines show up as a removal plus an addition rather than highlighted words. There is no three-way
              merge, no git history, and binary files aren&apos;t supported. The downloaded .patch is a plain unified
              diff with 3 context lines and is not guaranteed to apply cleanly with <code>git apply</code>.
            </p>
          </Notice>
        </div>
      </div>
    </ToolFrame>
  );
}
