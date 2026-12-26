import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, FileText, Images, LoaderCircle, Package, X } from "lucide-react";
import { zipSync } from "fflate";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadBlob, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { loadPdfDocument, pdfErrorMessage } from "../../lib/pdf";
import { extractPdfImages, pdfImageFileName, type PdfImageEntry } from "../../lib/pdfImages";
import { parseRangeList } from "../../lib/ranges";
import { createSamplePdf } from "../../lib/samplePdf";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("pdf-extract-images")!;
const MAX_BYTES = 150 * 1024 * 1024;
const MAX_IMAGES = 200;

interface PdfSource {
  name: string;
  size: number;
  bytes: Uint8Array;
  pageCount: number;
}

interface ExtractResult {
  name: string;
  size: number;
  count: number;
  skipped: number;
  files: string[];
}

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function bmpToPng(blob: Blob): Promise<Blob> {
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is not available in this browser.");
    ctx.drawImage(bitmap, 0, 0);
    const png = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => (value ? resolve(value) : reject(new Error("Couldn't encode a PNG."))), "image/png");
    });
    canvas.width = 0;
    canvas.height = 0;
    return png;
  } catch (caught) {
    throw new Error("A decoded bitmap couldn't be turned into a PNG in this browser.", { cause: caught });
  } finally {
    bitmap?.close();
  }
}

function statusLabel(entry: PdfImageEntry): string {
  if (entry.kind === "unsupported") return "Skipped";
  return entry.kind === "jpeg" ? "JPEG · copied as-is" : "PNG · from Flate bitmap";
}

function entryKey(entry: PdfImageEntry, index: number): string {
  return `${entry.page}-${entry.name}-${entry.refId ?? index}`;
}

const MAX_PREVIEW_BYTES = 4 * 1024 * 1024;

