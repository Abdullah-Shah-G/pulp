import { useCallback, useEffect, useRef, useState } from "react";
import { Download, FileText, Image as ImageIcon, LoaderCircle, Minimize2, Sparkles, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadBlob, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { pdfErrorMessage } from "../../lib/pdf";
import { buildRasterPdf, optimisePdfImages, type OptimiseResult } from "../../lib/pdfCompress";
import { closePdfDocument, openPdfDocument, renderPageToCanvas, type PDFDocumentProxy } from "../../lib/pdfjs";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("compress-pdf")!;
const MAX_BYTES = 150 * 1024 * 1024;
const MAX_PAGE_PIXELS = 40_000_000;
const DPI_OPTIONS = [72, 110, 150, 200] as const;

type Mode = "rasterise" | "optimise";

interface PdfSource {
  name: string;
  size: number;
  bytes: Uint8Array;
  pageCount: number;
}

interface Outcome {
  smaller: boolean;
  before: number;
  after: number;
  message: string;
  blob?: Blob;
  name?: string;
  url?: string;
  optimise?: OptimiseResult;
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          reject(new Error("Couldn't encode a JPEG in this browser."));
          return;
        }
        try {
          const buffer = await blob.arrayBuffer();
          const out = new Uint8Array(buffer.byteLength);
          out.set(new Uint8Array(buffer));
          resolve(out);
        } catch (caught) {
          reject(new Error("Couldn't read the encoded JPEG bytes.", { cause: caught }));
        }
      },
      "image/jpeg",
      quality,
    );
  });
}

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Draw a noisy two-page "scan" PDF locally so compression can be tried without a real file. */
async function createSampleScanPdf(): Promise<File> {
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const canvas = document.createElement("canvas");
  canvas.width = 850;
  canvas.height = 1100;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available in this browser.");
  let state = 0x1234567;
  const pages: Uint8Array[] = [];
  for (let page = 0; page < 2; page += 1) {
    const gradient = ctx.createLinearGradient(0, 0, 850, 1100);
    gradient.addColorStop(0, page === 0 ? "#f4f1e6" : "#e8eef0");
    gradient.addColorStop(1, "#cfd8d4");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 850, 1100);
    // Fine grain so a PNG of the page is heavy and JPEG re-encoding clearly wins.
    const grain = ctx.getImageData(0, 0, 850, 1100);
    for (let index = 0; index < grain.data.length; index += 4) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      state >>>= 0;
      const delta = ((state & 0xff) - 128) * 0.22;
      grain.data[index] = Math.max(0, Math.min(255, grain.data[index]! + delta));
      grain.data[index + 1] = Math.max(0, Math.min(255, grain.data[index + 1]! + delta));
      grain.data[index + 2] = Math.max(0, Math.min(255, grain.data[index + 2]! + delta));
    }
    ctx.putImageData(grain, 0, 0);
    ctx.fillStyle = "#0c100f";
    ctx.font = "700 44px sans-serif";
    ctx.fillText(page === 0 ? "Field notes — scanned page 1" : "Field notes — scanned page 2", 64, 110);
    ctx.font = "400 20px sans-serif";
    for (let line = 0; line < 16; line += 1) {
      ctx.fillStyle = `rgba(12, 16, 15, ${line % 3 === 0 ? 0.82 : 0.6})`;
      ctx.fillText(
        `Line ${line + 1}: observations recorded on the trail with mixed grain and lighting noise.`,
        64,
        180 + line * 52,
      );
    }
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => (value ? resolve(value) : reject(new Error("Couldn't draw the sample scan."))), "image/png");
    });
    pages.push(new Uint8Array(await blob.arrayBuffer()));
  }
  canvas.width = 0;
  canvas.height = 0;
  for (const png of pages) {
    const image = await doc.embedPng(png);
    const pdfPage = doc.addPage([595.28, 841.89]);
    pdfPage.drawImage(image, { x: 0, y: 0, width: 595.28, height: 841.89 });
  }
  doc.setTitle("All For One sample scan");
  doc.setCreator("All For One");
  const bytes = await doc.save({ useObjectStreams: false });
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy], "allforone-sample-scan.pdf", { type: "application/pdf", lastModified: Date.now() });
}

