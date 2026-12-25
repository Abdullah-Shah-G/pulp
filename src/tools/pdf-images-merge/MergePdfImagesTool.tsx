import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Combine, Download, FileText, Image as ImageIcon, Images, LoaderCircle, Plus, Sparkles, Trash2 } from "lucide-react";
import Notice from "../../components/Notice";
import ToolFrame from "../../components/ToolFrame";
import { downloadBlob, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { clampAfterPage, describeMergeOrder, mergePdfsAndImages, mergeSegments, mergedPageTotal, type ImagePlacement, type MergePdfImagesResult } from "../../lib/mergePdfImages";
import { imagesToPdf, type ImagePdfPageSize } from "../../lib/imagesToPdf";
import { loadPdfDocument, pdfErrorMessage } from "../../lib/pdf";
import { createSamplePhoto } from "../../lib/sample";
import { createSamplePdf } from "../../lib/samplePdf";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("merge-pdf-images")!;
const MAX_PDF_BYTES = 150 * 1024 * 1024;
const MAX_IMAGE_BYTES = 60 * 1024 * 1024;
const MAX_FILES = 30;
const MAX_PAGES = 200;

interface PdfItem {
  id: string;
  kind: "pdf";
  name: string;
  size: number;
  bytes: Uint8Array;
  pageCount: number;
}

interface ImageItem {
  id: string;
  kind: "image";
  name: string;
  size: number;
  file: File;
  width?: number;
  height?: number;
}

type Item = PdfItem | ImageItem;

interface MergeOutcome {
  blob: Blob;
  url: string;
  name: string;
  size: number;
  result: MergePdfImagesResult;
  summary: string;
}

function kindBadge(kind: Item["kind"]) {
  return kind === "pdf" ? (
    <span className="inline-flex items-center gap-1 rounded-[2px] border border-flame/40 bg-flame/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] text-flame">
      <FileText size={10} aria-hidden="true" /> PDF
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-[2px] border border-mint/40 bg-mint/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] text-mint">
      <ImageIcon size={10} aria-hidden="true" /> Image
    </span>
  );
}

