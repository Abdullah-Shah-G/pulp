import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Feather,
  Lock,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import Notice from "../components/Notice";
import { loadRecent } from "../lib/recent";
import { cancelToolRuns, takeClosureSummary, type RunClosureSummary } from "../lib/toolRuntime";
import {
  CATEGORIES,
  TOOLS,
  filterTools,
  getCategory,
  getTool,
  toolsInCategory,
  type CategoryId,
  type ToolMeta,
} from "../tools/registry";

type CategoryFilter = CategoryId | "all";

const SPECS = [`${TOOLS.length} tools`, "Zero uploads", "Offline after first use"];

function ToolCard({ tool }: { tool: ToolMeta }) {
  const Icon = tool.icon;
  const category = getCategory(tool.category);
  return (
    <Link to={`/tools/${tool.slug}`} className="tool-card group" data-tool={tool.slug}>
      <div className="flex items-start justify-between gap-3">
        <span className="tool-card-icon">
          <Icon size={18} strokeWidth={2} aria-hidden="true" />
        </span>
        <ArrowRight
          size={15}
          className="mt-1 text-rule transition group-hover:translate-x-0.5 group-hover:text-flame"
          aria-hidden="true"
        />
      </div>
      <div>
        <h3 className="font-display text-[19px] font-bold leading-tight tracking-[-0.025em] text-paper">
          {tool.title}
        </h3>
        <p className="mt-1.5 text-[13px] leading-relaxed text-mute">{tool.tagline}</p>
      </div>
      <span className="mt-auto pt-1 font-mono text-[10px] uppercase tracking-[0.14em] text-mute/80">
        {category.shortLabel}
      </span>
    </Link>
  );
}

function ToolGrid({ tools }: { tools: ToolMeta[] }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {tools.map((tool) => (
        <ToolCard key={tool.slug} tool={tool} />
      ))}
    </div>
  );
}

function SectionHeading({ id, title, count, blurb }: { id: string; title: string; count: number; blurb: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h3
          id={id}
          className="font-display text-[clamp(1.35rem,2.2vw,1.75rem)] font-extrabold leading-none tracking-[-0.03em] text-paper"
        >
          {title}
        </h3>
        <p className="mt-1.5 text-[13px] text-mute">{blurb}</p>
      </div>
      <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-mute">
        {count} {count === 1 ? "tool" : "tools"}
      </span>
    </div>
  );
}

function Proof({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="panel p-4">
      <div className="flex items-center gap-2.5">
        <span className="text-mint">{icon}</span>
        <h3 className="font-display text-[17px] font-bold tracking-[-0.02em] text-paper">{title}</h3>
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-mute">{children}</p>
    </div>
  );
}