export default function CompressPdfTool() {
  const [source, setSource] = useState<PdfSource | null>(null);
  const [mode, setMode] = useState<Mode>("rasterise");
  const [quality, setQuality] = useState(72);
  const [dpi, setDpi] = useState<number>(110);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const savedUrlRef = useRef<string | null>(null);

  const clearOutcome = useCallback(() => {
    if (savedUrlRef.current) URL.revokeObjectURL(savedUrlRef.current);
    savedUrlRef.current = null;
    setOutcome(null);
    setError(null);
    setProgress(null);
  }, []);

  useEffect(
    () => () => {
      if (savedUrlRef.current) URL.revokeObjectURL(savedUrlRef.current);
    },
    [],
  );

  const loadFile = useCallback(
    async (file: File) => {
      setLoadError(null);
      clearOutcome();
      if (file.size > MAX_BYTES) {
        setLoadError("That PDF is larger than 150 MB. Try splitting it first.");
        return;
      }
      const run = startToolRun(meta.slug, "reading a PDF");
      setBusy(true);
      let doc: PDFDocumentProxy | null = null;
      try {
        const bytes = await readBytes(file);
        run.guard();
        doc = await openPdfDocument(bytes, run);
        run.guard();
        const pageCount = doc.numPages;
        setSource({ name: file.name, size: file.size, bytes, pageCount });
      } catch (caught) {
        if (isRunCancelled(caught) || run.cancelled) return;
        setLoadError(pdfErrorMessage(caught));
      } finally {
        await closePdfDocument(doc);
        run.finish();
        if (!run.cancelled) setBusy(false);
      }
    },
    [clearOutcome],
  );

  const loadSample = async () => {
    if (sampleBusy || busy) return;
    const run = startToolRun(meta.slug, "drawing a sample scanned PDF");
    setSampleBusy(true);
    setLoadError(null);
    try {
      const file = await createSampleScanPdf();
      run.guard();
      run.finish();
      await loadFile(file);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setLoadError(caught instanceof Error ? caught.message : "Couldn't prepare the sample scan.");
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  const resetSource = () => {
    clearOutcome();
    setSource(null);
    setLoadError(null);
  };

  const compress = async () => {
    if (!source || busy) return;
    const run = startToolRun(meta.slug, "compressing a PDF");
    setBusy(true);
    setError(null);
    clearOutcome();
    const qualityValue = quality / 100;
    try {
      if (mode === "rasterise") {
        const scale = dpi / 72;
        let doc: PDFDocumentProxy | null = null;
        try {
          doc = await openPdfDocument(source.bytes, run);
          const rasterPages: Array<{ widthPx: number; heightPx: number; widthPt: number; heightPt: number; jpeg: Uint8Array }> = [];
          for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
            run.guard();
            setProgress(`Rendering page ${pageNumber} of ${doc.numPages} at ${dpi} dpi…`);
            const page = await doc.getPage(pageNumber);
            run.guard();
            const base = page.getViewport({ scale: 1 });
            const target = page.getViewport({ scale });
            const widthPx = Math.floor(target.width);
            const heightPx = Math.floor(target.height);
            if (widthPx * heightPx > MAX_PAGE_PIXELS) {
              throw new Error(
                `Page ${pageNumber} would need a ${widthPx} × ${heightPx} px image at ${dpi} dpi — too large. Pick a lower DPI.`,
              );
            }
            const canvas = await renderPageToCanvas(page, { scale }, run);
            run.guard();
            setProgress(`Encoding page ${pageNumber} of ${doc.numPages} as JPEG…`);
            const jpeg = await canvasToJpeg(canvas, qualityValue);
            canvas.width = 0;
            canvas.height = 0;
            run.guard();
            rasterPages.push({ widthPx, heightPx, widthPt: base.width, heightPt: base.height, jpeg });
            await yieldToBrowser();
          }
          setProgress("Rebuilding the PDF with the compressed pages…");
          await yieldToBrowser();
          run.guard();
          const bytes = await buildRasterPdf({ pages: rasterPages });
          run.guard();
          const before = source.bytes.length;
          const after = bytes.length;
          if (after >= before) {
            setOutcome({
              smaller: false,
              before,
              after,
              message: `Rasterising at ${dpi} dpi / ${quality}% quality gave ${formatBytes(after)}, which is not smaller than the original ${formatBytes(before)}. No download was offered — try a lower DPI or quality.`,
            });
            return;
          }
          const copy = new Uint8Array(bytes.byteLength);
          copy.set(bytes);
          const blob = new Blob([copy], { type: "application/pdf" });
          const name = `${safeStem(source.name, "document")}-compressed.pdf`;
          const url = URL.createObjectURL(blob);
          savedUrlRef.current = url;
          downloadBlob(blob, name);
          setOutcome({
            smaller: true,
            before,
            after,
            blob,
            name,
            url,
            message: `Rasterised ${rasterPages.length} ${rasterPages.length === 1 ? "page" : "pages"} at ${dpi} dpi / ${quality}% JPEG quality. Text on the pages is now part of the images.`,
          });
        } finally {
          await closePdfDocument(doc);
        }
      } else {
        setProgress("Scanning image XObjects for Flate bitmaps to re-encode…");
        await yieldToBrowser();
        run.guard();
        const result = await optimisePdfImages(source.bytes, {
          quality: qualityValue,
          encodeJpeg: async (rgba, width, height) => {
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("Canvas is not available in this browser.");
            ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
            const bytes = await canvasToJpeg(canvas, qualityValue);
            canvas.width = 0;
            canvas.height = 0;
            return { width, height, bytes };
          },
        });
        run.guard();
        const before = result.beforeBytes;
        const after = result.afterBytes;
        if (after >= before || result.recompressed === 0) {
          const keptNote = result.kept > 0 ? " (" + result.kept + " kept as they were)" : "";
          const sizeNote = after >= before ? " Re-saving would be " + formatBytes(after) + " vs " + formatBytes(before) + "." : "";
          const message =
            result.recompressed === 0
              ? "No images could be made smaller" + keptNote + ". Text and vector content are not changed by this mode, so there is nothing to offer here." + sizeNote + " Try Rasterise pages for scans, or a lower quality."
              : "Re-encoding " + result.recompressed + " image(s) still leaves the PDF at " + formatBytes(after) + " vs " + formatBytes(before) + ". No download was offered.";
          setOutcome({
            smaller: false,
            before,
            after,
            optimise: result,
            message,
          });
          return;
        }
        const copy = new Uint8Array(result.bytes.byteLength);
        copy.set(result.bytes);
        const blob = new Blob([copy], { type: "application/pdf" });
        const name = `${safeStem(source.name, "document")}-compressed.pdf`;
        const url = URL.createObjectURL(blob);
        savedUrlRef.current = url;
        downloadBlob(blob, name);
        setOutcome({
          smaller: true,
          before,
          after,
          blob,
          name,
          url,
          optimise: result,
          message: `Re-encoded ${result.recompressed} Flate ${result.recompressed === 1 ? "image" : "images"} as JPEG at ${quality}% quality. Text stays selectable; JPEG images and vector content were left as they were.`,
        });
      }
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(pdfErrorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) {
        setBusy(false);
        setProgress(null);
      }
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
            title="Drop a PDF to make it smaller"
            hint=".pdf · up to 150 MB · two honest modes · stays on this device"
            icon={<Minimize2 size={18} strokeWidth={2.2} aria-hidden="true" />}
            onSample={() => void loadSample()}
            sampleLabel="Try it with a 2-page sample scanned PDF"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            Rasterise pages into JPEG images for scans (text becomes an image), or re-encode large Flate images while keeping
            text selectable. If the result isn&apos;t smaller, the tool says so and offers no download.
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
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.08fr)_minmax(310px,0.92fr)]">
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

          {outcome ? (
            <section className="panel overflow-hidden" aria-label="Compression result" data-testid="compress-result">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-2.5">
                <p className="field-label">Result</p>
                <span className={`rounded-[2px] border px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.08em] ${outcome.smaller ? "border-mint/40 bg-mint/10 text-mint" : "border-amber/40 bg-amber/10 text-amber"}`} data-testid="compress-verdict">
                  {outcome.smaller ? "Smaller" : "Not smaller — no download"}
                </span>
              </div>
              <div className="flex flex-col gap-3 p-4">
                <div className="grid grid-cols-3 gap-2" data-testid="compress-numbers">
                  <div className="rounded-[3px] border border-rule bg-ink-2/45 px-3 py-2.5">
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">Before</p>
                    <p className="mt-1 font-mono text-[13px] text-paper">{formatBytes(outcome.before)}</p>
                  </div>
                  <div className="rounded-[3px] border border-rule bg-ink-2/45 px-3 py-2.5">
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">After</p>
                    <p className="mt-1 font-mono text-[13px] text-paper">{formatBytes(outcome.after)}</p>
                  </div>
                  <div className="rounded-[3px] border border-rule bg-ink-2/45 px-3 py-2.5">
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">Saved</p>
                    <p className={`mt-1 font-mono text-[13px] ${outcome.smaller ? "text-mint" : "text-amber"}`}>
                      {outcome.smaller ? `${Math.max(0, Math.round((1 - outcome.after / outcome.before) * 100))}%` : "0%"}
                    </p>
                  </div>
                </div>
                <p className={`text-[12.5px] leading-relaxed ${outcome.smaller ? "text-paper-dim" : "text-amber"}`} data-testid="compress-message">
                  {outcome.message}
                </p>

                {outcome.optimise && outcome.optimise.images.length > 0 && (
                  <div className="overflow-hidden rounded-[3px] border border-rule">
                    <table className="w-full border-collapse text-left text-[11.5px]" data-testid="compress-images">
                      <thead>
                        <tr className="border-b border-rule-soft bg-ink-2/60 font-mono text-[9.5px] uppercase tracking-[0.08em] text-mute">
                          <th className="px-2.5 py-1.5 font-medium">Image</th>
                          <th className="px-2.5 py-1.5 font-medium">Page</th>
                          <th className="px-2.5 py-1.5 font-medium">Before</th>
                          <th className="px-2.5 py-1.5 font-medium">After</th>
                          <th className="px-2.5 py-1.5 font-medium">Result</th>
                        </tr>
                      </thead>
                      <tbody>
                        {outcome.optimise.images.map((image, index) => (
                          <tr key={`${image.name}-${image.page}-${index}`} className="border-b border-rule-soft last:border-0">
                            <td className="px-2.5 py-1.5 font-mono text-[11px] text-paper">{image.name}</td>
                            <td className="px-2.5 py-1.5 font-mono text-[11px] text-mute">{image.page}</td>
                            <td className="px-2.5 py-1.5 font-mono text-[11px] text-paper-dim">{formatBytes(image.before)}</td>
                            <td className="px-2.5 py-1.5 font-mono text-[11px] text-paper-dim">{formatBytes(image.after)}</td>
                            <td className={`px-2.5 py-1.5 text-[11px] ${image.action === "recompressed" ? "text-mint" : "text-mute"}`}>
                              {image.action === "recompressed" ? "Re-encoded as JPEG" : image.reason ?? "Kept"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {outcome.smaller && outcome.blob && outcome.name && (
                  <div className="rounded-[3px] border border-mint/35 bg-mint/5 px-3 py-2.5" data-testid="compress-saved">
                    <p className="flex items-center gap-2 text-[12.5px] font-semibold text-mint">
                      <Download size={14} aria-hidden="true" /> Saved {outcome.name}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button type="button" className="btn btn-secondary px-2.5 py-1.5 text-[12px]" onClick={() => downloadBlob(outcome.blob!, outcome.name!)}>
                        <Download size={13} aria-hidden="true" /> Download again
                      </button>
                      <a className="btn btn-ghost px-2.5 py-1.5 text-[12px]" href={outcome.url ?? "#"} target="_blank" rel="noreferrer" data-testid="compress-open">
                        Open in a new tab
                      </a>
                    </div>
                  </div>
                )}
                {error && (
                  <Notice tone="error">
                    <span data-testid="compress-error">{error}</span>
                  </Notice>
                )}
              </div>
            </section>
          ) : (
            <Notice tone="info">
              <p className="font-medium">{mode === "rasterise" ? "Rasterise pages (best for scans)" : "Re-encode images (keeps text)"}</p>
              {mode === "rasterise" ? (
                <p className="mt-1 text-paper-dim">
                  Every page is rendered with the local pdf.js worker and written into a new PDF as a single JPEG image at the
                  chosen DPI and quality. Text, links, forms and vectors become part of the page picture — selectable text is
                  lost. Pick 110–150 dpi for readable scans; 72 dpi is small but soft.
                </p>
              ) : (
                <p className="mt-1 text-paper-dim">
                  The tool walks each page&apos;s image XObjects (including nested form XObjects) and re-encodes large 8-bit
                  Flate/uncompressed gray, RGB or CMYK bitmaps as JPEG at the chosen quality, replacing the stream in place so text,
                  vector drawings, links and bookmarks stay exactly as they were. Images that are already JPEG, use an unsupported
                  filter, or wouldn&apos;t get smaller are kept and listed with the reason. Transparency masks (SMask) are
                  re-attached to the re-encoded image.
                </p>
              )}
            </Notice>
          )}
          {!outcome && error && (
            <Notice tone="error">
              <span data-testid="compress-error">{error}</span>
            </Notice>
          )}
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="Compression settings">
            <div className="flex items-center gap-2">
              <Minimize2 size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Compression</p>
            </div>

            <p className="field-label mt-4">Mode</p>
            <div className="mt-2 grid gap-2" role="group" aria-label="Compression mode">
              <button
                type="button"
                aria-pressed={mode === "rasterise"}
                onClick={() => {
                  setMode("rasterise");
                  clearOutcome();
                }}
                data-testid="compress-mode-rasterise"
                className={`rounded-[3px] border px-3 py-2.5 text-left transition ${
                  mode === "rasterise" ? "border-flame bg-flame/10" : "border-rule bg-ink-2/50 hover:border-mute"
                }`}
              >
                <span className="flex items-center gap-2 text-[12.5px] font-semibold text-paper">
                  <ImageIcon size={13} aria-hidden="true" /> Rasterise pages
                </span>
                <span className="mt-0.5 block text-[11.5px] leading-snug text-paper-dim">
                  For scans and image-heavy PDFs. Text becomes an image — smallest files.
                </span>
              </button>
              <button
                type="button"
                aria-pressed={mode === "optimise"}
                onClick={() => {
                  setMode("optimise");
                  clearOutcome();
                }}
                data-testid="compress-mode-optimise"
                className={`rounded-[3px] border px-3 py-2.5 text-left transition ${
                  mode === "optimise" ? "border-flame bg-flame/10" : "border-rule bg-ink-2/50 hover:border-mute"
                }`}
              >
                <span className="flex items-center gap-2 text-[12.5px] font-semibold text-paper">
                  <FileText size={13} aria-hidden="true" /> Re-encode images
                </span>
                <span className="mt-0.5 block text-[11.5px] leading-snug text-paper-dim">
                  Keeps text selectable. Re-encodes large Flate bitmaps as JPEG; JPEG images are kept.
                </span>
              </button>
            </div>

            <div className="mt-4">
              <div className="flex items-baseline justify-between gap-2">
                <label htmlFor="compress-quality" className="field-label">
                  JPEG quality
                </label>
                <span className="font-mono text-[10.5px] tabular-nums text-mute" data-testid="compress-quality-value">
                  {quality}%
                </span>
              </div>
              <input
                id="compress-quality"
                type="range"
                min={30}
                max={95}
                step={1}
                value={quality}
                onChange={(event) => setQuality(Number(event.currentTarget.value))}
                className="range mt-1.5"
                data-testid="compress-quality"
              />
              <div className="mt-1 flex justify-between font-mono text-[9.5px] uppercase tracking-[0.1em] text-mute">
                <span>30% · smallest</span>
                <span>95% · sharpest</span>
              </div>
            </div>

            {mode === "rasterise" && (
              <>
                <p className="field-label mt-4">Page resolution</p>
                <div className="seg mt-2 grid-cols-4" role="group" aria-label="Page resolution">
                  {DPI_OPTIONS.map((option) => (
                    <button
                      key={option}
                      type="button"
                      className="seg-btn"
                      aria-pressed={dpi === option}
                      onClick={() => setDpi(option)}
                      data-testid={`compress-dpi-${option}`}
                    >
                      {option}
                    </button>
                  ))}
                </div>
                <p className="hint mt-1.5">
                  {dpi} dpi ≈ {Math.round(dpi * 0.36)} px per cm. A Letter page becomes{" "}
                  {Math.round((8.5 * dpi))} × {Math.round((11 * dpi))} px.
                </p>
              </>
            )}

            <div className="mt-4 rounded-[3px] border border-rule bg-ink-2/50 px-3 py-2.5 text-[12px] leading-relaxed text-paper-dim" data-testid="compress-summary">
              {mode === "rasterise" ? (
                <>
                  <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">Will produce</span>
                  <p className="mt-1">
                    {source.pageCount} JPEG {source.pageCount === 1 ? "page" : "pages"} at {dpi} dpi and {quality}% quality, wrapped in a
                    new PDF{source.pageCount > 0 ? ` · about ${formatBytes(source.pageCount * Math.round((8.5 * dpi * 11 * dpi) / 14))}–${formatBytes(source.pageCount * Math.round((8.5 * dpi * 11 * dpi) / 4))} estimated` : ""}.
                  </p>
                </>
              ) : (
                <>
                  <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">Will try</span>
                  <p className="mt-1">
                    Re-encoding 8-bit Flate/uncompressed bitmaps at {quality}% quality. If nothing gets smaller, no download is
                    offered and each image&apos;s reason is listed.
                  </p>
                </>
              )}
            </div>

            <button
              type="button"
              className="btn btn-primary mt-4 w-full justify-center px-3 py-2.5 text-[13px]"
              onClick={() => void compress()}
              disabled={busy || sampleBusy}
              data-testid="compress-run"
            >
              {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Minimize2 size={15} aria-hidden="true" />}
              {mode === "rasterise" ? `Compress to JPEG pages (${dpi} dpi)` : "Re-encode images"}
            </button>

            {progress && (
              <p className="mt-2 text-center font-mono text-[10.5px] uppercase tracking-[0.1em] text-amber" data-testid="compress-progress">
                {progress}
              </p>
            )}
            {busy && <p className="mt-2 text-center font-mono text-[10px] uppercase tracking-[0.1em] text-mute">Going home stops the compression</p>}
          </section>

          <Notice tone="warn">
            <p className="font-medium">Honest notes</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
              <li>Rasterise mode discards selectable text, links, forms, bookmarks and attachments — it replaces each page with one JPEG. Keep the original if you need them.</li>
              <li>Re-encode mode never touches text or vectors and leaves already-JPEG images alone, so a PDF that is mostly JPEGs or text may not shrink at all; the tool then offers no download.</li>
              <li>Re-encoding is lossy and flattens transparency masks into the image&apos;s alpha only where supported; PDFs with complex colour profiles (CMYK/ICC) are converted to plain RGB.</li>
              <li>Every PDF is rendered and encoded on this device. Caps: 150 MB per PDF, 40 megapixels per rasterised page, no page-count limit beyond memory.</li>
            </ul>
          </Notice>

          <div className="flex items-center justify-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-mute">
            <Sparkles size={12} aria-hidden="true" />
            Rendered, encoded and rebuilt on this device
          </div>
        </aside>
      </div>
    </ToolFrame>
  );
}
