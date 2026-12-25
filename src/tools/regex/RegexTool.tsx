import { useMemo, useState } from "react";
import { AlertTriangle, Braces, CheckCircle2, Replace, Search, Sparkles } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolFrame from "../../components/ToolFrame";
import {
  DEFAULT_FLAGS,
  REGEX_MAX_INPUT,
  REGEX_PRESETS,
  backtrackingHint,
  compileRegex,
  findMatches,
  flagString,
  highlightSegments,
  presetFlags,
  replaceMatches,
  type RegexFlags,
} from "../../lib/regex";
import { getTool } from "../registry";

const meta = getTool("regex-tester")!;

const FLAG_OPTIONS: Array<{ key: keyof RegexFlags; label: string; hint: string }> = [
  { key: "global", label: "g · global", hint: "Find every match, not just the first." },
  { key: "ignoreCase", label: "i · ignore case", hint: "Match letters regardless of case." },
  { key: "multiline", label: "m · multiline", hint: "^ and $ match the start/end of each line." },
  { key: "dotAll", label: "s · dot all", hint: "A dot also matches line breaks." },
  { key: "unicode", label: "u · unicode", hint: "Full Unicode mode (code points, \\p{…})." },
];

const DEFAULT_SAMPLE = "Write to hello@allforone.dev or support@example.co.uk — not a@b.";

