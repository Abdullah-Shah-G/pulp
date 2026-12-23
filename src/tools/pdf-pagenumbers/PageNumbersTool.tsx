import { useCallback, useEffect, useRef, useState } from "react";
import { Download, FileText, ListOrdered, LoaderCircle, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadBlob, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { loadPdfDocument, pdfErrorMessage } from "../../lib/pdf";
import { addPageNumbers, type PageNumberPosition } from "../../lib/pdfOps";
import { createSamplePdf } from "../../lib/samplePdf";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("pdf-page-numbers")!;
const MAX_BYTES = 150 * 1024 * 1024;
const HEX = /^#[0-9a-fA-F]{6}$/;

type Family = "sans" | "serif" | "mono";
type Vertical = "top" | "bottom";
type Horizontal = "left" | "center" | "right";

interface PdfSource {
  name: string;
  size: number;
  bytes: Uint8Array;
  pageCount: number;
}

interface NumberResult {
  blob: Blob;
  name: string;
  count: number;
  dropped: string;
  size: number;
}

const TEMPLATES = ["{n}", "{n} / {total}", "Page {n} of {total}", "- {n} -"];

function sampleLabel(template: string): string {
  return template.replaceAll("{n}", "2").replaceAll("{total}", "4");
}

export default function PageNumbersTool() {
  const [source, setSource] = useState<PdfSource | null>(null);
  const [template, setTemplate] = useState("{n} / {total}");
  const [vertical, setVertical] = useState<Vertical>("bottom");
  const [horizontal, setHorizontal] = useState<Horizontal>("center");
  const [margin, setMargin] = useState(28);
  const [fontSize, setFontSize] = useState(10);
  const [family, setFamily] = useState<Family>("sans");
  const [bold, setBold] = useState(false);
  const [color, setColor] = useState("#1a1d1c");
  const [startAt, setStartAt] = useState("1");
  const [skipFirst, setSkipFirst] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<NumberResult | null>(null);
  const resultRef = useRef<{ url: string } | null>(null);

  const clearResult = useCallback(() => {
    if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    resultRef.current = null;
    setResult(null);
  }, []);

  useEffect(
    () => () => {
      if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    },
    [],
  );

  const loadFile = useCallback(
    async (file: File) => {
      setLoadError(null);
      setError(null);
      clearResult();
      if (file.size > MAX_BYTES) {
        setLoadError("That PDF is larger than 150 MB. Try splitting it first.");
        return;
      }
      const run = startToolRun(meta.slug, "reading a PDF");
      try {
        const bytes = await readBytes(file);
        run.guard();
        const doc = await loadPdfDocument(bytes);
        run.guard();
        setSource({ name: file.name, size: file.size, bytes, pageCount: doc.getPageCount() });
      } catch (caught) {
        if (isRunCancelled(caught) || run.cancelled) return;
        setLoadError(pdfErrorMessage(caught));
      } finally {
        run.finish();
      }
    },
    [clearResult],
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

  const templateValid = /\{n\}/.test(template);
  const colourValid = HEX.test(color);
  const startNumber = Number(startAt);
  const startValid = Number.isInteger(startNumber) && startNumber >= 0 && startNumber <= 1_000_000;
  const remaining = source ? (skipFirst ? Math.max(0, source.pageCount - 1) : source.pageCount) : 0;
  const canRun = Boolean(source && templateValid && colourValid && startValid && remaining > 0 && !busy);

  const apply = async () => {
    if (!source || !canRun) return;
    const run = startToolRun(meta.slug, "numbering PDF pages");
    setBusy(true);
    setError(null);
    try {
      const fontKey = (bold ? `${family}Bold` : family) as "sans" | "sansBold" | "serif" | "serifBold" | "mono" | "monoBold";
      const position = `${vertical}-${horizontal}` as PageNumberPosition;
      const outcome = await addPageNumbers(source.bytes, {
        template,
        position,
        margin,
        fontSize,
        font: fontKey,
        color,
        startAt: startNumber,
        skipFirst,
      });
      run.guard();
      const copy = new Uint8Array(outcome.bytes.byteLength);
      copy.set(outcome.bytes);
      const blob = new Blob([copy], { type: "application/pdf" });
      const name = `${safeStem(source.name, "document")}-numbered.pdf`;
      clearResult();
      resultRef.current = { url: URL.createObjectURL(blob) };
      setResult({ blob, name, count: outcome.count, dropped: outcome.dropped, size: blob.size });
      downloadBlob(blob, name);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(pdfErrorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  const resetSource = () => {
    clearResult();
    setSource(null);
    setError(null);
    setLoadError(null);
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
            title="Drop a PDF to number its pages"
            hint=".pdf · up to 150 MB"
            icon={<ListOrdered size={18} strokeWidth={2.2} aria-hidden="true" />}
            onSample={() => void loadSample()}
            sampleLabel="Try it with a 4-page sample PDF"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            Add “1 / 4”, “Page 1 of 4” or your own format in any corner, with a starting number, margin and colour.
            Rotated pages are handled so the numbers still read upright.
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

  const previewLeft = horizontal === "left" ? "10%" : horizontal === "right" ? undefined : "50%";
  const previewRight = horizontal === "right" ? "10%" : undefined;
  const previewTransform =
    horizontal === "left" ? "translateX(0)" : horizontal === "right" ? "translateX(0)" : "translateX(-50%)";

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(300px,0.9fr)]">
        <div className="flex flex-col gap-4">
          <section className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[3px] border border-rule bg-[#050807] text-paper-dim">
                <FileText size={16} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-semibold text-paper" title={source.name}>
                  {source.name}
                </p>
                <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {source.pageCount} {source.pageCount === 1 ? "page" : "pages"} · {formatBytes(source.size)}
                </p>
              </div>
            </div>
            <button type="button" className="btn btn-ghost px-2.5 py-1.5" onClick={resetSource} title="Choose a different PDF">
              <X size={14} aria-hidden="true" />
              Change PDF
            </button>
          </section>

          <section className="panel p-4 sm:p-5">
            <label htmlFor="page-number-format" className="field-label block">
              Number format
            </label>
            <input
              id="page-number-format"
              type="text"
              value={template}
              onChange={(event) => {
                setTemplate(event.target.value);
                clearResult();
              }}
              maxLength={60}
              className="input-dark mt-2 font-mono"
              placeholder="{n} / {total}"
              spellCheck={false}
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {TEMPLATES.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="chip px-2.5 py-1 font-mono text-[11px]"
                  aria-pressed={template === preset}
                  onClick={() => {
                    setTemplate(preset);
                    clearResult();
                  }}
                >
                  {preset}
                </button>
              ))}
            </div>
            {!templateValid ? (
              <p className="hint text-amber">
                Include <code>{"{n}"}</code> where the page number should go — <code>{"{total}"}</code> is optional.
              </p>
            ) : (
              <p className="hint">
                <code>{"{n}"}</code> is the page number and <code>{"{total}"}</code> is the total pages in the file. On a
                4-page document this prints “{sampleLabel(template)}”.
              </p>
            )}

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <p className="field-label">Vertical edge</p>
                <div className="seg mt-2 grid-cols-2" role="group" aria-label="Vertical position">
                  <button type="button" className="seg-btn" aria-pressed={vertical === "top"} onClick={() => setVertical("top")}>
                    Top
                  </button>
                  <button type="button" className="seg-btn" aria-pressed={vertical === "bottom"} onClick={() => setVertical("bottom")}>
                    Bottom
                  </button>
                </div>
              </div>
              <div>
                <p className="field-label">Horizontal</p>
                <div className="seg mt-2 grid-cols-3" role="group" aria-label="Horizontal position">
                  {(
                    [
                      ["left", "Left"],
                      ["center", "Centre"],
                      ["right", "Right"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      className="seg-btn"
                      aria-pressed={horizontal === value}
                      onClick={() => setHorizontal(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor="pn-margin" className="text-[12px] text-paper-dim">
                    Margin
                  </label>
                  <span className="font-mono text-[12px] tabular-nums text-paper">{margin} pt</span>
                </div>
                <input
                  id="pn-margin"
                  type="range"
                  min={8}
                  max={90}
                  step={1}
                  value={margin}
                  onChange={(event) => setMargin(Number(event.target.value))}
                  className="range mt-1"
                />
              </div>
              <div>
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor="pn-size" className="text-[12px] text-paper-dim">
                    Font size
                  </label>
                  <span className="font-mono text-[12px] tabular-nums text-paper">{fontSize} pt</span>
                </div>
                <input
                  id="pn-size"
                  type="range"
                  min={6}
                  max={36}
                  step={1}
                  value={fontSize}
                  onChange={(event) => setFontSize(Number(event.target.value))}
                  className="range mt-1"
                />
              </div>
              <div>
                <p className="field-label">Font</p>
                <div className="seg mt-2 grid-cols-3" role="group" aria-label="Font family">
                  {(
                    [
                      ["sans", "Sans"],
                      ["serif", "Serif"],
                      ["mono", "Mono"],
                    ] as const
                  ).map(([value, label]) => (
                    <button key={value} type="button" className="seg-btn" aria-pressed={family === value} onClick={() => setFamily(value)}>
                      {label}
                    </button>
                  ))}
                </div>
                <label className="mt-2.5 flex items-center gap-2 text-[12.5px] text-paper-dim">
                  <input type="checkbox" className="checkbox" checked={bold} onChange={(event) => setBold(event.target.checked)} />
                  Bold
                </label>
              </div>
              <div>
                <label htmlFor="pn-color" className="text-[12px] text-paper-dim">
                  Colour
                </label>
                <div className="mt-1 flex items-center gap-2.5">
                  <input
                    id="pn-color"
                    type="color"
                    value={colourValid ? color : "#1a1d1c"}
                    onChange={(event) => setColor(event.target.value)}
                    className="h-9 w-12 shrink-0 cursor-pointer rounded-[3px] border border-rule bg-ink p-1"
                  />
                  <input
                    type="text"
                    value={color}
                    onChange={(event) => setColor(event.target.value)}
                    aria-label="Page number colour hex"
                    className="input-dark font-mono uppercase"
                    spellCheck={false}
                  />
                </div>
                {!colourValid && <p className="hint text-amber">Use a 6-digit hex colour like #1a1d1c.</p>}
              </div>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="pn-start" className="field-label block">
                  Start numbering at
                </label>
                <input
                  id="pn-start"
                  type="number"
                  min={0}
                  max={1000000}
                  step={1}
                  value={startAt}
                  onChange={(event) => setStartAt(event.target.value)}
                  className={`input-dark mt-2 w-32 font-mono tabular-nums ${startValid ? "" : "border-flame"}`}
                />
                {!startValid && <p className="hint text-amber">Enter a whole number of 0 or more.</p>}
              </div>
              <div>
                <p className="field-label">Pages</p>
                <label className="mt-2.5 flex items-center gap-2 text-[13px] text-paper-dim">
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={skipFirst}
                    onChange={(event) => setSkipFirst(event.target.checked)}
                  />
                  Skip the first page (cover)
                </label>
                <p className="hint">
                  <code>{"{total}"}</code> always means the total pages in the file.
                </p>
              </div>
            </div>
          </section>
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel overflow-hidden">
            <div className="border-b border-rule-soft px-4 py-3">
              <p className="field-label">Position preview</p>
            </div>
            <div className="flex items-center justify-center bg-[#050807] p-5">
              <div className="relative h-64 w-48 rounded-[2px] bg-[#f4f1e6] shadow-[0_18px_40px_-20px_rgba(0,0,0,0.95)]">
                <span className="absolute left-[12%] top-[14%] h-1.5 w-[42%] rounded-full bg-[#1a1d1c]/70" />
                <span className="absolute left-[12%] top-[22%] h-1 w-[70%] rounded-full bg-[#1a1d1c]/20" />
                <span className="absolute left-[12%] top-[27%] h-1 w-[64%] rounded-full bg-[#1a1d1c]/20" />
                <span className="absolute left-[12%] top-[32%] h-1 w-[68%] rounded-full bg-[#1a1d1c]/20" />
                <span
                  className="absolute whitespace-nowrap leading-none"
                  style={{
                    color: colourValid ? color : "#1a1d1c",
                    fontFamily:
                      family === "serif" ? "Georgia, 'Times New Roman', serif" : family === "mono" ? "'DM Mono', monospace" : "'Instrument Sans', sans-serif",
                    fontWeight: bold ? 700 : 400,
                    fontSize: `${Math.max(9, Math.min(18, fontSize * 1.05))}px`,
                    left: previewLeft,
                    right: previewRight,
                    transform: previewTransform,
                    ...(vertical === "top"
                      ? { top: `${Math.max(5, margin * 0.42)}%` }
                      : { bottom: `${Math.max(5, margin * 0.42)}%` }),
                  }}
                >
                  {templateValid ? sampleLabel(template) : "…"}
                </span>
              </div>
            </div>
            <p className="border-t border-rule-soft px-4 py-2.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
              Schematic · exact position scales with each page
            </p>
          </section>

          <section className="panel p-4 sm:p-5">
            <button type="button" className="btn btn-primary w-full" onClick={() => void apply()} disabled={!canRun}>
              {busy ? (
                <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <ListOrdered size={16} strokeWidth={2.3} aria-hidden="true" />
              )}
              {busy
                ? "Numbering pages…"
                : remaining === 0
                  ? "Nothing to number"
                  : `Number ${remaining} ${remaining === 1 ? "page" : "pages"} & save`}
            </button>
            <p className="hint mt-2 text-center">
              Numbers run from {startValid ? startNumber : "?"} to {startValid ? startNumber + Math.max(0, remaining - 1) : "?"}{" "}
              · drawn into a new PDF copy.
            </p>

            {result && (
              <Notice tone="success" className="mt-4">
                <p className="break-all font-medium">
                  Saved <span className="font-mono text-[12px]">{result.name}</span>
                </p>
                <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {result.count} {result.count === 1 ? "page" : "pages"} numbered · {formatBytes(result.size)}
                </p>
                {result.dropped.length > 0 && (
                  <p className="mt-1.5 text-[12.5px] text-amber">
                    These characters can&apos;t be drawn by the standard fonts and were left out:{" "}
                    <span className="font-mono">{result.dropped}</span>
                  </p>
                )}
                <button
                  type="button"
                  className="btn btn-secondary mt-3 px-3 py-2 text-[12.5px]"
                  onClick={() => downloadBlob(result.blob, result.name)}
                >
                  <Download size={14} aria-hidden="true" />
                  Save again
                </button>
              </Notice>
            )}
            {error && (
              <Notice tone="error" className="mt-4">
                {error}
              </Notice>
            )}
          </section>
        </aside>
      </div>
    </ToolFrame>
  );
}