export default function MergePdfImagesTool() {
  const [items, setItems] = useState<Item[]>([]);
  const [placement, setPlacement] = useState<ImagePlacement>("after");
  const [afterPage, setAfterPage] = useState(1);
  const [pageSize, setPageSize] = useState<ImagePdfPageSize>("fit");
  const [margin, setMargin] = useState(0);
  const [quality, setQuality] = useState(0.9);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<MergeOutcome | null>(null);

  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const outcomeUrlRef = useRef<string | null>(null);
  const idRef = useRef(0);

  const clearOutcome = useCallback(() => {
    if (outcomeUrlRef.current) URL.revokeObjectURL(outcomeUrlRef.current);
    outcomeUrlRef.current = null;
    setOutcome(null);
    setError(null);
    setNotice(null);
    setProgress(null);
  }, []);

  useEffect(
    () => () => {
      if (outcomeUrlRef.current) URL.revokeObjectURL(outcomeUrlRef.current);
    },
    [],
  );

  const pdfs = useMemo(() => items.filter((item): item is PdfItem => item.kind === "pdf"), [items]);
  const images = useMemo(() => items.filter((item): item is ImageItem => item.kind === "image"), [items]);
  const firstPdfPages = pdfs[0]?.pageCount ?? 0;
  const clampedAfter = clampAfterPage(afterPage, firstPdfPages);
  const totalPages = mergedPageTotal(pdfs.map((pdf) => pdf.pageCount), images.length);


  const addPdfs = async (files: File[]) => {
    if (files.length === 0 || busy) return;
    const run = startToolRun(meta.slug, "reading PDFs");
    setBusy(true);
    setError(null);
    setNotice(null);
    clearOutcome();
    try {
      const next: Item[] = [];
      const room = MAX_FILES - items.length;
      const chosen = files.slice(0, Math.max(0, room));
      if (chosen.length === 0) throw new Error(`This merge already has ${MAX_FILES} files — the cap here. Remove a few first.`);
      for (const file of chosen) {
        run.guard();
        if (file.size > MAX_PDF_BYTES) throw new Error(`"${file.name}" is larger than 150 MB. Split it first.`);
        const bytes = await readBytes(file);
        run.guard();
        const doc = await loadPdfDocument(bytes);
        run.guard();
        next.push({ id: `item-${(idRef.current += 1)}`, kind: "pdf", name: file.name, size: file.size, bytes, pageCount: doc.getPageCount() });
      }
      run.guard();
      const combined = [...items, ...next];
      const pageSum = combined.reduce((total, item) => total + (item.kind === "pdf" ? item.pageCount : 1), 0);
      if (pageSum > MAX_PAGES) throw new Error(`That would be ${pageSum} pages — the merge cap is ${MAX_PAGES} pages.`);
      setItems(combined);
      if (files.length > chosen.length) setNotice(`Added ${chosen.length} of ${files.length} PDFs — the merge cap is ${MAX_FILES} files.`);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(pdfErrorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  const addImages = async (files: File[]) => {
    if (files.length === 0 || busy) return;
    const run = startToolRun(meta.slug, "reading images");
    setBusy(true);
    setError(null);
    setNotice(null);
    clearOutcome();
    try {
      const next: ImageItem[] = [];
      const room = MAX_FILES - items.length;
      const chosen = files.slice(0, Math.max(0, room));
      if (chosen.length === 0) throw new Error(`This merge already has ${MAX_FILES} files — the cap here. Remove a few first.`);
      for (const file of chosen) {
        run.guard();
        if (file.size > MAX_IMAGE_BYTES) throw new Error(`"${file.name}" is larger than 60 MB. Resize it first.`);
        if (!/^image\//.test(file.type) && !/\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name)) {
          throw new Error(`"${file.name}" isn't an image this tool can add (use JPEG, PNG, WebP, GIF first frame, BMP or AVIF).`);
        }
        // Decode once so bad files fail early and the list can show dimensions.
        let width: number | undefined;
        let height: number | undefined;
        try {
          const bitmap = await createImageBitmap(file);
          width = bitmap.width;
          height = bitmap.height;
          bitmap.close();
        } catch {
          // createImageBitmap isn't available for every format; imagesToPdf does the full decode later.
        }
        run.guard();
        next.push({ id: `item-${(idRef.current += 1)}`, kind: "image", name: file.name, size: file.size, file, width, height });
      }
      run.guard();
      const combined = [...items, ...next];
      const pageSum = combined.reduce((total, item) => total + (item.kind === "pdf" ? item.pageCount : 1), 0);
      if (pageSum > MAX_PAGES) throw new Error(`That would be ${pageSum} pages — the merge cap is ${MAX_PAGES} pages.`);
      setItems(combined);
      if (files.length > chosen.length) setNotice(`Added ${chosen.length} of ${files.length} images — the merge cap is ${MAX_FILES} files.`);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(caught instanceof Error ? caught.message : "Couldn't read those images.");
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  const move = (id: string, direction: -1 | 1) => {
    const list = items;
    const index = list.findIndex((item) => item.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= list.length) return;
    // Only reorder within the same kind so the PDF/images grouping stays predictable.
    if (list[index]!.kind !== list[target]!.kind) return;
    const next = [...list];
    next[index] = list[target]!;
    next[target] = list[index]!;
    setItems(next);
    clearOutcome();
  };

  const remove = (id: string) => {
    setItems((current) => current.filter((item) => item.id !== id));
    clearOutcome();
  };

  const loadSample = async () => {
    if (sampleBusy || busy) return;
    const run = startToolRun(meta.slug, "preparing sample files");
    setSampleBusy(true);
    setError(null);
    try {
      const [pdfFile, photo] = await Promise.all([createSamplePdf(), createSamplePhoto()]);
      run.guard();
      const bytes = await readBytes(pdfFile);
      const doc = await loadPdfDocument(bytes);
      run.guard();
      const sampleItems: Item[] = [
        { id: `item-${(idRef.current += 1)}`, kind: "pdf", name: pdfFile.name, size: pdfFile.size, bytes, pageCount: doc.getPageCount() },
        { id: `item-${(idRef.current += 1)}`, kind: "image", name: photo.name, size: photo.size, file: photo, width: 1200, height: 900 },
      ];
      setItems(sampleItems);
      setPlacement("after");
      setPageSize("a4");
      setMargin(24);
      clearOutcome();
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(caught instanceof Error ? caught.message : "Couldn't prepare the sample files.");
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  const merge = async () => {
    const current = items;
    const currentPdfs = current.filter((item): item is PdfItem => item.kind === "pdf");
    const currentImages = current.filter((item): item is ImageItem => item.kind === "image");
    if ((currentPdfs.length === 0 && currentImages.length === 0) || busy) return;
    const run = startToolRun(meta.slug, "merging PDFs and images");
    setBusy(true);
    setError(null);
    setNotice(null);
    setProgress(null);
    clearOutcome();
    try {
      let imagePdfs: Uint8Array[] = [];
      let reencoded = 0;
      if (currentImages.length > 0) {
        setProgress(`Laying out ${currentImages.length} image${currentImages.length === 1 ? "" : "s"} as PDF pages…`);
        const imageOutcome = await imagesToPdf(
          currentImages.map((image) => ({ name: image.name, blob: image.file })),
          { pageSize, orientation: "auto", margin, quality },
          (done, total) => setProgress(`Laying out image ${done} of ${total}…`),
          run.signal,
        );
        run.guard();
        imagePdfs = [imageOutcome.bytes];
        reencoded = imageOutcome.reencoded;
      }
      setProgress("Merging pages…");
      await new Promise((resolve) => setTimeout(resolve, 0));
      run.guard();
      const result = await mergePdfsAndImages({
        pdfs: currentPdfs.map((pdf) => pdf.bytes),
        imagePdfs,
        options: { placement, afterPage: clampedAfter },
      });
      run.guard();
      const copy = new Uint8Array(result.bytes.byteLength);
      copy.set(result.bytes);
      const blob = new Blob([copy], { type: "application/pdf" });
      const first = current[0];
      const baseName = first ? safeStem(first.name, "merged") : "merged";
      const name = `${baseName}-merged.pdf`;
      const url = URL.createObjectURL(blob);
      outcomeUrlRef.current = url;
      const summary = describeMergeOrder(result);
      setOutcome({ blob, url, name, size: blob.size, result, summary });
      if (reencoded > 0) setNotice(`${reencoded} image${reencoded === 1 ? "" : "s"} was re-encoded to JPEG so it could be embedded (WebP, EXIF-rotated JPEG or another format).`);
      downloadBlob(blob, name);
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

  const resetAll = () => {
    setItems([]);
    clearOutcome();
    setAfterPage(1);
  };

  const plannedOrder = useMemo(() => {
    if (items.length === 0) return "";
    const segments = mergeSegments(pdfs.map((pdf) => pdf.pageCount), images.length, { placement, afterPage: clampedAfter });
    const order: string[] = [];
    for (const segment of segments) {
      if (segment.kind === "pdf") {
        const count = segment.pages ? segment.pages.length : (pdfs[segment.index]?.pageCount ?? 0);
        for (let index = 0; index < count; index += 1) order.push("pdf");
      } else {
        order.push("image");
      }
    }
    return describeMergeOrder({ pdfPages: pdfs.reduce((total, pdf) => total + pdf.pageCount, 0), imagePages: images.length, totalPages: order.length, order });
  }, [clampedAfter, images.length, items.length, pdfs, placement]);

  const outputOptions = { placement, afterPage: clampedAfter };

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.08fr)_minmax(310px,0.92fr)]">
        <div className="flex flex-col gap-4">
          <section className="panel overflow-hidden" aria-label="Files to merge">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                  <Combine size={15} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="field-label">PDFs &amp; images</p>
                  <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                    {items.length === 0 ? `Add up to ${MAX_FILES} files Â· ${MAX_PAGES} pages` : `${pdfs.length} PDF${pdfs.length === 1 ? "" : "s"} Â· ${images.length} image${images.length === 1 ? "" : "s"} Â· ${totalPages} pages`}
                  </p>
                </div>
              </div>
              {items.length > 0 && (
                <button type="button" className="btn btn-ghost shrink-0 px-2.5 py-1.5 text-[12px]" onClick={resetAll} disabled={busy}>
                  <Trash2 size={13} aria-hidden="true" /> Clear all
                </button>
              )}
            </div>

            <div className="flex flex-col gap-4 p-4">
              <input
                ref={pdfInputRef}
                type="file"
                accept="application/pdf,.pdf"
                multiple
                className="hidden"
                data-testid="merge-input-pdfs"
                onChange={(event) => {
                  const files = Array.from(event.currentTarget.files ?? []);
                  event.currentTarget.value = "";
                  void addPdfs(files);
                }}
              />
              <input
                ref={imageInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif"
                multiple
                className="hidden"
                data-testid="merge-input-images"
                onChange={(event) => {
                  const files = Array.from(event.currentTarget.files ?? []);
                  event.currentTarget.value = "";
                  void addImages(files);
                }}
              />

              <div
                className="flex flex-col items-center gap-3 rounded-[3px] border border-dashed border-rule bg-ink-2/25 px-4 py-6 text-center"
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  if (busy) return;
                  const dropped = Array.from(event.dataTransfer.files ?? []);
                  const pdfFiles = dropped.filter((file) => file.type === "application/pdf" || /\.pdf$/i.test(file.name));
                  const imageFiles = dropped.filter((file) => !(file.type === "application/pdf" || /\.pdf$/i.test(file.name)));
                  if (pdfFiles.length > 0) void addPdfs(pdfFiles);
                  else if (imageFiles.length > 0) void addImages(imageFiles);
                }}
              >
                <div className="flex flex-wrap justify-center gap-2">
                  <button type="button" className="btn btn-primary px-3 py-2.5 text-[13px]" onClick={() => pdfInputRef.current?.click()} disabled={busy || items.length >= MAX_FILES} data-testid="merge-add-pdfs">
                    <Plus size={14} aria-hidden="true" /> Add PDFs
                  </button>
                  <button type="button" className="btn btn-secondary px-3 py-2.5 text-[13px]" onClick={() => imageInputRef.current?.click()} disabled={busy || items.length >= MAX_FILES} data-testid="merge-add-images">
                    <Images size={14} aria-hidden="true" /> Add images
                  </button>
                  <button type="button" className="btn btn-ghost px-3 py-2.5 text-[13px]" onClick={() => void loadSample()} disabled={busy || sampleBusy} data-testid="merge-sample">
                    {sampleBusy ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
                    Try the sample PDF + photo
                  </button>
                </div>
                <p className="max-w-lg text-[11.5px] leading-relaxed text-mute">
                  Drop PDFs or images here, or use the buttons. PDF pages are copied losslessly; every image becomes a new page
                  placed where you choose. PDFs merge in the order listed, images too.
                </p>
              </div>

              {error && (
                <Notice tone="error">
                  <span data-testid="merge-error">{error}</span>
                </Notice>
              )}
              {notice && (
                <Notice tone="warn">
                  <span data-testid="merge-notice">{notice}</span>
                </Notice>
              )}

              {items.length > 0 && (
                <div className="flex flex-col gap-2" data-testid="merge-list">
                  {items.map((item, index) => {
                    const sameKindBefore = index > 0 && items[index - 1]!.kind === item.kind;
                    const sameKindAfter = index < items.length - 1 && items[index + 1]!.kind === item.kind;
                    return (
                      <article key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-rule bg-ink-2/40 px-3 py-2.5" data-testid={`merge-item-${index + 1}`}>
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          {kindBadge(item.kind)}
                          <div className="min-w-0">
                            <p className="truncate text-[12.5px] font-semibold text-paper" title={item.name}>
                              {item.name}
                            </p>
                            <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-mute">
                              {formatBytes(item.size)}
                              {item.kind === "pdf" ? ` Â· ${item.pageCount} ${item.pageCount === 1 ? "page" : "pages"}` : item.width && item.height ? ` Â· ${item.width} × ${item.height} px` : " Â· image page"}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            className="btn btn-ghost px-2 py-1.5 text-[11.5px]"
                            onClick={() => move(item.id, -1)}
                            disabled={busy || !sameKindBefore}
                            aria-label={`Move ${item.name} earlier`}
                            title="Move earlier (among files of the same type)"
                          >
                            Up
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost px-2 py-1.5 text-[11.5px]"
                            onClick={() => move(item.id, 1)}
                            disabled={busy || !sameKindAfter}
                            aria-label={`Move ${item.name} later`}
                            title="Move later (among files of the same type)"
                          >
                            Down
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost px-2 py-1.5 text-[11.5px] text-flame"
                            onClick={() => remove(item.id)}
                            disabled={busy}
                            aria-label={`Remove ${item.name}`}
                            title="Remove"
                          >
                            <Trash2 size={13} aria-hidden="true" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {outcome && (
                <div className="rounded-[3px] border border-mint/35 bg-mint/5 px-3 py-2.5" data-testid="merge-saved">
                  <p className="flex flex-wrap items-center gap-2 text-[12.5px] font-semibold text-mint">
                    <Download size={14} aria-hidden="true" /> Saved {outcome.name} Â· {formatBytes(outcome.size)}
                  </p>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-paper-dim" data-testid="merge-summary">
                    {outcome.summary}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button type="button" className="btn btn-secondary px-2.5 py-1.5 text-[12px]" onClick={() => downloadBlob(outcome.blob, outcome.name)}>
                      <Download size={13} aria-hidden="true" /> Download again
                    </button>
                    <a className="btn btn-ghost px-2.5 py-1.5 text-[12px]" href={outcome.url} target="_blank" rel="noreferrer" data-testid="merge-open">
                      Open in a new tab
                    </a>
                  </div>
                </div>
              )}
              {busy && progress && (
                <p className="text-center font-mono text-[10.5px] uppercase tracking-[0.1em] text-amber" data-testid="merge-progress">
                  {progress}
                </p>
              )}
            </div>
          </section>

          <Notice tone="info">
            <p className="font-medium">How the merge works</p>
            <p className="mt-1 text-paper-dim">
              Each PDF is read with pdf-lib and its pages are copied byte-for-byte into a fresh document (rotation, links, bookmarks
              inside a PDF and form fields are preserved where pdf-lib copies them; AcroForm fields aren&apos;t carried across from
              different files). Every image is laid out as its own PDF page using the image â†’ PDF engine: JPEG/PNG are embedded
              untouched when possible, WebP/GIF/BMP/AVIF and EXIF-rotated JPEGs are re-encoded through the canvas. The image pages
              are inserted before the PDFs, after them, or after a chosen page of the first PDF. Everything runs in this tab — nothing
              is uploaded.
            </p>
          </Notice>
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="Merge settings">
            <div className="flex items-center gap-2">
              <Combine size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Merge settings</p>
            </div>

            <p className="field-label mt-4">Where the image pages go</p>
            <div className="mt-2 flex flex-col gap-2" role="group" aria-label="Image placement">
              {([
                { id: "after", label: "After the PDFs", hint: "PDF pages first, then each image as a page (appendix style)." },
                { id: "before", label: "Before the PDFs", hint: "Image pages first, then the PDFs (cover style)." },
                { id: "after-page", label: "After a page of the first PDF", hint: "Insert the image pages after page N of the first PDF, then continue its remaining pages and any other PDFs." },
              ] as const).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={placement === option.id}
                  onClick={() => {
                    setPlacement(option.id);
                    clearOutcome();
                  }}
                  data-testid={`merge-placement-${option.id}`}
                  className={`rounded-[3px] border px-3 py-2.5 text-left transition ${placement === option.id ? "border-flame bg-flame/10" : "border-rule bg-ink-2/50 hover:border-mute"}`}
                >
                  <span className="block text-[12.5px] font-semibold text-paper">{option.label}</span>
                  <span className="mt-0.5 block text-[11.5px] leading-snug text-paper-dim">{option.hint}</span>
                </button>
              ))}
            </div>

            {placement === "after-page" && (
              <div className="mt-3">
                <label htmlFor="merge-after-page" className="field-label block">
                  Insert after page (of the first PDF)
                </label>
                <input
                  id="merge-after-page"
                  type="number"
                  min={1}
                  max={Math.max(1, firstPdfPages)}
                  value={clampedAfter}
                  onChange={(event) => {
                    setAfterPage(Number(event.target.value));
                    clearOutcome();
                  }}
                  disabled={firstPdfPages === 0}
                  className="input-dark mt-1.5 w-28 font-mono text-[13px]"
                  data-testid="merge-after-page"
                />
                <p className="hint mt-1">{firstPdfPages === 0 ? "Add a PDF first; images-only merges ignore this." : `Page 1–${firstPdfPages}; the images follow page ${clampedAfter}.`}</p>
              </div>
            )}

            <p className="field-label mt-5">Image page size</p>
            <div className="seg mt-2 grid-cols-3" role="group" aria-label="Image page size">
              {([
                { id: "fit", label: "Fit image" },
                { id: "a4", label: "A4" },
                { id: "letter", label: "Letter" },
              ] as const).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className="seg-btn"
                  aria-pressed={pageSize === option.id}
                  onClick={() => {
                    setPageSize(option.id);
                    clearOutcome();
                  }}
                  data-testid={`merge-pagesize-${option.id}`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <p className="hint mt-1.5">
              {pageSize === "fit"
                ? "Each image page matches the image at 96 dpi (0.75 pt per pixel) plus the margin."
                : `${pageSize === "a4" ? "A4" : "US Letter"} page: the image is scaled to fit inside the margin and centred.`}
            </p>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="merge-margin" className="field-label">
                    Margin
                  </label>
                  <span className="font-mono text-[10.5px] tabular-nums text-mute">{margin} pt</span>
                </div>
                <input
                  id="merge-margin"
                  type="range"
                  min={0}
                  max={72}
                  step={4}
                  value={margin}
                  onChange={(event) => {
                    setMargin(Number(event.currentTarget.value));
                    clearOutcome();
                  }}
                  className="range mt-1.5"
                  data-testid="merge-margin"
                />
              </div>
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="merge-quality" className="field-label">
                    JPEG quality
                  </label>
                  <span className="font-mono text-[10.5px] tabular-nums text-mute">{Math.round(quality * 100)}%</span>
                </div>
                <input
                  id="merge-quality"
                  type="range"
                  min={50}
                  max={100}
                  step={5}
                  value={Math.round(quality * 100)}
                  onChange={(event) => {
                    setQuality(Number(event.currentTarget.value) / 100);
                    clearOutcome();
                  }}
                  className="range mt-1.5"
                  data-testid="merge-quality"
                />
              </div>
            </div>
            <p className="hint mt-1.5">Quality only applies to images that have to be re-encoded (WebP, GIF, BMP, AVIF or EXIF-rotated JPEG).</p>

            <div className="mt-4 rounded-[3px] border border-rule bg-ink-2/50 px-3 py-2.5 text-[12px] leading-relaxed text-paper-dim" data-testid="merge-plan">
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">Page order</p>
              {items.length === 0 ? (
                <p className="mt-1">Add PDFs and/or images and the resulting page order appears here.</p>
              ) : (
                <p className="mt-1 text-paper">{plannedOrder}</p>
              )}
              {images.length > 0 && pageSize !== "fit" && placement === "after-page" && firstPdfPages === 0 && (
                <p className="mt-2 text-amber">No PDF yet — images will simply be the whole document.</p>
              )}
            </div>

            <button
              type="button"
              className="btn btn-primary mt-4 w-full justify-center px-3 py-2.5 text-[13px]"
              onClick={() => void merge()}
              disabled={items.length === 0 || busy}
              data-testid="merge-run"
            >
              {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
              Merge &amp; download PDF
            </button>
            {busy && <p className="mt-2 text-center font-mono text-[10px] uppercase tracking-[0.1em] text-mute">Going home stops the merge</p>}
          </section>

          <Notice tone="warn">
            <p className="font-medium">Honest notes</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
              <li>PDFs merge in the order listed and images in the order listed; the placement option only decides where the image batch goes relative to the PDFs.</li>
              <li>pdf-lib copies pages losslessly, but existing bookmarks/outlines and links between pages aren&apos;t carried into the merged file, and form fields from different PDFs aren&apos;t combined.</li>
              <li>Images are one page each: JPEG/PNG embed as-is where possible; WebP, GIF (first frame), BMP, AVIF and EXIF-rotated JPEGs are re-encoded to JPEG (lossy). Transparency is flattened onto white.</li>
              <li>Caps: {MAX_FILES} files, {MAX_PAGES} pages, 150 MB per PDF, 60 MB per image. Password-protected PDFs can&apos;t be opened here.</li>
            </ul>
          </Notice>

          <div className="flex items-center justify-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-mute">
            <Sparkles size={12} aria-hidden="true" />
            Merged on this device Â· nothing uploaded
          </div>
        </aside>
      </div>
      <span className="hidden" data-merge-output={JSON.stringify(outputOptions)} />
    </ToolFrame>
  );
}