export default function ExtractPdfImagesTool() {
  const [source, setSource] = useState<PdfSource | null>(null);
  const [entries, setEntries] = useState<PdfImageEntry[] | null>(null);
  const [pagesSpec, setPagesSpec] = useState("all");
  const [busy, setBusy] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ExtractResult | null>(null);
  const [thumbs, setThumbs] = useState<Array<{ url: string; label: string }>>([]);
  const [sourceThumbs, setSourceThumbs] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<string | null>(null);

  const urlsRef = useRef<string[]>([]);
  const sourceUrlsRef = useRef<string[]>([]);
  const revokeAll = useCallback(() => {
    for (const url of urlsRef.current) URL.revokeObjectURL(url);
    urlsRef.current = [];
    for (const url of sourceUrlsRef.current) URL.revokeObjectURL(url);
    sourceUrlsRef.current = [];
    setThumbs([]);
    setSourceThumbs({});
  }, []);

  useEffect(
    () => () => {
      for (const url of urlsRef.current) URL.revokeObjectURL(url);
      urlsRef.current = [];
      for (const url of sourceUrlsRef.current) URL.revokeObjectURL(url);
      sourceUrlsRef.current = [];
    },
    [],
  );

  const resetResult = useCallback(() => {
    revokeAll();
    setResult(null);
    setProgress(null);
  }, [revokeAll]);

  const handleBytes = useCallback(
    async (next: PdfSource) => {
      const run = startToolRun(meta.slug, "scanning a PDF for images");
      setBusy(true);
      setError(null);
      resetResult();
      try {
        const doc = await loadPdfDocument(next.bytes);
        run.guard();
        const found = extractPdfImages(doc, { maxImages: MAX_IMAGES });
        run.guard();
        const previewMap: Record<string, string> = {};
        for (const [index, entry] of found.entries()) {
          if (entry.kind === "unsupported" || !entry.bytes || entry.bytes.length > MAX_PREVIEW_BYTES) continue;
          const copy = new Uint8Array(entry.bytes.length);
          copy.set(entry.bytes);
          const url = URL.createObjectURL(new Blob([copy], { type: entry.mime ?? "application/octet-stream" }));
          sourceUrlsRef.current.push(url);
          previewMap[entryKey(entry, index)] = url;
        }
        setSourceThumbs(previewMap);
        setEntries(found);
      } catch (caught) {
        if (isRunCancelled(caught) || run.cancelled) return;
        setError(pdfErrorMessage(caught));
      } finally {
        run.finish();
        if (!run.cancelled) setBusy(false);
      }
    },
    [resetResult],
  );

  const loadFile = useCallback(
    async (file: File) => {
      setLoadError(null);
      resetResult();
      setEntries(null);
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
        setPagesSpec("all");
        run.finish();
        void handleBytes(next);
      } catch (caught) {
        if (isRunCancelled(caught) || run.cancelled) return;
        setLoadError(pdfErrorMessage(caught));
        run.finish();
      }
    },
    [handleBytes, resetResult],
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
    resetResult();
    setEntries(null);
    setSource(null);
    setError(null);
    setLoadError(null);
  };

  const plan = useMemo((): { pages?: Set<number>; error?: string } => {
    if (!source) return {};
    try {
      return { pages: new Set(parseRangeList(pagesSpec, source.pageCount)) };
    } catch (caught) {
      return { error: caught instanceof Error ? caught.message : "That page range doesn't make sense." };
    }
  }, [pagesSpec, source]);

  const selectedEntries = useMemo(() => {
    if (!entries || !plan.pages) return [];
    return entries.filter((entry) => plan.pages!.has(entry.page));
  }, [entries, plan.pages]);

  const extractable = selectedEntries.filter((entry) => entry.kind !== "unsupported");
  const skipped = selectedEntries.length - extractable.length;

  const extract = async () => {
    if (!source || !plan.pages || extracting || busy) return;
    const run = startToolRun(meta.slug, "extracting images from a PDF");
    setExtracting(true);
    setError(null);
    resetResult();
    const createdUrls: string[] = [];
    try {
      const doc = await loadPdfDocument(source.bytes);
      run.guard();
      const list = extractPdfImages(doc, { pages: plan.pages, maxImages: MAX_IMAGES });
      const usable = list.filter((entry) => entry.kind !== "unsupported" && entry.bytes);
      if (usable.length === 0) throw new Error("No images in the selected pages can be extracted here.");
      const files: Record<string, Uint8Array> = {};
      const manifest: Array<Record<string, unknown>> = [];
      const stem = safeStem(source.name, "document");
      let index = 0;
      for (const entry of usable) {
        run.guard();
        setProgress(`Converting image ${index + 1} of ${usable.length}…`);
        await yieldToBrowser();
        run.guard();
        const raw = new Uint8Array(entry.bytes!.byteLength);
        raw.set(entry.bytes!);
        const mime = entry.mime ?? "application/octet-stream";
        let bytes: Uint8Array;
        let blob: Blob;
        let extension: string;
        if (entry.kind === "jpeg") {
          blob = new Blob([raw], { type: "image/jpeg" });
          bytes = raw;
          extension = "jpg";
        } else {
          blob = await bmpToPng(new Blob([raw], { type: mime }));
          run.guard();
          const buffer = await blob.arrayBuffer();
          bytes = new Uint8Array(buffer.byteLength);
          bytes.set(new Uint8Array(buffer));
          extension = "png";
        }
        const namedEntry = { ...entry, extension };
        const fileName = pdfImageFileName(namedEntry, index, stem);
        files[fileName] = bytes;
        manifest.push({
          file: fileName,
          page: entry.page,
          resource: entry.name,
          source: entry.kind === "jpeg" ? "JPEG copied byte-for-byte" : "Flate bitmap decoded to PNG",
          width: entry.width,
          height: entry.height,
          colorSpace: entry.colorSpace,
          hasMask: entry.hasMask,
          note: entry.note ?? null,
        });
        const previewUrl = URL.createObjectURL(blob);
        createdUrls.push(previewUrl);
        urlsRef.current.push(previewUrl);
        setThumbs((current) => [...current, { url: previewUrl, label: fileName }]);
        index += 1;
      }
      run.guard();
      setProgress("Zipping images…");
      await yieldToBrowser();
      run.guard();
      files["images.json"] = new TextEncoder().encode(
        `${JSON.stringify(
          {
            source: source.name,
            pages: [...plan.pages].sort((a, b) => a - b),
            extracted: manifest.length,
            skipped: list.length - usable.length,
            note: "JPEG images are copied as stored. Flate gray/RGB bitmaps are decoded to full-size PNGs without transparency masks. Unsupported images (CMYK, 16-bit, JPX/CCITT filters) are listed as skipped.",
            images: manifest,
          },
          null,
          2,
        )}\n`,
      );
      const zipped = zipSync(files, { level: 0 });
      const copy = new Uint8Array(zipped.length);
      copy.set(zipped);
      const zipBlob = new Blob([copy], { type: "application/zip" });
      const zipName = `allforone-pdf-images-${stem}-${manifest.length}images.zip`;
      downloadBlob(zipBlob, zipName);
      setResult({
        name: zipName,
        size: zipBlob.size,
        count: manifest.length,
        skipped: list.length - usable.length,
        files: Object.keys(files).sort(),
      });
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      for (const url of createdUrls) {
        const at = urlsRef.current.indexOf(url);
        if (at >= 0) urlsRef.current.splice(at, 1);
        URL.revokeObjectURL(url);
      }
      setThumbs((current) => current.filter((item) => !createdUrls.includes(item.url)));
      setError(pdfErrorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) {
        setExtracting(false);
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
            title="Drop a PDF to pull out its embedded images"
            hint=".pdf · up to 150 MB · JPEG copies and decoded bitmaps in a ZIP · stays on this device"
            icon={<Images size={18} strokeWidth={2.2} aria-hidden="true" />}
            onSample={() => void loadSample()}
            sampleLabel="Try it with a 4-page sample PDF"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            Scans the PDF&apos;s image XObjects (including ones nested in forms): JPEGs are copied byte-for-byte, Flate
            gray/RGB bitmaps are decoded to PNG, and anything unsupported is listed honestly as skipped.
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

  const working = busy || extracting;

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
            <button type="button" className="btn btn-ghost shrink-0 px-2.5 py-1.5 text-[12px]" onClick={resetSource} disabled={working}>
              <X size={13} aria-hidden="true" />
              Different PDF
            </button>
          </section>

          <section className="panel overflow-hidden" aria-label="Found images">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-2.5">
              <p className="field-label">Images inside the PDF</p>
              <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-mute" data-testid="pdf-images-count">
                {entries === null
                  ? "Scanning…"
                  : `${selectedEntries.length} found · ${extractable.length} extractable${skipped > 0 ? ` · ${skipped} skipped` : ""}`}
              </span>
            </div>
            <div className="p-4">
              {entries === null ? (
                <p className="flex items-center justify-center gap-2 py-10 text-center text-[12.5px] text-mute">
                  <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> Scanning the PDF for image XObjects…
                </p>
              ) : selectedEntries.length === 0 ? (
                <div className="rounded-[3px] border border-dashed border-rule bg-ink-2/30 px-4 py-8 text-center" data-testid="pdf-images-empty">
                  <p className="text-[13px] font-medium text-paper">No embedded images found on the selected pages.</p>
                  <p className="mx-auto mt-1.5 max-w-md text-[12px] leading-relaxed text-paper-dim">
                    Text, vector drawings and shapes aren&apos;t stored as images, so there is nothing to pull out. To turn
                    whole pages into pictures, use PDF → JPG/PNG instead.
                  </p>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {selectedEntries.map((entry, index) => {
                    const preview = sourceThumbs[entryKey(entry, entries.indexOf(entry))];
                    return (
                    <article
                      key={`${entry.page}-${entry.name}-${entry.refId ?? index}`}
                      className="flex gap-3 rounded-[3px] border border-rule bg-ink-2/40 p-3"
                      data-testid={`pdf-image-${index + 1}`}
                    >
                      <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-[2px] border border-rule bg-[#050807]">
                        {entry.kind !== "unsupported" && preview ? (
                          <img loading="lazy" decoding="async"
                            alt=""
                            data-testid={`pdf-image-thumb-${index + 1}`}
                            className="max-h-full max-w-full object-contain"
                            src={preview}
                          />
                        ) : (
                          <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-mute">
                            {entry.kind === "unsupported" ? "Skipped" : "No preview"}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] font-semibold text-paper" title={entry.name}>
                          {entry.name}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-mute">
                          Page {entry.page} · {entry.width} × {entry.height} px · {entry.colorSpace.replace(/^\//, "")}
                        </p>
                        <p className={`mt-1 text-[11.5px] leading-snug ${entry.kind === "unsupported" ? "text-amber" : "text-paper-dim"}`}>
                          {entry.kind === "unsupported" ? entry.note : `${statusLabel(entry)}${entry.note ? ` — ${entry.note}` : ""}`}
                        </p>
                      </div>
                    </article>
                    );
                  })}
                </div>
              )}
              {error && (
                <Notice tone="error" className="mt-4">
                  {error}
                </Notice>
              )}
            </div>
          </section>

          {thumbs.length > 0 && result && (
            <section className="panel overflow-hidden" aria-label="Extracted images preview" data-testid="pdf-images-result">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-2.5">
                <p className="field-label">Extracted preview</p>
                <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-mute">
                  {result.count} {result.count === 1 ? "image" : "images"} · {formatBytes(result.size)} ZIP
                </span>
              </div>
              <div className="grid max-h-80 grid-cols-3 gap-2 overflow-auto p-3 sm:grid-cols-4" data-testid="pdf-images-thumbs">
                {thumbs.map((thumb) => (
                  <figure key={thumb.url} className="overflow-hidden rounded-[3px] border border-rule bg-[#050807]">
                    <div className="flex h-24 items-center justify-center p-2">
                      <img loading="lazy" decoding="async" src={thumb.url} alt={thumb.label} className="max-h-full max-w-full object-contain" />
                    </div>
                    <figcaption className="truncate border-t border-rule-soft px-1.5 py-1 font-mono text-[9px] text-mute" title={thumb.label}>
                      {thumb.label}
                    </figcaption>
                  </figure>
                ))}
              </div>
              <p className="border-t border-rule-soft px-4 py-2 text-[11.5px] text-paper-dim">
                Saved <span className="font-mono text-[11px] text-mint">{result.name}</span> containing {result.files.filter((name) => name !== "images.json").length} images and{" "}
                <code className="font-mono text-[11px]">images.json</code>.
              </p>
            </section>
          )}

          <Notice tone="info">
            <p className="font-medium">How extraction works</p>
            <p className="mt-1 text-paper-dim">
              The tool scans each selected page&apos;s <code className="font-mono text-[11.5px] text-paper">/XObject</code> resources (and
              nested Form XObjects) for image streams. Plain JPEG (<code className="font-mono text-[11.5px] text-paper">DCTDecode</code>)
              streams are copied byte-for-byte. 8-bit Flate/unfiltered gray and RGB bitmaps are inflated and saved as PNGs at the
              image&apos;s native pixel size. Shared images that repeat across pages are extracted once. Everything happens on this
              device.
            </p>
          </Notice>
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="Extraction settings">
            <div className="flex items-center gap-2">
              <Package size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Extract to ZIP</p>
            </div>

            <label htmlFor="pdf-images-pages" className="field-label mt-4">
              Pages
            </label>
            <input
              id="pdf-images-pages"
              type="text"
              value={pagesSpec}
              onChange={(event) => setPagesSpec(event.target.value)}
              placeholder="all or 1-3,5"
              className="input-dark mt-1.5 w-full font-mono text-[12.5px]"
              data-testid="pdf-images-pages"
            />
            {plan.error ? (
              <p className="mt-1.5 text-[11.5px] text-flame">{plan.error}</p>
            ) : (
              <p className="hint mt-1.5">
                {plan.pages?.size ?? 0} of {source.pageCount} {source.pageCount === 1 ? "page" : "pages"} selected · images are
                de-duplicated by the page they first appear on
              </p>
            )}

            <div className="mt-4 rounded-[3px] border border-rule bg-ink-2/50 px-3 py-2.5 text-[12.5px] leading-relaxed text-paper-dim" data-testid="pdf-images-summary">
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">Ready to extract</p>
              <p className="mt-1 text-paper">
                <span className="font-semibold text-mint">{extractable.length}</span>{" "}
                {extractable.length === 1 ? "image" : "images"}
                {skipped > 0 ? (
                  <>
                    {" "}
                    · <span className="font-semibold text-amber">{skipped} skipped</span> (unsupported colour space, bit depth or filter)
                  </>
                ) : null}
              </p>
              {selectedEntries.length > 0 && extractable.length > 0 && (
                <p className="mt-1.5 font-mono text-[10.5px] text-mute">
                  {selectedEntries.filter((entry) => entry.kind === "jpeg").length} JPEG · {selectedEntries.filter((entry) => entry.kind === "bmp").length} decoded bitmap
                </p>
              )}
            </div>

            <button
              type="button"
              className="btn btn-primary mt-4 w-full justify-center px-3 py-2.5 text-[13px]"
              onClick={() => void extract()}
              disabled={extractable.length === 0 || working || !plan.pages || Boolean(plan.error)}
              data-testid="pdf-images-extract"
            >
              {extracting ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
              {extractable.length > 0 ? `Extract ${extractable.length} ${extractable.length === 1 ? "image" : "images"} as ZIP` : "Extract images as ZIP"}
            </button>

            {progress && (
              <p className="mt-2 text-center font-mono text-[10.5px] uppercase tracking-[0.1em] text-amber" data-testid="pdf-images-progress">
                {progress}
              </p>
            )}
            {result && (
              <p className="mt-2 break-all text-center font-mono text-[10.5px] text-mint" data-testid="pdf-images-saved">
                Saved {result.name}
              </p>
            )}
            {extracting && (
              <p className="mt-2 text-center font-mono text-[10px] uppercase tracking-[0.1em] text-mute">Going home stops the extraction</p>
            )}
          </section>

          <Notice tone="warn">
            <p className="font-medium">Limits and honest notes</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
              <li>Plain JPEG streams are copied as stored. Flate/unfiltered 8-bit gray and RGB bitmaps become full-size PNGs; transparency masks (SMask/Mask) are not applied, so masked images come out opaque.</li>
              <li>CMYK, 16-bit, indexed/palette, JPEG 2000 (JPX) and CCITT/JBIG2 images are listed as skipped rather than guessed at — export the page as an image for those.</li>
              <li>Shared images embedded once and referenced on many pages appear once, tagged with their first page. Up to {MAX_IMAGES} images and 150 MB per PDF.</li>
              <li>Vector artwork, charts, text and shapes aren&apos;t images, so they won&apos;t appear here.</li>
            </ul>
          </Notice>
        </aside>
      </div>
    </ToolFrame>
  );
}