export default function Home() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [recent] = useState<string[]>(() => loadRecent().filter((slug) => getTool(slug) !== undefined));
  const [closureNotice, setClosureNotice] = useState<RunClosureSummary | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const focusTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current);
    };
  }, []);

  // Returning home closes any tool work that was still running. Show a
  // dismissible confirmation so the visitor knows nothing kept going.
  useEffect(() => {
    cancelToolRuns();
    const summary = takeClosureSummary();
    if (!summary || summary.count === 0) return;
    queueMicrotask(() => setClosureNotice(summary));
  }, []);

  // "/" focuses the tool search, like a command palette.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName ?? "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;
      event.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const filtered = useMemo(() => filterTools(query, category), [query, category]);
  const isFiltering = query.trim() !== "" || category !== "all";
  const recentTools = useMemo(
    () => recent.map((slug) => getTool(slug)).filter((tool): tool is ToolMeta => tool !== undefined),
    [recent],
  );

  const focusSearch = useCallback(() => {
    const reduceMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("tools")?.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start",
    });
    if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current);
    focusTimerRef.current = window.setTimeout(() => {
      focusTimerRef.current = null;
      searchRef.current?.focus();
    }, reduceMotion ? 0 : 260);
  }, []);

  const clearSearch = () => {
    setQuery("");
    searchRef.current?.focus();
  };

  const closureToolNames = closureNotice
    ? closureNotice.tools.map((slug) => getTool(slug)?.title ?? slug).join(", ")
    : "";

  return (
    <>
      {closureNotice && (
        <div className="mx-auto max-w-[1400px] px-5 pt-6 md:px-8" data-closure-notice={closureNotice.count}>
          <Notice tone="info" className="relative pr-11">
            <p className="font-medium text-paper">
              Stopped {closureNotice.count} running {closureNotice.count === 1 ? "task" : "tasks"}
              {closureToolNames ? ` in ${closureToolNames}` : ""} when you returned home.
            </p>
            <p className="mt-0.5 text-mute">
              Active tool work was cancelled and cleaned up, so nothing keeps running in the background.
            </p>
            <button
              type="button"
              onClick={() => setClosureNotice(null)}
              aria-label="Dismiss notice"
              title="Dismiss"
              className="absolute right-2.5 top-2.5 rounded-[2px] p-1.5 text-mute transition hover:text-paper"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </Notice>
        </div>
      )}

      <section className="relative">
        <div className="mx-auto grid max-w-[1400px] items-center gap-10 px-5 pb-12 pt-12 md:px-8 lg:grid-cols-[minmax(0,1.04fr)_minmax(0,0.96fr)] lg:gap-14 lg:pb-16 lg:pt-16">
          <div>
            <p className="eyebrow flex items-center gap-3">
              <span aria-hidden="true" className="h-px w-8 bg-flame" />
              Local toolbox · runs on your device
            </p>
            <h1 className="mt-5 font-display text-[clamp(3rem,6.6vw,5.75rem)] font-extrabold leading-[0.9] tracking-[-0.048em] text-paper">
              Heavy files,{" "}
              <br />
              <span className="text-flame">light</span> work.
            </h1>
            <p className="mt-6 max-w-xl text-[17px] leading-relaxed text-paper-dim">
              Photos, PDFs, spreadsheets and quick utilities that run right inside your browser tab.
              No uploads, no queue, no account — close the tab and your files never went anywhere.
            </p>

            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2.5">
              {SPECS.map((spec) => (
                <li
                  key={spec}
                  className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-paper-dim"
                >
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-mint" />
                  {spec}
                </li>
              ))}
            </ul>

            <div className="mt-9 flex flex-wrap items-center gap-3">
              <button type="button" className="btn btn-primary" onClick={focusSearch}>
                <Search size={17} strokeWidth={2.2} aria-hidden="true" />
                Browse tools
              </button>
              <Link to="/tools/image-press?sample=1" className="btn btn-secondary">
                <Sparkles size={16} strokeWidth={2.2} aria-hidden="true" />
                Press a sample photo
              </Link>
            </div>
            <p className="mt-5 font-mono text-[11px] leading-relaxed text-mute">
              Press <kbd className="rounded-[2px] border border-rule px-1.5 py-0.5 text-[10px] text-paper-dim">/</kbd>{" "}
              anywhere to search {TOOLS.length} tools.
            </p>
          </div>

          <Link to="/tools/image-press" className="press-bed" aria-label="Open the image press">
            <span className="corner corner-tl" aria-hidden="true" />
            <span className="corner corner-tr" aria-hidden="true" />
            <span className="corner corner-bl" aria-hidden="true" />
            <span className="corner corner-br" aria-hidden="true" />

            <div className="relative z-10">
              <svg width="160" height="160" viewBox="0 0 200 200" aria-hidden="true" className="mx-auto">
                <circle
                  cx="100"
                  cy="100"
                  r="93"
                  fill="none"
                  stroke="#ff5a36"
                  strokeOpacity="0.45"
                  strokeWidth="2"
                  strokeDasharray="3 7"
                  className="press-ripple"
                />
                <rect x="26" y="26" width="148" height="148" rx="26" fill="none" stroke="#ff5a36" strokeWidth="20" />
                <rect x="68" y="68" width="64" height="64" rx="12" fill="#f4f1e6" />
                <circle cx="100" cy="100" r="11" fill="#6ee7c8" />
              </svg>
            </div>

            <div className="relative z-10">
              <p className="font-display text-[clamp(1.65rem,3vw,2.15rem)] font-bold leading-none tracking-[-0.035em] text-paper">
                Open the image press
              </p>
              <p className="mt-2.5 font-mono text-[11px] uppercase tracking-[0.16em] text-mute">
                shrink photos in bulk · or pick a tool below
              </p>
            </div>

            <p className="relative z-10 inline-flex items-center gap-2 rounded-full border border-rule bg-ink/70 px-3.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-paper-dim">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-mint" />
              {TOOLS.length} tools · nothing leaves this tab
            </p>
          </Link>
        </div>
      </section>

      <section id="tools" aria-labelledby="tools-heading" className="mx-auto max-w-[1400px] scroll-mt-20 px-5 pb-4 md:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-t border-rule-soft pt-10">
          <div>
            <p className="eyebrow flex items-center gap-3">
              <span aria-hidden="true" className="h-px w-8 bg-flame" />
              The bench
            </p>
            <h2
              id="tools-heading"
              className="mt-3 font-display text-[clamp(2rem,4.2vw,3.25rem)] font-extrabold leading-[0.95] tracking-[-0.04em] text-paper"
            >
              Pick a tool
            </h2>
          </div>
          <p className="max-w-md text-[14px] leading-relaxed text-mute">
            {TOOLS.length} private, single-purpose tools across {CATEGORIES.length} shelves. Open one and its
            code loads on demand — the rest of All For One stays light.
          </p>
        </div>

        <div className="mt-7 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-md">
            <label htmlFor="tool-search" className="sr-only">
              Search tools
            </label>
            <Search
              size={16}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-mute"
              aria-hidden="true"
            />
            <input
              ref={searchRef}
              id="tool-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setQuery("");
                  event.currentTarget.blur();
                }
              }}
              placeholder="Search tools — crop, merge PDF, Excel, QR…"
              className="input-dark py-2.5 pl-10 pr-9 text-[14px]"
              autoComplete="off"
            />
            {query.length > 0 && (
              <button
                type="button"
                onClick={clearSearch}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-[2px] p-1.5 text-mute transition hover:text-paper"
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter tools by category">
            <button
              type="button"
              className="chip px-3 py-2 font-mono text-[11px] uppercase tracking-[0.1em]"
              aria-pressed={category === "all"}
              onClick={() => setCategory("all")}
              data-active={category === "all"}
            >
              All · {TOOLS.length}
            </button>
            {CATEGORIES.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className="chip px-3 py-2 font-mono text-[11px] uppercase tracking-[0.1em]"
                aria-pressed={category === entry.id}
                onClick={() => setCategory(entry.id)}
                data-active={category === entry.id}
              >
                {entry.shortLabel} · {toolsInCategory(entry.id).length}
              </button>
            ))}
          </div>
        </div>

        {recentTools.length > 0 && !isFiltering && (
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-mute">Recently used</span>
            {recentTools.map((tool) => {
              const Icon = tool.icon;
              return (
                <Link
                  key={tool.slug}
                  to={`/tools/${tool.slug}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-rule bg-ink-2 px-3 py-1.5 text-[12.5px] text-paper-dim transition hover:border-flame hover:text-paper"
                >
                  <Icon size={13} aria-hidden="true" />
                  {tool.title}
                </Link>
              );
            })}
          </div>
        )}

        <div className="mt-8" aria-live="polite">
          {isFiltering ? (
            filtered.length > 0 ? (
              <>
                <p className="mb-4 font-mono text-[11px] uppercase tracking-[0.14em] text-mute">
                  {filtered.length} {filtered.length === 1 ? "match" : "matches"}
                  {category !== "all" ? ` in ${getCategory(category).label}` : ""}
                </p>
                <ToolGrid tools={filtered} />
              </>
            ) : (
              <div className="panel flex flex-col items-center gap-3 px-6 py-14 text-center">
                <p className="font-display text-[26px] font-extrabold tracking-[-0.03em] text-paper">
                  Nothing on this shelf yet.
                </p>
                <p className="max-w-md text-[14px] leading-relaxed text-mute">
                  No tool matches “{query.trim()}”{category !== "all" ? ` under ${getCategory(category).label}` : ""}.
                  Try “PDF”, “crop”, “Excel” or clear the filters.
                </p>
                <button
                  type="button"
                  className="btn btn-secondary mt-2"
                  onClick={() => {
                    setQuery("");
                    setCategory("all");
                    searchRef.current?.focus();
                  }}
                >
                  Clear filters
                </button>
              </div>
            )
          ) : (
            <div className="space-y-11">
              {CATEGORIES.map((entry) => {
                const tools = toolsInCategory(entry.id);
                return (
                  <section key={entry.id} aria-labelledby={`cat-${entry.id}`}>
                    <SectionHeading
                      id={`cat-${entry.id}`}
                      title={entry.label}
                      count={tools.length}
                      blurb={entry.blurb}
                    />
                    <ToolGrid tools={tools} />
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <section aria-label="Why All For One" className="mx-auto mt-14 max-w-[1400px] px-5 md:px-8">
        <div className="grid gap-3 md:grid-cols-3">
          <Proof icon={<Lock size={17} aria-hidden="true" />} title="Nothing is uploaded">
            Every tool reads, edits and writes files in this tab&apos;s memory. There is no All For One server, no
            account and no analytics — the production build blocks any network connection beyond its own files.
          </Proof>
          <Proof icon={<Feather size={17} aria-hidden="true" />} title="Light until you need it">
            The core app is tiny. PDF, spreadsheet and conversion engines load the first time you open their
            tool, then stay cached so the tool keeps working offline.
          </Proof>
          <Proof icon={<ShieldCheck size={17} aria-hidden="true" />} title="Honest output">
            If a conversion is lossy, drops formatting or can&apos;t be encoded by your browser, All For One says so
            instead of quietly guessing.
          </Proof>
        </div>
      </section>
    </>
  );
}
