import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Crop, Download, FileText, LoaderCircle, RotateCcw, RotateCw, Save, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadBlob, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { loadPdfDocument, pdfErrorMessage, savePdfDocument } from "../../lib/pdf";
import { PAPER_SIZES, pointsToMm, transformPdfPage, type PaperId } from "../../lib/pdfForm";
import { closePdfDocument, openPdfDocument, renderPageToCanvas } from "../../lib/pdfjs";
import { parseRangeList } from "../../lib/ranges";
import { createSamplePdf } from "../../lib/samplePdf";
import { isRunCancelled, startToolRun, type ToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("pdf-page-crop")!;
const MAX_BYTES = 150 * 1024 * 1024;
const MAX_PREVIEW_PAGES = 40;
const PREVIEW_WIDTH = 260;
const PREVIEW_HEIGHT = 340;

interface PdfSource {
  name: string;
  size: number;
  bytes: Uint8Array;
  pageCount: number;
}

interface PagePreview {
  page: number;
  url: string;
  width: number;
  height: number;
  rotation: number;
}

interface SavedResult {
  blob: Blob;
  name: string;
  size: number;
  pages: number;
  url: string;
}

interface Settings {
  mode: "crop" | "resize";
  pagesSpec: string;
  rotate: 0 | 90 | 180 | 270;
  crop: { left: number; top: number; right: number; bottom: number };
  paper: PaperId;
  orientation: "auto" | "portrait" | "landscape";
  scale: "fit" | "stretch";
}

const DEFAULT_CROP = { left: 0, top: 0, right: 0, bottom: 0 };
const CROP_PRESETS: Array<{ id: string; label: string; crop: { left: number; top: number; right: number; bottom: number } }> = [
  { id: "none", label: "No crop", crop: DEFAULT_CROP },
  { id: "trim5", label: "Trim 5% edges", crop: { left: 5, top: 5, right: 5, bottom: 5 } },
  { id: "tight10", label: "Trim 10% edges", crop: { left: 10, top: 10, right: 10, bottom: 10 } },
  { id: "top", label: "Keep top half", crop: { left: 0, top: 0, right: 0, bottom: 50 } },
  { id: "bottom", label: "Keep bottom half", crop: { left: 0, top: 50, right: 0, bottom: 0 } },
  { id: "left", label: "Keep left half", crop: { left: 0, top: 0, right: 50, bottom: 0 } },
  { id: "right", label: "Keep right half", crop: { left: 50, top: 0, right: 0, bottom: 0 } },
];

const DEFAULT_SETTINGS: Settings = {
  mode: "crop",
  pagesSpec: "all",
  rotate: 0,
  crop: DEFAULT_CROP,
  paper: "a4",
  orientation: "auto",
  scale: "fit",
};

export default function ResizePdfTool() {
  const [source, setSource] = useState<PdfSource | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [previews, setPreviews] = useState<PagePreview[]>([]);
  const [previewsBusy, setPreviewsBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedResult | null>(null);

  const previewRunRef = useRef<ToolRun | null>(null);
  const previewUrlsRef = useRef<string[]>([]);
  const savedUrlRef = useRef<string | null>(null);

  const clearPreviews = useCallback(() => {
    previewRunRef.current?.cancel();
    previewRunRef.current = null;
    for (const url of previewUrlsRef.current) URL.revokeObjectURL(url);
    previewUrlsRef.current = [];
    setPreviews([]);
    setPreviewsBusy(false);
    setPreviewError(null);
  }, []);

  const clearSaved = useCallback(() => {
    if (savedUrlRef.current) URL.revokeObjectURL(savedUrlRef.current);
    savedUrlRef.current = null;
    setSaved(null);
  }, []);

  useEffect(
    () => () => {
      previewRunRef.current?.cancel();
      for (const url of previewUrlsRef.current) URL.revokeObjectURL(url);
      previewUrlsRef.current = [];
      if (savedUrlRef.current) URL.revokeObjectURL(savedUrlRef.current);
    },
    [],
  );

  const renderPreviews = useCallback(async (next: PdfSource) => {
    clearPreviews();
    const run = startToolRun(meta.slug, "rendering page previews");
    previewRunRef.current = run;
    setPreviewsBusy(true);
    let doc: Awaited<ReturnType<typeof openPdfDocument>> | null = null;
    try {
      doc = await openPdfDocument(next.bytes, run);
      const total = Math.min(doc.numPages, MAX_PREVIEW_PAGES);
      for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
        run.guard();
        const page = await doc.getPage(pageNumber);
        run.guard();
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(PREVIEW_WIDTH / base.width, PREVIEW_HEIGHT / base.height);
        const canvas = await renderPageToCanvas(page, { scale: Math.max(0.1, scale) }, run);
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
        canvas.width = 0;
        canvas.height = 0;
        run.guard();
        if (!blob) throw new Error("Couldn't draw a page preview.");
        const url = URL.createObjectURL(blob);
        previewUrlsRef.current.push(url);
        const rotation = ((page.rotate % 360) + 360) % 360;
        setPreviews((current) => [...current, { page: pageNumber, url, width: base.width, height: base.height, rotation }]);
      }
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setPreviewError(pdfErrorMessage(caught));
    } finally {
      await closePdfDocument(doc);
      run.finish();
      if (!run.cancelled) setPreviewsBusy(false);
    }
  }, [clearPreviews]);

  const loadFile = useCallback(
    async (file: File) => {
      setLoadError(null);
      setError(null);
      clearSaved();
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
        const next: PdfSource = { name: file.name, size: file.size, bytes, pageCount: doc.getPageCount() };
        setSource(next);
        setSettings(DEFAULT_SETTINGS);
        run.finish();
        void renderPreviews(next);
      } catch (caught) {
        if (isRunCancelled(caught) || run.cancelled) return;
        setLoadError(pdfErrorMessage(caught));
        run.finish();
      }
    },
    [clearSaved, renderPreviews],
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

  const resetSource = () => {
    clearPreviews();
    clearSaved();
    setSource(null);
    setError(null);
    setLoadError(null);
    setSettings(DEFAULT_SETTINGS);
  };

  const plan = useMemo((): { pages?: number[]; error?: string } => {
    if (!source) return {};
    try {
      return { pages: parseRangeList(settings.pagesSpec, source.pageCount) };
    } catch (caught) {
      return { error: caught instanceof Error ? caught.message : "That page range doesn't make sense." };
    }
  }, [settings.pagesSpec, source]);

  const cropValid =
    settings.crop.left + settings.crop.right < 100 &&
    settings.crop.top + settings.crop.bottom < 100 &&
    Object.values(settings.crop).every((value) => Number.isFinite(value) && value >= 0 && value <= 95);
  const hasCrop = Object.values(settings.crop).some((value) => value > 0);
  const nothingToDo = settings.rotate === 0 && !hasCrop && (settings.mode === "crop" || settings.paper === "match");
  const canRun = Boolean(source && plan.pages && !plan.error && cropValid && !busy);

  const run = async () => {
    if (!source || !plan.pages || !canRun) return;
    const job = startToolRun(meta.slug, "rotating and resizing PDF pages");
    setBusy(true);
    setError(null);
    clearSaved();
    try {
      const doc = await loadPdfDocument(source.bytes);
      job.guard();
      const selected = new Set(plan.pages);
      const total = doc.getPageCount();
      for (let index = 0; index < total; index += 1) {
        if (!selected.has(index + 1)) continue;
        job.guard();
        const page = doc.getPage(index);
        const crop = hasCrop ? settings.crop : null;
        if (settings.mode === "crop") {
          transformPdfPage(page, {
            paper: "match",
            rotate: settings.rotate,
            crop,
          });
        } else {
          transformPdfPage(page, {
            paper: settings.paper,
            orientation: settings.orientation,
            scale: settings.scale,
            rotate: settings.rotate,
            crop,
          });
        }
      }
      job.guard();
      const bytes = await savePdfDocument(doc);
      job.guard();
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy], { type: "application/pdf" });
      const suffix = settings.mode === "crop" ? "cropped" : "resized";
      const name = `${safeStem(source.name, "document")}-${suffix}.pdf`;
      const url = URL.createObjectURL(blob);
      savedUrlRef.current = url;
      setSaved({ blob, name, size: blob.size, pages: total, url });
      downloadBlob(blob, name);
    } catch (caught) {
      if (isRunCancelled(caught) || job.cancelled) return;
      setError(pdfErrorMessage(caught));
    } finally {
      job.finish();
      if (!job.cancelled) setBusy(false);
    }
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
            title="Drop a PDF to crop, rotate or resize its pages"
            hint=".pdf · up to 150 MB · stays on this device"
            icon={<Crop size={18} strokeWidth={2.2} aria-hidden="true" />}
            onSample={() => void loadSample()}
            sampleLabel="Try it with a 4-page sample PDF"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            Trim margins or keep a region with the crop box, rotate pages in 90° steps, or fit every page to A4, Letter, Legal,
            A3 or A5 — text stays selectable.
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

  const selectedCount = plan.pages?.length ?? 0;
  const cropSpanX = 100 - settings.crop.left - settings.crop.right;
  const cropSpanY = 100 - settings.crop.top - settings.crop.bottom;
  const liveSummary =
    settings.mode === "crop"
      ? `${hasCrop ? `Keep ${cropSpanX.toFixed(0)}% × ${cropSpanY.toFixed(0)}% of each page` : "No crop box set"}${settings.rotate ? ` · rotate ${settings.rotate}° clockwise` : ""}`
      : `${settings.paper === "match" ? "Keep page size" : `Fit to ${PAPER_SIZES.find((paper) => paper.id === settings.paper)?.label ?? settings.paper}`} (${settings.orientation})${settings.paper !== "match" ? ` · ${settings.scale}` : ""}${hasCrop ? ` · crop ${cropSpanX.toFixed(0)}% × ${cropSpanY.toFixed(0)}%` : ""}${settings.rotate ? ` · rotate ${settings.rotate}°` : ""}`;

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(310px,0.9fr)]">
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
            <button type="button" className="btn btn-ghost shrink-0 px-2.5 py-1.5 text-[12px]" onClick={resetSource} disabled={busy}>
              <X size={13} aria-hidden="true" />
              Different PDF
            </button>
          </section>

          <section className="panel overflow-hidden" aria-label="Page previews">
            <div className="flex items-center justify-between gap-2 border-b border-rule-soft px-4 py-2.5">
              <p className="field-label">Page previews</p>
              {previewsBusy && (
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                  <LoaderCircle size={12} className="animate-spin" aria-hidden="true" /> Rendering
                </span>
              )}
            </div>
            <div className="max-h-[28rem] overflow-auto p-4">
              {previewError && <Notice tone="error">{previewError}</Notice>}
              {previews.length === 0 && !previewError ? (
                <p className="py-10 text-center text-[12.5px] text-mute">Rendering thumbnails with the local PDF worker…</p>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                  {previews.map((preview) => (
                    <figure key={preview.page} className="overflow-hidden rounded-[3px] border border-rule bg-[#050807]" data-testid={`page-preview-${preview.page}`}>
                      <div className="flex h-32 items-center justify-center p-2">
                        <img loading="lazy" decoding="async" src={preview.url} alt={`Page ${preview.page} preview`} className="max-h-full max-w-full object-contain shadow" />
                      </div>
                      <figcaption className="flex items-center justify-between gap-1 border-t border-rule-soft px-2 py-1.5 font-mono text-[9.5px] uppercase tracking-[0.08em] text-mute">
                        <span>Page {preview.page}</span>
                        <span>{Math.round(pointsToMm(preview.width))} × {Math.round(pointsToMm(preview.height))} mm</span>
                      </figcaption>
                    </figure>
                  ))}
                </div>
              )}
            </div>
            {source.pageCount > MAX_PREVIEW_PAGES && (
              <p className="border-t border-rule-soft px-4 py-2 text-[11.5px] text-amber">
                Showing previews for the first {MAX_PREVIEW_PAGES} pages only — the settings still apply to every selected page.
              </p>
            )}
          </section>

          <Notice tone="info">
            <p className="font-medium">How the crop and resize work</p>
            <p className="mt-1 text-paper-dim">
              Cropping keeps a percentage region measured from the top-left of the page as it is displayed (after any existing
              rotation), trims the page box to that region and shifts the content, so the crop sticks when you open the file
              anywhere. Rotating adds 90° turns to the page&apos;s <code className="font-mono text-[11.5px] text-paper">/Rotate</code>.{" "}
              Resizing scales the page content to the chosen paper size and centres it (fit) or stretches it to fill. Text stays
              vector and selectable; form fields and annotations are not moved or scaled.
            </p>
          </Notice>
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="Crop, rotate and resize settings">
            <div className="flex items-center gap-2">
              <Crop size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Crop, rotate &amp; resize</p>
            </div>

            <p className="field-label mt-4">What to do</p>
            <div className="seg mt-2 grid-cols-2" role="group" aria-label="Operation">
              <button
                type="button"
                className="seg-btn"
                aria-pressed={settings.mode === "crop"}
                onClick={() => setSettings((current) => ({ ...current, mode: "crop" }))}
                data-testid="mode-crop"
              >
                Crop &amp; rotate
              </button>
              <button
                type="button"
                className="seg-btn"
                aria-pressed={settings.mode === "resize"}
                onClick={() => setSettings((current) => ({ ...current, mode: "resize" }))}
                data-testid="mode-resize"
              >
                Resize to paper
              </button>
            </div>

            <label htmlFor="pdf-resize-pages" className="field-label mt-4">
              Pages
            </label>
            <input
              id="pdf-resize-pages"
              type="text"
              value={settings.pagesSpec}
              onChange={(event) => setSettings((current) => ({ ...current, pagesSpec: event.target.value }))}
              placeholder="all or 1-3,5"
              className="input-dark mt-1.5 w-full font-mono text-[12.5px]"
              data-testid="resize-pages"
            />
            {plan.error ? (
              <p className="mt-1.5 text-[11.5px] text-flame">{plan.error}</p>
            ) : (
              <p className="hint mt-1.5">
                {selectedCount} of {source.pageCount} {source.pageCount === 1 ? "page" : "pages"} selected · use all, a range like 1-3, or a list like 1,4,7
              </p>
            )}

            <p className="field-label mt-4">Rotate clockwise</p>
            <div className="mt-2 grid grid-cols-4 gap-2" role="group" aria-label="Rotate pages">
              {([0, 90, 180, 270] as const).map((angle) => (
                <button
                  key={angle}
                  type="button"
                  aria-pressed={settings.rotate === angle}
                  onClick={() => setSettings((current) => ({ ...current, rotate: angle }))}
                  data-testid={`rotate-${angle}`}
                  className={`btn justify-center px-2 py-2 text-[12px] ${settings.rotate === angle ? "btn-primary" : "btn-secondary"}`}
                >
                  {angle === 0 ? "None" : `${angle}°`}
                </button>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="btn btn-ghost px-2.5 py-1.5 text-[12px]" onClick={() => setSettings((current) => ({ ...current, rotate: ((current.rotate + 270) % 360) as Settings["rotate"] }))}>
                <RotateCcw size={13} aria-hidden="true" /> Turn left
              </button>
              <button type="button" className="btn btn-ghost px-2.5 py-1.5 text-[12px]" onClick={() => setSettings((current) => ({ ...current, rotate: ((current.rotate + 90) % 360) as Settings["rotate"] }))}>
                <RotateCw size={13} aria-hidden="true" /> Turn right
              </button>
            </div>

            <p className="field-label mt-4">Crop (percent of each page)</p>
            <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Crop presets">
              {CROP_PRESETS.map((preset) => {
                const active =
                  preset.crop.left === settings.crop.left &&
                  preset.crop.top === settings.crop.top &&
                  preset.crop.right === settings.crop.right &&
                  preset.crop.bottom === settings.crop.bottom;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSettings((current) => ({ ...current, crop: { ...preset.crop } }))}
                    data-testid={`crop-preset-${preset.id}`}
                    className={`rounded-[3px] border px-2 py-1 font-mono text-[10px] uppercase tracking-[0.06em] transition ${
                      active ? "border-flame bg-flame/10 text-paper" : "border-rule bg-ink-2/50 text-paper-dim hover:border-mute"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 grid grid-cols-4 gap-2">
              {(["left", "top", "right", "bottom"] as const).map((edge) => (
                <div key={edge}>
                  <label htmlFor={`crop-${edge}`} className="field-label text-[9.5px]">
                    {edge}
                  </label>
                  <input
                    id={`crop-${edge}`}
                    type="number"
                    min={0}
                    max={95}
                    step={1}
                    value={settings.crop[edge]}
                    onChange={(event) =>
                      setSettings((current) => ({ ...current, crop: { ...current.crop, [edge]: Math.max(0, Math.min(95, Number(event.target.value) || 0)) } }))
                    }
                    className="input-dark mt-1 w-full px-2 py-1.5 font-mono text-[12px]"
                    data-testid={`crop-${edge}`}
                  />
                </div>
              ))}
            </div>
            {!cropValid && <p className="mt-1.5 text-[11.5px] text-flame">Opposite crop edges must add up to less than 100%.</p>}
            <p className="hint mt-2">A crop or resize replaces any crop box the PDF already carries; rotate-only leaves it untouched.</p>

            {settings.mode === "resize" && (
              <>
                <p className="field-label mt-4">Paper size</p>
                <div className="mt-2 grid grid-cols-2 gap-2" role="group" aria-label="Paper size">
                  {PAPER_SIZES.map((paper) => (
                    <button
                      key={paper.id}
                      type="button"
                      aria-pressed={settings.paper === paper.id}
                      onClick={() => setSettings((current) => ({ ...current, paper: paper.id }))}
                      data-testid={`paper-${paper.id}`}
                      className={`rounded-[3px] border px-3 py-2 text-left transition ${
                        settings.paper === paper.id ? "border-flame bg-flame/10" : "border-rule bg-ink-2/50 hover:border-mute"
                      }`}
                    >
                      <span className="block text-[12.5px] font-semibold text-paper">{paper.label}</span>
                      <span className="mt-0.5 block font-mono text-[10px] uppercase tracking-[0.08em] text-mute">
                        {paper.id === "match" ? "No resizing" : `${Math.round(pointsToMm(paper.width))} × ${Math.round(pointsToMm(paper.height))} mm`}
                      </span>
                    </button>
                  ))}
                </div>

                <p className="field-label mt-4">Orientation</p>
                <div className="seg mt-2 grid-cols-3" role="group" aria-label="Orientation">
                  {(["auto", "portrait", "landscape"] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      className="seg-btn"
                      aria-pressed={settings.orientation === value}
                      onClick={() => setSettings((current) => ({ ...current, orientation: value }))}
                      data-testid={`orientation-${value}`}
                    >
                      {value === "auto" ? "Auto" : value === "portrait" ? "Portrait" : "Landscape"}
                    </button>
                  ))}
                </div>

                <p className="field-label mt-4">Scaling</p>
                <div className="seg mt-2 grid-cols-2" role="group" aria-label="Scaling">
                  <button
                    type="button"
                    className="seg-btn"
                    aria-pressed={settings.scale === "fit"}
                    onClick={() => setSettings((current) => ({ ...current, scale: "fit" }))}
                    data-testid="scale-fit"
                  >
                    Fit (keep proportions)
                  </button>
                  <button
                    type="button"
                    className="seg-btn"
                    aria-pressed={settings.scale === "stretch"}
                    onClick={() => setSettings((current) => ({ ...current, scale: "stretch" }))}
                    data-testid="scale-stretch"
                  >
                    Stretch to fill
                  </button>
                </div>
                <p className="hint mt-1.5">Fit adds white margins where the shapes differ; stretch can distort the page.</p>
              </>
            )}

            <div className="mt-4 rounded-[3px] border border-rule bg-ink-2/50 px-3 py-2.5 text-[12.5px] leading-relaxed text-paper-dim" data-testid="resize-summary">
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">Applies to {selectedCount} of {source.pageCount} {source.pageCount === 1 ? "page" : "pages"}</span>
              <p className="mt-1">{liveSummary}</p>
              {settings.mode === "resize" && settings.paper === "match" && (
                <p className="mt-1 text-amber">Pick a paper size other than Keep original to change the page size.</p>
              )}
            </div>

            <button
              type="button"
              className="btn btn-primary mt-4 w-full justify-center px-3 py-2.5 text-[13px]"
              onClick={() => void run()}
              disabled={!canRun || nothingToDo}
              data-testid="resize-apply"
            >
              {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
              {settings.mode === "crop" ? "Apply crop & rotation" : "Resize and save PDF"}
            </button>
            {nothingToDo && <p className="mt-1.5 text-center text-[11.5px] text-mute">Choose a crop, rotation or paper size to enable saving.</p>}

            {saved && (
              <div className="mt-4 rounded-[3px] border border-mint/35 bg-mint/5 px-3 py-2.5" data-testid="resize-saved">
                <p className="flex items-center gap-2 text-[12.5px] font-semibold text-mint">
                  <Download size={14} aria-hidden="true" /> Saved {saved.name} · {saved.pages} {saved.pages === 1 ? "page" : "pages"} · {formatBytes(saved.size)}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button type="button" className="btn btn-secondary px-2.5 py-1.5 text-[12px]" onClick={() => downloadBlob(saved.blob, saved.name)}>
                    <Download size={13} aria-hidden="true" /> Download again
                  </button>
                  <a
                    className="btn btn-ghost px-2.5 py-1.5 text-[12px]"
                    href={saved.url}
                    target="_blank"
                    rel="noreferrer"
                    data-testid="resize-open"
                  >
                    Open in a new tab
                  </a>
                </div>
              </div>
            )}
            {error && (
              <Notice tone="error" className="mt-3">
                {error}
              </Notice>
            )}
          </section>

          <Notice tone="warn">
            <p className="font-medium">Honest notes</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
              <li>Cropping removes the hidden area from the page box rather than deleting content streams; a determined tool could still find objects outside the box. Don&apos;t use it as redaction.</li>
              <li>Resizing scales page content streams; annotations, form fields, links and embedded attachments stay at their old coordinates.</li>
              <li>Each page is scaled to the selected paper independently — mixed-orientation documents keep their orientation under Auto.</li>
              <li>Caps: 150 MB per PDF and {MAX_PREVIEW_PAGES} page previews. Password-protected PDFs can&apos;t be opened here.</li>
            </ul>
          </Notice>
        </aside>
      </div>
    </ToolFrame>
  );
}
