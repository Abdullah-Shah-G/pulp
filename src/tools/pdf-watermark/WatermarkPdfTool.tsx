import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, FileText, LoaderCircle, Stamp, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadBlob, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { loadPdfDocument, pdfErrorMessage } from "../../lib/pdf";
import { watermarkPdf } from "../../lib/pdfOps";
import { parseRangeList } from "../../lib/ranges";
import { createSamplePdf } from "../../lib/samplePdf";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("watermark-pdf")!;
const MAX_BYTES = 150 * 1024 * 1024;
const HEX = /^#[0-9a-fA-F]{6}$/;

type Family = "sans" | "serif" | "mono";

interface PdfSource {
  name: string;
  size: number;
  bytes: Uint8Array;
  pageCount: number;
}

interface StampResult {
  blob: Blob;
  name: string;
  pages: number;
  dropped: string;
  size: number;
}

export default function WatermarkPdfTool() {
  const [source, setSource] = useState<PdfSource | null>(null);
  const [text, setText] = useState("DRAFT");
  const [family, setFamily] = useState<Family>("sans");
  const [bold, setBold] = useState(true);
  const [fontSize, setFontSize] = useState(72);
  const [angle, setAngle] = useState(45);
  const [opacity, setOpacity] = useState(15);
  const [color, setColor] = useState("#ff5a36");
  const [layout, setLayout] = useState<"single" | "tiled">("single");
  const [pagesSpec, setPagesSpec] = useState("all");
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<StampResult | null>(null);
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
        setPagesSpec("all");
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

  const plan = useMemo((): { pages?: number[]; error?: string } => {
    if (!source) return {};
    try {
      return { pages: parseRangeList(pagesSpec, source.pageCount) };
    } catch (caught) {
      return { error: caught instanceof Error ? caught.message : "That page range doesn't make sense." };
    }
  }, [source, pagesSpec]);

  const colourValid = HEX.test(color);
  const textValid = text.trim().length > 0;
  const canRun = Boolean(source && plan.pages && !plan.error && colourValid && textValid && !busy);

  const apply = async () => {
    if (!source || !plan.pages || !canRun) return;
    const run = startToolRun(meta.slug, "stamping the watermark");
    setBusy(true);
    setError(null);
    try {
      const fontKey = (bold ? `${family}Bold` : family) as "sans" | "sansBold" | "serif" | "serifBold" | "mono" | "monoBold";
      const outcome = await watermarkPdf(source.bytes, {
        text,
        font: fontKey,
        fontSize,
        angle,
        opacity: opacity / 100,
        color,
        layout,
        pages: plan.pages,
      });
      run.guard();
      const copy = new Uint8Array(outcome.bytes.byteLength);
      copy.set(outcome.bytes);
      const blob = new Blob([copy], { type: "application/pdf" });
      const name = `${safeStem(source.name, "document")}-watermarked.pdf`;
      clearResult();
      resultRef.current = { url: URL.createObjectURL(blob) };
      setResult({ blob, name, pages: outcome.pages, dropped: outcome.dropped, size: blob.size });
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
            title="Drop a PDF to watermark"
            hint=".pdf · up to 150 MB"
            icon={<Stamp size={18} strokeWidth={2.2} aria-hidden="true" />}
            onSample={() => void loadSample()}
            sampleLabel="Try it with a 4-page sample PDF"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            Stamp a single diagonal mark or a tiled pattern. Pick the pages, size, angle, colour and opacity — the
            watermark is drawn right into the PDF.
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
            <label htmlFor="watermark-text" className="field-label block">
              Watermark text
            </label>
            <input
              id="watermark-text"
              type="text"
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                clearResult();
              }}
              maxLength={80}
              placeholder="DRAFT"
              className="input-dark mt-2"
              spellCheck={false}
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {["DRAFT", "CONFIDENTIAL", "SAMPLE", "COPY", "VOID"].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="chip px-2.5 py-1 text-[11px]"
                  aria-pressed={text === preset}
                  onClick={() => {
                    setText(preset);
                    clearResult();
                  }}
                >
                  {preset}
                </button>
              ))}
            </div>
            <p className="hint">
              Latin letters, digits and common punctuation only — the built-in PDF fonts can&apos;t draw emoji, CJK or
              other scripts.
            </p>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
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
                    <button
                      key={value}
                      type="button"
                      className="seg-btn"
                      aria-pressed={family === value}
                      onClick={() => setFamily(value)}
                    >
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
                <p className="field-label">Layout</p>
                <div className="seg mt-2 grid-cols-2" role="group" aria-label="Watermark layout">
                  <button type="button" className="seg-btn" aria-pressed={layout === "single"} onClick={() => setLayout("single")}>
                    Single
                  </button>
                  <button type="button" className="seg-btn" aria-pressed={layout === "tiled"} onClick={() => setLayout("tiled")}>
                    Tiled
                  </button>
                </div>
                <p className="hint">{layout === "single" ? "One big mark in the centre." : "A repeating grid over the whole page."}</p>
              </div>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor="watermark-size" className="text-[12px] text-paper-dim">
                    Size
                  </label>
                  <span className="font-mono text-[12px] tabular-nums text-paper">{fontSize} pt</span>
                </div>
                <input
                  id="watermark-size"
                  type="range"
                  min={10}
                  max={160}
                  step={1}
                  value={fontSize}
                  onChange={(event) => setFontSize(Number(event.target.value))}
                  className="range mt-1"
                />
              </div>
              <div>
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor="watermark-angle" className="text-[12px] text-paper-dim">
                    Angle
                  </label>
                  <span className="font-mono text-[12px] tabular-nums text-paper">
                    {angle === 0 ? "Level" : `${angle > 0 ? "↗" : "↘"} ${Math.abs(angle)}°`}
                  </span>
                </div>
                <input
                  id="watermark-angle"
                  type="range"
                  min={-90}
                  max={90}
                  step={1}
                  value={angle}
                  onChange={(event) => setAngle(Number(event.target.value))}
                  className="range mt-1"
                />
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {[0, 30, 45, -30].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className="chip px-2 py-0.5 font-mono text-[10.5px]"
                      aria-pressed={angle === preset}
                      onClick={() => setAngle(preset)}
                    >
                      {preset === 0 ? "0°" : `${preset > 0 ? "+" : "−"}${Math.abs(preset)}°`}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor="watermark-opacity" className="text-[12px] text-paper-dim">
                    Opacity
                  </label>
                  <span className="font-mono text-[12px] tabular-nums text-paper">{opacity}%</span>
                </div>
                <input
                  id="watermark-opacity"
                  type="range"
                  min={4}
                  max={100}
                  step={1}
                  value={opacity}
                  onChange={(event) => setOpacity(Number(event.target.value))}
                  className="range mt-1"
                />
              </div>
              <div>
                <label htmlFor="watermark-color" className="text-[12px] text-paper-dim">
                  Colour
                </label>
                <div className="mt-1 flex items-center gap-2.5">
                  <input
                    id="watermark-color"
                    type="color"
                    value={colourValid ? color : "#ff5a36"}
                    onChange={(event) => setColor(event.target.value)}
                    className="h-9 w-12 shrink-0 cursor-pointer rounded-[3px] border border-rule bg-ink p-1"
                  />
                  <input
                    type="text"
                    value={color}
                    onChange={(event) => setColor(event.target.value)}
                    aria-label="Watermark colour hex"
                    className="input-dark font-mono uppercase"
                    spellCheck={false}
                  />
                </div>
                {!colourValid && <p className="hint text-amber">Use a 6-digit hex colour like #ff5a36.</p>}
              </div>
            </div>

            <label htmlFor="watermark-pages" className="field-label mt-5 block">
              Pages
            </label>
            <input
              id="watermark-pages"
              type="text"
              value={pagesSpec}
              onChange={(event) => setPagesSpec(event.target.value)}
              className="input-dark mt-2 font-mono"
              placeholder="all"
              spellCheck={false}
            />
            <p className="hint">
              <code>all</code>, or a range like <code>1-3, 5</code>. The first page is often a cover — try{" "}
              <code>2-</code> to keep it clean.
            </p>
          </section>
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel overflow-hidden">
            <div className="border-b border-rule-soft px-4 py-3">
              <p className="field-label">Stylised preview</p>
            </div>
            <div className="relative flex h-56 items-center justify-center overflow-hidden bg-[#f4f1e6]">
              {layout === "single" ? (
                <span
                  className="whitespace-nowrap font-display font-extrabold leading-none"
                  style={{
                    color: colourValid ? color : "#ff5a36",
                    opacity: opacity / 100,
                    fontSize: `${Math.max(14, Math.min(64, fontSize * 0.62))}px`,
                    transform: `rotate(${-angle}deg)`,
                    fontFamily:
                      family === "serif" ? "Georgia, 'Times New Roman', serif" : family === "mono" ? "'DM Mono', monospace" : "'Instrument Sans', sans-serif",
                    fontWeight: bold ? 800 : 400,
                  }}
                >
                  {text || "…"}
                </span>
              ) : (
                <div
                  className="grid grid-cols-2 gap-x-6 gap-y-3"
                  style={{ transform: `rotate(${-angle}deg) scale(1.15)` }}
                >
                  {Array.from({ length: 8 }, (_, index) => (
                    <span
                      key={index}
                      className="whitespace-nowrap font-display font-extrabold leading-none"
                      style={{
                        color: colourValid ? color : "#ff5a36",
                        opacity: opacity / 100,
                        fontSize: `${Math.max(10, Math.min(26, fontSize * 0.28))}px`,
                        fontFamily:
                          family === "serif" ? "Georgia, 'Times New Roman', serif" : family === "mono" ? "'DM Mono', monospace" : "'Instrument Sans', sans-serif",
                        fontWeight: bold ? 800 : 400,
                      }}
                    >
                      {text || "…"}
                    </span>
                  ))}
                </div>
              )}
              <span className="absolute bottom-2 right-3 font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#5d6663]">
                approximate look
              </span>
            </div>
          </section>

          <section className="panel p-4 sm:p-5">
            <button
              type="button"
              className="btn btn-primary w-full"
              onClick={() => void apply()}
              disabled={!canRun}
            >
              {busy ? (
                <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <Stamp size={16} strokeWidth={2.3} aria-hidden="true" />
              )}
              {busy
                ? "Stamping pages…"
                : plan.pages
                  ? `Stamp ${plan.pages.length} ${plan.pages.length === 1 ? "page" : "pages"} & save`
                  : "Stamp & save"}
            </button>
            {plan.error && <p className="hint mt-2 text-amber">{plan.error}</p>}
            {!textValid && <p className="hint mt-2 text-amber">Enter the watermark text first.</p>}
            <p className="hint mt-2 text-center">Drawn into a new PDF copy · nothing is uploaded.</p>

            {result && (
              <Notice tone="success" className="mt-4">
                <p className="break-all font-medium">
                  Saved <span className="font-mono text-[12px]">{result.name}</span>
                </p>
                <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {result.pages} {result.pages === 1 ? "page" : "pages"} stamped · {formatBytes(result.size)}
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