export default function RegexTool() {
  const [pattern, setPattern] = useState("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}");
  const [flags, setFlags] = useState<RegexFlags>({ ...DEFAULT_FLAGS });
  const [text, setText] = useState(DEFAULT_SAMPLE);
  const [replacement, setReplacement] = useState("REDACTED");
  const [presetId, setPresetId] = useState("email");

  const compiled = useMemo(() => compileRegex(pattern, flags), [flags, pattern]);
  const outcome = useMemo(() => findMatches(pattern, flags, text), [flags, pattern, text]);
  const replaced = useMemo(() => replaceMatches(pattern, flags, text, replacement), [flags, pattern, replacement, text]);
  const segments = useMemo(() => highlightSegments(text.length > REGEX_MAX_INPUT ? text.slice(0, REGEX_MAX_INPUT) : text, outcome.matches), [outcome.matches, text]);
  const hint = useMemo(() => (pattern.length > 0 ? backtrackingHint(pattern) : null), [pattern]);
  const flagError = compiled.error;
  const hasPattern = pattern.length > 0;
  const matchCount = outcome.matches.length;

  const applyPreset = (id: string) => {
    const preset = REGEX_PRESETS.find((entry) => entry.id === id);
    if (!preset) return;
    setPresetId(id);
    setPattern(preset.pattern);
    setFlags(presetFlags(preset));
    setText(preset.sample);
    setReplacement("$&");
  };

  const toggleFlag = (key: keyof RegexFlags) => setFlags((current) => ({ ...current, [key]: !current[key] }));

  const copyMatchesJson = () =>
    JSON.stringify(
      {
        pattern,
        flags: flagString(flags),
        matches: outcome.matches.map((match) => ({ index: match.index, value: match.value, groups: match.groups })),
      },
      null,
      2,
    );

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.08fr)_minmax(310px,0.92fr)]">
        <div className="flex flex-col gap-4">
          <section className="panel overflow-hidden" aria-label="Regex pattern">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                  <Braces size={15} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="field-label">Regular expression</p>
                  <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                    JavaScript flavour · flags {flagString(flags) || "none"}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-[2px] border px-2 py-1 font-mono text-[10px] uppercase tracking-[0.08em] ${
                    flagError
                      ? "border-flame/50 bg-flame/10 text-flame"
                      : matchCount > 0
                        ? "border-mint/40 bg-mint/10 text-mint"
                        : "border-rule bg-ink-2/50 text-mute"
                  }`}
                  data-testid="regex-status"
                >
                  {flagError ? "Invalid pattern" : matchCount > 0 ? `${matchCount} ${matchCount === 1 ? "match" : "matches"}` : hasPattern ? "No matches" : "Type a pattern"}
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-3 p-4">
              <div className="flex items-stretch overflow-hidden rounded-[3px] border border-rule bg-[#050807] focus-within:border-flame">
                <span className="grid place-items-center px-3 font-mono text-[15px] text-mute" aria-hidden="true">
                  /
                </span>
                <input
                  type="text"
                  value={pattern}
                  onChange={(event) => {
                    setPattern(event.target.value);
                    setPresetId("");
                  }}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  aria-label="Regular expression pattern"
                  placeholder="e.g. \\b\\w+@\\w+\\.\\w{2,}\\b"
                  className="min-w-0 flex-1 bg-transparent px-1 py-2.5 font-mono text-[13.5px] text-paper outline-none placeholder:text-mute/70"
                  data-testid="regex-pattern"
                />
                <span className="grid place-items-center px-2 font-mono text-[13px] text-flame" aria-hidden="true">
                  /{flagString(flags)}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Regex flags">
                {FLAG_OPTIONS.map((option) => {
                  const active = flags[option.key];
                  return (
                    <button
                      key={option.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleFlag(option.key)}
                      title={option.hint}
                      data-testid={`regex-flag-${option.key}`}
                      className={`inline-flex items-center gap-1.5 rounded-[3px] border px-2 py-1.5 font-mono text-[10.5px] transition ${
                        active ? "border-mint/50 bg-mint/10 text-mint" : "border-rule bg-ink-2/50 text-paper-dim hover:border-mute"
                      }`}
                    >
                      <span className={`h-2 w-2 rounded-full border ${active ? "border-mint bg-mint" : "border-mute"}`} aria-hidden="true" />
                      {option.label}
                    </button>
                  );
                })}
              </div>

              {flagError && (
                <Notice tone="error">
                  <p className="font-semibold">That pattern isn&apos;t valid JavaScript regex</p>
                  <p className="mt-1 font-mono text-[11.5px] text-paper-dim" data-testid="regex-error">
                    {flagError}
                  </p>
                </Notice>
              )}
              {hint && !flagError && (
                <Notice tone="warn">
                  <p className="flex items-start gap-2 text-[12px] leading-relaxed" data-testid="regex-hint">
                    <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <span>{hint}</span>
                  </p>
                </Notice>
              )}
            </div>
          </section>

          <section className="panel overflow-hidden" aria-label="Test text">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-2.5">
              <p className="field-label">Test text</p>
              <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-mute" data-testid="regex-timing">
                {text.length.toLocaleString("en-GB")} chars{text.length > REGEX_MAX_INPUT ? ` · first ${REGEX_MAX_INPUT.toLocaleString("en-GB")} scanned` : ""}
                {hasPattern && !flagError ? ` · ${outcome.elapsedMs.toFixed(1)} ms` : ""}
              </span>
            </div>
            <div className="p-4">
              <textarea
                value={text}
                onChange={(event) => setText(event.target.value)}
                spellCheck={false}
                rows={7}
                aria-label="Text to test against"
                placeholder="Paste or type the text to search…"
                className="input-dark w-full resize-y font-mono text-[12.5px] leading-relaxed"
                data-testid="regex-text"
              />
              {hasPattern && !flagError && text.length > 0 && (
                <div className="mt-3">
                  <p className="field-label">Highlighted matches</p>
                  <pre
                    className="mt-1.5 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-[3px] border border-rule bg-[#050807] p-3 font-mono text-[12.5px] leading-relaxed text-paper-dim"
                    data-testid="regex-highlight"
                  >
                    {segments.map((segment, index) =>
                      segment.matchIndex === null ? (
                        <span key={index}>{segment.text}</span>
                      ) : (
                        <mark
                          key={index}
                          className="rounded-[2px] bg-flame/35 px-0.5 text-paper"
                          data-testid={`regex-mark-${segment.matchIndex}`}
                          title={`Match ${segment.matchIndex + 1}`}
                        >
                          {segment.text}
                        </mark>
                      ),
                    )}
                  </pre>
                </div>
              )}
            </div>
          </section>

          {hasPattern && !flagError && (
            <section className="panel overflow-hidden" aria-label="Matches" data-testid="regex-matches-panel">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-2.5">
                <p className="field-label">Matches &amp; capture groups</p>
                <div className="flex items-center gap-2">
                  <CopyButton text={copyMatchesJson()} label="Copy JSON" className="btn btn-ghost px-2.5 py-1.5 text-[11.5px]" />
                  <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                    {matchCount} shown{outcome.truncated ? " (capped at 500)" : ""}
                  </span>
                </div>
              </div>
              {matchCount === 0 ? (
                <p className="px-4 py-8 text-center text-[12.5px] text-mute" data-testid="regex-no-matches">
                  The pattern is valid but didn&apos;t match anything in the test text. Check the flags, or try the pattern on a smaller sample.
                </p>
              ) : (
                <div className="max-h-80 overflow-auto">
                  <table className="w-full border-collapse text-left text-[12px]" data-testid="regex-matches">
                    <thead className="sticky top-0 bg-[#0a0e0d]">
                      <tr className="border-b border-rule text-[9.5px] uppercase tracking-[0.08em] text-mute">
                        <th className="px-3 py-2 font-mono font-medium">#</th>
                        <th className="px-3 py-2 font-mono font-medium">Index</th>
                        <th className="px-3 py-2 font-mono font-medium">Match</th>
                        <th className="px-3 py-2 font-mono font-medium">Groups</th>
                      </tr>
                    </thead>
                    <tbody>
                      {outcome.matches.map((match, index) => (
                        <tr key={`${match.index}-${index}`} className="border-b border-rule-soft align-top last:border-0 odd:bg-ink-2/25" data-testid={`regex-match-${index}`}>
                          <td className="px-3 py-2 font-mono text-[10.5px] tabular-nums text-mute">{index + 1}</td>
                          <td className="px-3 py-2 font-mono text-[10.5px] tabular-nums text-mute">{match.index}</td>
                          <td className="max-w-[16rem] break-words px-3 py-2 font-mono text-[11.5px] text-paper">
                            {match.value === "" ? <span className="italic text-mute">(empty)</span> : match.value}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-paper-dim">
                            {match.groups.length === 0 ? (
                              <span className="text-mute">—</span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {match.groups.map((group, groupIndex) => (
                                  <span key={groupIndex} className="rounded-[2px] border border-rule bg-ink-2/60 px-1.5 py-0.5" title={`Group ${groupIndex + 1}`}>
                                    <span className="text-mute">${groupIndex + 1}</span>{" "}
                                    {group === undefined ? <span className="italic text-mute">unset</span> : group === "" ? <span className="italic text-mute">empty</span> : group}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          <section className="panel overflow-hidden" aria-label="Replacement preview">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-2.5">
              <p className="field-label">
                <Replace size={11} className="mr-1 inline" aria-hidden="true" /> Replace preview
              </p>
              <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-mute">uses $1, $&amp;, $$ tokens</span>
            </div>
            <div className="flex flex-col gap-3 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="regex-replacement" className="field-label shrink-0">
                  Replace with
                </label>
                <input
                  id="regex-replacement"
                  type="text"
                  value={replacement}
                  onChange={(event) => setReplacement(event.target.value)}
                  spellCheck={false}
                  className="input-dark min-w-0 flex-1 font-mono text-[12.5px]"
                  data-testid="regex-replacement"
                />
                <span className="rounded-[2px] border border-rule bg-ink-2/50 px-2 py-1 font-mono text-[10.5px] text-paper-dim" data-testid="regex-replace-count">
                  {hasPattern && !flagError ? `${replaced.count} ${replaced.count === 1 ? "replacement" : "replacements"}` : "—"}
                </span>
              </div>
              <pre
                className="max-h-44 overflow-auto whitespace-pre-wrap break-words rounded-[3px] border border-rule bg-[#050807] p-3 font-mono text-[12.5px] leading-relaxed text-paper-dim"
                data-testid="regex-replaced"
              >
                {replaced.result || "\u00a0"}
              </pre>
              {replaced.result && (
                <div className="flex flex-wrap items-center gap-2">
                  <CopyButton text={replaced.result} label="Copy result" className="btn btn-secondary px-2.5 py-1.5 text-[12px]" />
                </div>
              )}
            </div>
          </section>

          <Notice tone="info">
            <p className="font-medium">How the tester works</p>
            <p className="mt-1 text-paper-dim">
              Patterns are compiled with the browser&apos;s own JavaScript <code className="font-mono text-[11.5px] text-paper">RegExp</code> (no
              translation layer, so lookbehind, named groups and Unicode property escapes work exactly as they do in your code). The
              first {REGEX_PRESETS.length} common presets are one click away. Matching is capped at 500 matches, scans the first{" "}
              {REGEX_MAX_INPUT.toLocaleString("en-GB")} characters, and a simple heuristic warns about nested quantifiers such as{" "}
              <code className="font-mono text-[11.5px] text-paper">(a+)+</code> that can cause catastrophic backtracking — but
              JavaScript regexes run on the main thread, so a pathological pattern can still freeze the tab briefly. Everything stays
              on this device.
            </p>
          </Notice>
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="Presets and summary">
            <div className="flex items-center gap-2">
              <Search size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Common patterns</p>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Regex presets">
              {REGEX_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={presetId === preset.id}
                  onClick={() => applyPreset(preset.id)}
                  data-testid={`regex-preset-${preset.id}`}
                  className={`rounded-[3px] border px-2.5 py-1.5 text-[11.5px] transition ${
                    presetId === preset.id ? "border-flame bg-flame/10 text-paper" : "border-rule bg-ink-2/50 text-paper-dim hover:border-mute"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="mt-4 rounded-[3px] border border-rule bg-ink-2/50 px-3 py-2.5 text-[12px] leading-relaxed text-paper-dim" data-testid="regex-summary">
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">Summary</p>
              {!hasPattern ? (
                <p className="mt-1">Type a pattern or pick a common one, then the match count, capture groups and replacement preview update as you type.</p>
              ) : flagError ? (
                <p className="mt-1 text-flame">Fix the pattern to see matches.</p>
              ) : (
                <>
                  <p className="mt-1 text-paper">
                    {matchCount === 0 ? "No matches." : <><span className="font-semibold text-mint">{matchCount}</span> {matchCount === 1 ? "match" : "matches"}{outcome.truncated ? " (capped)" : ""}</>}
                    {outcome.matches.some((match) => match.groups.length > 0) ? " with capture groups" : ""}.
                  </p>
                  <p className="mt-1 font-mono text-[10.5px] text-mute">
                    /{pattern.length > 28 ? `${pattern.slice(0, 28)}…` : pattern}/{flagString(flags)}
                  </p>
                  <p className="mt-1 font-mono text-[10.5px] text-mute">
                    matches: {matchCount} · groups per match: {outcome.matches[0]?.groups.length ?? 0} · replacements: {replaced.count} · {outcome.elapsedMs.toFixed(1)} ms
                  </p>
                </>
              )}
            </div>

            <div className="mt-4 flex items-center gap-2">
              <CheckCircle2 size={14} className={matchCount > 0 && !flagError ? "text-mint" : "text-mute"} aria-hidden="true" />
              <p className="text-[12px] text-paper-dim">
                {flagError ? "Invalid pattern — nothing was run." : matchCount > 0 ? "Highlighting, groups and replace preview are live." : "Results update as you type."}
              </p>
            </div>
          </section>

          <section className="panel p-4 sm:p-5" aria-label="Cheat sheet">
            <div className="flex items-center gap-2">
              <Sparkles size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Quick reference</p>
            </div>
            <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[12px]">
              {[
                ["\\d \\w \\s", "digit, word character, whitespace"],
                ["\\b", "word boundary"],
                ["^ $", "start / end (of line with m)"],
                ["+ * ? {n,m}", "quantifiers (greedy)"],
                ["+? *? {n,m}?", "lazy quantifiers"],
                ["(...) (?:...)", "capture / non-capturing group"],
                ["(?<name>...)", "named capture group"],
                ["(?=...) (?!...)", "lookahead (positive / negative)"],
                ["(?<=...) (?<!...)", "lookbehind (positive / negative)"],
                ["[abc] [^abc] [a-z]", "character sets and ranges"],
                ["a|b", "alternation"],
                ["\\p{L}", "Unicode letter (needs the u flag)"],
              ].map(([token, meaning]) => (
                <div key={token} className="contents">
                  <dt className="whitespace-nowrap font-mono text-[11px] text-mint">{token}</dt>
                  <dd className="leading-snug text-paper-dim">{meaning}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-[11.5px] leading-relaxed text-mute">
              Want to replace text for real? Use the Replace preview above with copy, or the Text toolkit for whole-document editing.
            </p>
          </section>

          <Notice tone="warn">
            <p className="font-medium">Watch out for</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
              <li>Nested quantifiers such as <code className="font-mono text-[11px]">(a+)+$</code> can take exponential time on non-matching input and freeze the tab; the tester warns about obvious cases but can&apos;t stop JavaScript&apos;s regex engine mid-run.</li>
              <li>The tester doesn&apos;t include the <code className="font-mono text-[11px]">v</code> (Unicode sets) or legacy <code className="font-mono text-[11px]">y</code> flags; <code className="font-mono text-[11px]">g</code>, <code className="font-mono text-[11px]">i</code>, <code className="font-mono text-[11px]">m</code>, <code className="font-mono text-[11px]">s</code> and <code className="font-mono text-[11px]">u</code> are supported.</li>
              <li>Patterns and text stay in this tab&apos;s memory and are never uploaded or saved.</li>
            </ul>
          </Notice>
        </aside>
      </div>
    </ToolFrame>
  );
}
