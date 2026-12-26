import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Download, FileText, LoaderCircle, PenLine, Save, Trash2, Type as TypeIcon, Upload, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadBlob, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { signPdf, signatureBox, type SignaturePlacement } from "../../lib/pdfSign";
import { closePdfDocument, openPdfDocument, pdfJsErrorMessage, renderPageToCanvas, type PDFDocumentProxy } from "../../lib/pdfjs";
import { parseRangeList } from "../../lib/ranges";
import { createSamplePdf } from "../../lib/samplePdf";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("sign-pdf")!;
const MAX_BYTES = 150 * 1024 * 1024;
const MAX_PAGES = 100;
const PREVIEW_MAX_WIDTH = 520;
const PREVIEW_MAX_HEIGHT = 660;
const MAX_SIGNATURE_SIDE = 1600;

type SignatureMode = "draw" | "type" | "upload";

interface PdfSource {
  name: string;
  size: number;
  bytes: Uint8Array;
  pageCount: number;
}

interface SignatureImage {
  bytes: Uint8Array;
  mime: "image/png" | "image/jpeg";
  url: string;
  width: number;
  height: number;
  label: string;
}

interface PagePreview {
  page: number;
  url: string;
  width: number;
  height: number;
}

interface SignedOutcome {
  blob: Blob;
  url: string;
  name: string;
  size: number;
  pages: number[];
  notices: string[];
}

const DRAW_FONTS: Array<{ id: string; label: string; css: string }> = [
  { id: "script", label: "Script", css: '"Segoe Script", "Brush Script MT", cursive' },
  { id: "serif", label: "Italic serif", css: 'Georgia, "Times New Roman", serif' },
  { id: "sans", label: "Clean sans", css: '"Segoe UI", Arial, sans-serif' },
  { id: "marker", label: "Marker", css: '"Comic Sans MS", "Segoe Print", cursive' },
];

function canvasToPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          reject(new Error("Couldn't encode the signature image."));
          return;
        }
        const buffer = await blob.arrayBuffer();
        const out = new Uint8Array(buffer.byteLength);
        out.set(new Uint8Array(buffer));
        resolve(out);
      },
      "image/png",
    );
  });
}

/** Trim transparent margins from a drawn signature canvas and return its data URL plus size. */
async function trimCanvas(canvas: HTMLCanvasElement): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas is not available in this browser.");
  const { width, height } = canvas;
  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) > 8) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0 || maxY < 0) throw new Error("The signature is empty — draw or type something first.");
  const pad = 12;
  const sx = Math.max(0, minX - pad);
  const sy = Math.max(0, minY - pad);
  const sw = Math.min(width - sx, maxX - minX + 1 + pad * 2);
  const sh = Math.min(height - sy, maxY - minY + 1 + pad * 2);
  const trimmed = document.createElement("canvas");
  trimmed.width = sw;
  trimmed.height = sh;
  const trimmedCtx = trimmed.getContext("2d");
  if (!trimmedCtx) throw new Error("Canvas is not available in this browser.");
  trimmedCtx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
  const bytes = await canvasToPng(trimmed);
  trimmed.width = 0;
  trimmed.height = 0;
  return { bytes, width: sw, height: sh };
}

function cleanTypedText(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 80);
}

async function typeSignature(text: string, fontCss: string, color: string): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const clean = cleanTypedText(text);
  if (!clean) throw new Error("Type a name to use as your signature.");
  const canvas = document.createElement("canvas");
  const fontSize = 110;
  const fontSpec = `italic 600 ${fontSize}px ${fontCss}`;
  const measure = document.createElement("canvas").getContext("2d");
  if (!measure) throw new Error("Canvas is not available in this browser.");
  measure.font = fontSpec;
  const textWidth = Math.ceil(measure.measureText(clean).width);
  canvas.width = Math.max(120, textWidth + 80);
  canvas.height = fontSize * 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available in this browser.");
  ctx.font = fontSpec;
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.fillText(clean, 40, canvas.height / 2);
  const trimmed = await trimCanvas(canvas);
  canvas.width = 0;
  canvas.height = 0;
  return trimmed;
}

async function uploadedSignature(file: File): Promise<{ bytes: Uint8Array; width: number; height: number; mime: "image/png" | "image/jpeg" }> {
  if (file.size > 10 * 1024 * 1024) throw new Error("That signature image is larger than 10 MB.");
  const bytes = await readBytes(file);
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!isPng && !isJpeg) throw new Error("Upload a PNG (transparency supported) or JPEG image for the signature.");
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(new Blob([copy], { type: isPng ? "image/png" : "image/jpeg" }));
    if (bitmap.width > MAX_SIGNATURE_SIDE || bitmap.height > MAX_SIGNATURE_SIDE) {
      throw new Error(`That image is ${bitmap.width} × ${bitmap.height} px — keep signatures under ${MAX_SIGNATURE_SIDE} px on each side.`);
    }
    return { bytes: copy, width: bitmap.width, height: bitmap.height, mime: isPng ? "image/png" : "image/jpeg" };
  } catch (caught) {
    if (caught instanceof Error && /px — keep/.test(caught.message)) throw caught;
    throw new Error("That image couldn't be decoded as a PNG or JPEG.", { cause: caught });
  } finally {
    bitmap?.close();
  }
}

export default function SignPdfTool() {
  const [source, setSource] = useState<PdfSource | null>(null);
  const [pagesSpec, setPagesSpec] = useState("all");
  const [preview, setPreview] = useState<PagePreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [sigMode, setSigMode] = useState<SignatureMode>("draw");
  const [typedName, setTypedName] = useState("");
  const [typedFont, setTypedFont] = useState(DRAW_FONTS[0]!.id);
  const [ink, setInk] = useState("#101828");
  const [signature, setSignature] = useState<SignatureImage | null>(null);
  const [sigBusy, setSigBusy] = useState(false);
  const [sigError, setSigError] = useState<string | null>(null);

  const [placement, setPlacement] = useState<SignaturePlacement>({ xPct: 60, yPct: 72, widthPct: 28, opacity: 1 });
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<SignedOutcome | null>(null);

  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef<{ pointerId: number; lastX: number; lastY: number; moved: boolean } | null>(null);
  const previewUrlsRef = useRef<string[]>([]);
  const signatureUrlRef = useRef<string | null>(null);
  const outcomeUrlRef = useRef<string | null>(null);
  const previewRunRef = useRef<ReturnType<typeof startToolRun> | null>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; xPct: number; yPct: number } | null>(null);

  const revokePreviews = useCallback(() => {
    previewRunRef.current?.cancel();
    previewRunRef.current = null;
    for (const url of previewUrlsRef.current) URL.revokeObjectURL(url);
    previewUrlsRef.current = [];
    setPreview(null);
    setPreviewBusy(false);
  }, []);

  const clearOutcome = useCallback(() => {
    if (outcomeUrlRef.current) URL.revokeObjectURL(outcomeUrlRef.current);
    outcomeUrlRef.current = null;
    setOutcome(null);
    setError(null);
    setProgress(null);
  }, []);

  useEffect(
    () => () => {
      previewRunRef.current?.cancel();
      for (const url of previewUrlsRef.current) URL.revokeObjectURL(url);
      previewUrlsRef.current = [];
      if (signatureUrlRef.current) URL.revokeObjectURL(signatureUrlRef.current);
      if (outcomeUrlRef.current) URL.revokeObjectURL(outcomeUrlRef.current);
    },
    [],
  );

  // Size the draw pad once when the draw tab first appears.
  useEffect(() => {
    if (source || sigMode !== "draw") return;
    const canvas = drawCanvasRef.current;
    if (!canvas || (canvas.width === 600 && canvas.height === 200 && drawingRef.current === null && canvas.dataset.sized === "1")) return;
    if (canvas.dataset.sized === "1") return;
    canvas.width = 600;
    canvas.height = 200;
    canvas.dataset.sized = "1";
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
    }
  }, [sigMode, source]);

  const setSignatureFrom = useCallback((next: Omit<SignatureImage, "url">) => {
    if (signatureUrlRef.current) URL.revokeObjectURL(signatureUrlRef.current);
    const url = URL.createObjectURL(new Blob([copyBytes(next.bytes)], { type: next.mime }));
    signatureUrlRef.current = url;
    setSignature({ ...next, url });
    setSigError(null);
    clearOutcome();
  }, [clearOutcome]);

  const clearSignature = () => {
    if (signatureUrlRef.current) URL.revokeObjectURL(signatureUrlRef.current);
    signatureUrlRef.current = null;
    setSignature(null);
    setSigError(null);
    clearOutcome();
  };

  const renderPreview = useCallback(async (next: PdfSource) => {
    revokePreviews();
    const run = startToolRun(meta.slug, "rendering a page preview");
    previewRunRef.current = run;
    setPreviewBusy(true);
    setPreviewError(null);
    let doc: PDFDocumentProxy | null = null;
    try {
      doc = await openPdfDocument(next.bytes, run);
      run.guard();
      const page = await doc.getPage(1);
      run.guard();
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(PREVIEW_MAX_WIDTH / base.width, PREVIEW_MAX_HEIGHT / base.height);
      const canvas = await renderPageToCanvas(page, { scale: Math.max(0.1, scale) }, run);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      canvas.width = 0;
      canvas.height = 0;
      run.guard();
      if (!blob) throw new Error("Couldn't draw a page preview.");
      const url = URL.createObjectURL(blob);
      previewUrlsRef.current.push(url);
      setPreview({ page: 1, url, width: base.width, height: base.height });
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setPreviewError(caught instanceof Error ? caught.message : "Couldn't render the page preview.");
    } finally {
      await closePdfDocument(doc);
      run.finish();
      if (!run.cancelled) setPreviewBusy(false);
    }
  }, [revokePreviews]);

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
        const next: PdfSource = { name: file.name, size: file.size, bytes, pageCount: doc.numPages };
        if (next.pageCount > MAX_PAGES) {
          throw new Error(`This PDF has ${next.pageCount} pages — the signing cap here is ${MAX_PAGES} pages. Split it first.`);
        }
        setSource(next);
        setPagesSpec("all");
        setPlacement({ xPct: 60, yPct: 72, widthPct: 28, opacity: 1 });
        run.finish();
        void renderPreview(next);
      } catch (caught) {
        if (isRunCancelled(caught) || run.cancelled) return;
        setLoadError(pdfJsErrorMessage(caught));
      } finally {
        await closePdfDocument(doc);
        run.finish();
        if (!run.cancelled) setBusy(false);
      }
    },
    [clearOutcome, renderPreview],
  );

  const loadSample = async () => {
    if (sampleBusy || busy) return;
    const run = startToolRun(meta.slug, "preparing a sample PDF");
    setSampleBusy(true);
    setLoadError(null);
    try {
      const file = await createSamplePdf();
      run.guard();
      run.finish();
      await loadFile(file);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setLoadError(caught instanceof Error ? caught.message : "Couldn't prepare the sample PDF.");
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  const resetSource = () => {
    revokePreviews();
    clearOutcome();
    setSource(null);
    setLoadError(null);
  };

  // ---- Draw pad pointer handlers (capture the pad when signing starts) ----
  const drawStart = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((event.clientY - rect.top) / rect.height) * canvas.height;
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // synthetic events have no pointer to capture
    }
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.arc(x, y, 0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, y);
    drawingRef.current = { pointerId: event.pointerId, lastX: x, lastY: y, moved: true };
  };

  const drawMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drawing = drawingRef.current;
    if (!drawing || drawing.pointerId !== event.pointerId) return;
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((event.clientY - rect.top) / rect.height) * canvas.height;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(drawing.lastX, drawing.lastY);
    ctx.lineTo(x, y);
    ctx.stroke();
    drawing.lastX = x;
    drawing.lastY = y;
    drawing.moved = true;
  };

  const finishStroke = async (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drawing = drawingRef.current;
    if (!drawing || drawing.pointerId !== event.pointerId) return;
    drawingRef.current = null;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // ignore
    }
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    setSigBusy(true);
    setSigError(null);
    try {
      const trimmed = await trimCanvas(canvas);
      setSignatureFrom({ ...trimmed, mime: "image/png", label: "Drawn signature" });
    } catch (caught) {
      // An empty pad is expected until something has been drawn.
      setSignature(null);
      setSigError(caught instanceof Error ? caught.message : "Couldn't read the drawn signature.");
    } finally {
      setSigBusy(false);
    }
  };

  const clearPad = () => {
    const canvas = drawCanvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (signature && signature.label === "Drawn signature") clearSignature();
  };

  const buildTyped = async () => {
    if (sigBusy) return;
    setSigBusy(true);
    setSigError(null);
    try {
      const font = DRAW_FONTS.find((entry) => entry.id === typedFont) ?? DRAW_FONTS[0]!;
      const built = await typeSignature(typedName, font.css, ink);
      setSignatureFrom({ ...built, mime: "image/png", label: `Typed: ${cleanTypedText(typedName)}` });
    } catch (caught) {
      setSigError(caught instanceof Error ? caught.message : "Couldn't build the typed signature.");
    } finally {
      setSigBusy(false);
    }
  };

  const uploadSignature = async (file: File) => {
    if (sigBusy) return;
    setSigBusy(true);
    setSigError(null);
    try {
      const built = await uploadedSignature(file);
      setSignatureFrom({ ...built, label: file.name });
    } catch (caught) {
      setSigError(caught instanceof Error ? caught.message : "Couldn't read that signature image.");
    } finally {
      setSigBusy(false);
    }
  };

  // ---- Placement drag on the preview ----
  const onPreviewPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!preview || !signature) return;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // ignore
    }
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, xPct: placement.xPct, yPct: placement.yPct };
  };

  const onPreviewPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !preview || !signature) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const box = signatureBox(preview.width, preview.height, signature.width, signature.height, placement);
    const dx = ((event.clientX - drag.startX) / rect.width) * 100;
    const dy = ((event.clientY - drag.startY) / rect.height) * 100;
    setPlacement((current) => ({
      ...current,
      xPct: Math.max(0, Math.min(100 - box.widthPct, drag.xPct + dx)),
      yPct: Math.max(0, Math.min(100 - box.heightPct, drag.yPct + dy)),
    }));
  };

  const endPreviewDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // ignore
    }
  };

  const plan = useMemo((): { pages?: number[]; error?: string } => {
    if (!source) return {};
    try {
      return { pages: parseRangeList(pagesSpec, source.pageCount) };
    } catch (caught) {
      return { error: caught instanceof Error ? caught.message : "That page range doesn't make sense." };
    }
  }, [pagesSpec, source]);

  const box = useMemo(() => {
    if (!preview || !signature) return null;
    return signatureBox(preview.width, preview.height, signature.width, signature.height, placement);
  }, [placement, preview, signature]);

  const canSign = Boolean(source && signature && plan.pages && !plan.error && !busy && !sigBusy);

  const sign = async () => {
    if (!source || !signature || !plan.pages || busy) return;
    const run = startToolRun(meta.slug, "signing the PDF");
    setBusy(true);
    setError(null);
    clearOutcome();
    try {
      setProgress(`Drawing the signature on ${plan.pages.length} ${plan.pages.length === 1 ? "page" : "pages"}…`);
      await new Promise((resolve) => setTimeout(resolve, 0));
      run.guard();
      const result = await signPdf(source.bytes, {
        imageBytes: signature.bytes,
        pages: plan.pages,
        xPct: placement.xPct,
        yPct: placement.yPct,
        widthPct: placement.widthPct,
        opacity: placement.opacity,
      });
      run.guard();
      const copy = new Uint8Array(result.bytes.byteLength);
      copy.set(result.bytes);
      const blob = new Blob([copy], { type: "application/pdf" });
      const name = `${safeStem(source.name, "document")}-signed.pdf`;
      const url = URL.createObjectURL(blob);
      outcomeUrlRef.current = url;
      downloadBlob(blob, name);
      setOutcome({ blob, url, name, size: blob.size, pages: result.signedPages, notices: result.notices });
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(caught instanceof Error ? caught.message : "Couldn't sign this PDF.");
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
            title="Drop a PDF to add your signature"
            hint=".pdf · up to 150 MB · visual signature, not a digital certificate · stays on this device"
            icon={<PenLine size={18} strokeWidth={2.2} aria-hidden="true" />}
            onSample={() => void loadSample()}
            sampleLabel="Try it with a 4-page sample PDF"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            Draw with a mouse or finger, type your name in a script or upload a signature image. Place it on the page, sign all
            pages or a range, and save a copy with the signature flattened into the page.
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

          <section className="panel overflow-hidden" aria-label="Signature pad">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-2.5">
              <p className="field-label">Your signature</p>
              {signature && (
                <button type="button" className="btn btn-ghost px-2 py-1 text-[11.5px]" onClick={clearSignature} data-testid="signature-clear">
                  <Trash2 size={12} aria-hidden="true" /> Clear signature
                </button>
              )}
            </div>
            <div className="flex flex-col gap-3 p-4">
              <div className="seg grid-cols-3" role="group" aria-label="Signature method">
                <button type="button" className="seg-btn" aria-pressed={sigMode === "draw"} onClick={() => setSigMode("draw")} data-testid="sig-mode-draw">
                  <PenLine size={12} className="mr-1 inline" aria-hidden="true" /> Draw
                </button>
                <button type="button" className="seg-btn" aria-pressed={sigMode === "type"} onClick={() => setSigMode("type")} data-testid="sig-mode-type">
                  <TypeIcon size={12} className="mr-1 inline" aria-hidden="true" /> Type
                </button>
                <button type="button" className="seg-btn" aria-pressed={sigMode === "upload"} onClick={() => setSigMode("upload")} data-testid="sig-mode-upload">
                  <Upload size={12} className="mr-1 inline" aria-hidden="true" /> Upload
                </button>
              </div>

              {sigMode === "draw" && (
                <div>
                  <div className="overflow-hidden rounded-[3px] border border-dashed border-rule bg-[#faf8f1]">
                    <canvas
                      ref={drawCanvasRef}
                      data-testid="signature-pad"
                      onPointerDown={drawStart}
                      onPointerMove={drawMove}
                      onPointerUp={(event) => void finishStroke(event)}
                      onPointerCancel={(event) => void finishStroke(event)}
                      className="block h-[180px] w-full cursor-crosshair touch-none select-none"
                      aria-label="Signature drawing pad — draw with mouse, pen or finger"
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-mute">Sign with mouse, pen or finger · padding is trimmed automatically</p>
                    <button type="button" className="btn btn-ghost px-2.5 py-1.5 text-[12px]" onClick={clearPad} data-testid="signature-pad-clear">
                      Clear pad
                    </button>
                  </div>
                </div>
              )}

              {sigMode === "type" && (
                <div className="flex flex-col gap-2">
                  <label htmlFor="sig-typed-name" className="field-label">
                    Name to sign
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      id="sig-typed-name"
                      type="text"
                      value={typedName}
                      onChange={(event) => setTypedName(event.target.value.slice(0, 60))}
                      placeholder="e.g. Ada Lovelace"
                      className="input-dark min-w-0 flex-1 text-[13px]"
                      data-testid="signature-typed-name"
                    />
                    <button type="button" className="btn btn-secondary px-3 py-2 text-[12.5px]" onClick={() => void buildTyped()} disabled={sigBusy || cleanTypedText(typedName).length === 0} data-testid="signature-type-build">
                      {sigBusy ? <LoaderCircle size={13} className="animate-spin" aria-hidden="true" /> : <TypeIcon size={13} aria-hidden="true" />}
                      Use this signature
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Signature font">
                    {DRAW_FONTS.map((font) => (
                      <button
                        key={font.id}
                        type="button"
                        aria-pressed={typedFont === font.id}
                        onClick={() => setTypedFont(font.id)}
                        data-testid={`signature-font-${font.id}`}
                        className={`rounded-[3px] border px-2.5 py-1.5 text-[12px] transition ${typedFont === font.id ? "border-flame bg-flame/10 text-paper" : "border-rule bg-ink-2/50 text-paper-dim hover:border-mute"}`}
                        style={{ fontFamily: font.css }}
                      >
                        {font.label}
                      </button>
                    ))}
                  </div>
                  <p className="hint">The typed signature is drawn with a system font onto a transparent PNG, so it looks the same in the saved PDF.</p>
                </div>
              )}

              {sigMode === "upload" && (
                <div>
                  <label htmlFor="sig-upload" className="field-label">
                    Signature image
                  </label>
                  <input
                    id="sig-upload"
                    type="file"
                    accept="image/png,image/jpeg"
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = "";
                      if (file) void uploadSignature(file);
                    }}
                    className="input-dark mt-1.5 w-full text-[12px] file:mr-3 file:rounded-[2px] file:border-0 file:bg-ink file:px-2.5 file:py-1.5 file:text-[12px] file:text-paper"
                    data-testid="signature-upload"
                  />
                  <p className="hint mt-1.5">PNG with transparency works best; JPEG is fine on a white background. Up to 10 MB and 1600 px per side.</p>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-[12px] text-paper-dim">
                  <span className="field-label">Ink colour</span>
                  <input
                    type="color"
                    value={ink}
                    onChange={(event) => setInk(event.target.value)}
                    className="h-7 w-9 cursor-pointer rounded-[2px] border border-rule bg-ink p-0.5"
                    aria-label="Signature ink colour"
                    data-testid="signature-ink"
                  />
                </label>
                {signature && (
                  <div className="flex min-w-0 flex-1 items-center gap-2 rounded-[3px] border border-mint/35 bg-mint/5 px-2.5 py-1.5" data-testid="signature-ready">
                    <img loading="lazy" decoding="async" src={signature.url} alt="Signature preview" className="h-8 max-w-[120px] object-contain" />
                    <span className="truncate font-mono text-[10px] uppercase tracking-[0.08em] text-mint">
                      {signature.label} · {signature.width} × {signature.height} px
                    </span>
                  </div>
                )}
              </div>
              {sigError && (
                <Notice tone="error">
                  <span data-testid="signature-error">{sigError}</span>
                </Notice>
              )}
            </div>
          </section>

          <section className="panel overflow-hidden" aria-label="Page placement">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-2.5">
              <p className="field-label">Preview &amp; placement (page 1)</p>
              {previewBusy && (
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                  <LoaderCircle size={12} className="animate-spin" aria-hidden="true" /> Rendering
                </span>
              )}
            </div>
            <div className="flex flex-col gap-3 p-4">
              {previewError && <Notice tone="error">{previewError}</Notice>}
              {!preview && !previewError ? (
                <p className="py-10 text-center text-[12.5px] text-mute">Rendering page 1 with the local PDF worker…</p>
              ) : preview ? (
                <div className="relative mx-auto inline-block max-w-full overflow-hidden rounded-[3px] border border-rule bg-[#050807]" data-testid="sign-preview-frame">
                  <div
                    className="relative touch-none select-none"
                    style={{ width: preview.width > 0 ? Math.min(PREVIEW_MAX_WIDTH, Math.round((preview.width / preview.height) * Math.min(PREVIEW_MAX_HEIGHT, PREVIEW_MAX_WIDTH * 1.3))) : PREVIEW_MAX_WIDTH }}
                    onPointerDown={onPreviewPointerDown}
                    onPointerMove={onPreviewPointerMove}
                    onPointerUp={endPreviewDrag}
                    onPointerCancel={endPreviewDrag}
                  >
                    <img loading="lazy" decoding="async" src={preview.url} alt="Preview of page 1" className="block h-auto w-full" draggable={false} />
                    {signature && box && (
                      <div
                        data-testid="signature-overlay"
                        className="absolute cursor-move border border-dashed border-flame/80"
                        style={{ left: `${box.leftPct}%`, top: `${box.topPct}%`, width: `${box.widthPct}%`, height: `${box.heightPct}%` }}
                        title="Drag to move the signature"
                      >
                        <img loading="lazy" decoding="async" src={signature.url} alt="" className="h-full w-full object-contain" style={{ opacity: placement.opacity }} draggable={false} />
                        <span className="absolute -left-px -top-4 rounded-[2px] bg-flame px-1 font-mono text-[8.5px] uppercase tracking-[0.06em] text-ink">Signature</span>
                      </div>
                    )}
                  </div>
                </div>
              ) : null}
              {preview && !signature && (
                <p className="text-center font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                  Add a signature above and it appears here — drag it to position
                </p>
              )}
              {preview && signature && (
                <p className="text-center font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                  Drag the dashed box on the preview, or fine-tune with the sliders
                </p>
              )}
            </div>
          </section>

          <Notice tone="info">
            <p className="font-medium">How signing works</p>
            <p className="mt-1 text-paper-dim">
              The signature image is embedded into the PDF and drawn once per selected page at the chosen position, width and
              opacity, respecting each page&apos;s existing rotation so it reads upright. It becomes part of the page content
              (flattened) — some tools call this a visual or wet-ink signature. It is <strong className="font-semibold text-paper">not</strong> a
              certificate-based digital signature and doesn&apos;t prove who signed; use a qualified e-signature service when that
              matters.
            </p>
          </Notice>
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="Signing settings">
            <div className="flex items-center gap-2">
              <PenLine size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Place &amp; sign</p>
            </div>

            <label htmlFor="sign-pages" className="field-label mt-4">
              Pages to sign
            </label>
            <input
              id="sign-pages"
              type="text"
              value={pagesSpec}
              onChange={(event) => setPagesSpec(event.target.value)}
              placeholder="all or 1,3,5"
              className="input-dark mt-1.5 w-full font-mono text-[12.5px]"
              data-testid="sign-pages"
            />
            {plan.error ? (
              <p className="mt-1.5 text-[11.5px] text-flame">{plan.error}</p>
            ) : (
              <p className="hint mt-1.5">
                {plan.pages?.length ?? 0} of {source.pageCount} {source.pageCount === 1 ? "page" : "pages"} will be signed · use all, 1-3, or 1,4
              </p>
            )}

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="sig-x" className="field-label">
                  Horizontal position
                </label>
                <input
                  id="sig-x"
                  type="range"
                  min={0}
                  max={90}
                  step={1}
                  value={placement.xPct}
                  onChange={(event) => setPlacement((current) => ({ ...current, xPct: Number(event.currentTarget.value) }))}
                  className="range mt-2"
                  data-testid="sig-x"
                />
                <span className="font-mono text-[10px] tabular-nums text-mute">{placement.xPct}% from left</span>
              </div>
              <div>
                <label htmlFor="sig-y" className="field-label">
                  Vertical position
                </label>
                <input
                  id="sig-y"
                  type="range"
                  min={0}
                  max={92}
                  step={1}
                  value={placement.yPct}
                  onChange={(event) => setPlacement((current) => ({ ...current, yPct: Number(event.currentTarget.value) }))}
                  className="range mt-2"
                  data-testid="sig-y"
                />
                <span className="font-mono text-[10px] tabular-nums text-mute">{placement.yPct}% from top</span>
              </div>
              <div>
                <label htmlFor="sig-width" className="field-label">
                  Signature width
                </label>
                <input
                  id="sig-width"
                  type="range"
                  min={8}
                  max={60}
                  step={1}
                  value={placement.widthPct}
                  onChange={(event) => setPlacement((current) => ({ ...current, widthPct: Number(event.currentTarget.value) }))}
                  className="range mt-2"
                  data-testid="sig-width"
                />
                <span className="font-mono text-[10px] tabular-nums text-mute">{placement.widthPct}% of page width</span>
              </div>
              <div>
                <label htmlFor="sig-opacity" className="field-label">
                  Opacity
                </label>
                <input
                  id="sig-opacity"
                  type="range"
                  min={20}
                  max={100}
                  step={5}
                  value={Math.round(placement.opacity * 100)}
                  onChange={(event) => setPlacement((current) => ({ ...current, opacity: Number(event.currentTarget.value) / 100 }))}
                  className="range mt-2"
                  data-testid="sig-opacity"
                />
                <span className="font-mono text-[10px] tabular-nums text-mute">{Math.round(placement.opacity * 100)}%</span>
              </div>
            </div>

            <div className="mt-4 rounded-[3px] border border-rule bg-ink-2/50 px-3 py-2.5 text-[12px] leading-relaxed text-paper-dim" data-testid="sign-summary">
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">Summary</span>
              {!signature ? (
                <p className="mt-1">Create or upload a signature on the left, then it will be drawn on {plan.pages?.length ?? 0} selected {plan.pages?.length === 1 ? "page" : "pages"}.</p>
              ) : (
                <p className="mt-1">
                  A {signature.width} × {signature.height} px signature at {placement.widthPct}% of page width, {placement.xPct}% from the left and {placement.yPct}% from the top, at {Math.round(placement.opacity * 100)}% opacity, on{" "}
                  <span className="font-semibold text-paper">{plan.pages?.length ?? 0}</span> {plan.pages?.length === 1 ? "page" : "pages"}.
                </p>
              )}
            </div>

            <button
              type="button"
              className="btn btn-primary mt-4 w-full justify-center px-3 py-2.5 text-[13px]"
              onClick={() => void sign()}
              disabled={!canSign}
              data-testid="sign-run"
            >
              {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
              Sign PDF &amp; download copy
            </button>
            {progress && (
              <p className="mt-2 text-center font-mono text-[10.5px] uppercase tracking-[0.1em] text-amber" data-testid="sign-progress">
                {progress}
              </p>
            )}
            {error && (
              <Notice tone="error" className="mt-3">
                <span data-testid="sign-error">{error}</span>
              </Notice>
            )}

            {outcome && (
              <div className="mt-4 rounded-[3px] border border-mint/35 bg-mint/5 px-3 py-2.5" data-testid="sign-saved">
                <p className="flex items-center gap-2 text-[12.5px] font-semibold text-mint">
                  <Download size={14} aria-hidden="true" /> Saved {outcome.name} · {formatBytes(outcome.size)}
                </p>
                <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                  Signed {outcome.pages.length === 1 ? "page" : "pages"} {outcome.pages.join(", ")}
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-[11.5px] leading-relaxed text-paper-dim">
                  {outcome.notices.map((notice) => (
                    <li key={notice}>{notice}</li>
                  ))}
                </ul>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button type="button" className="btn btn-secondary px-2.5 py-1.5 text-[12px]" onClick={() => downloadBlob(outcome.blob, outcome.name)}>
                    <Download size={13} aria-hidden="true" /> Download again
                  </button>
                  <a className="btn btn-ghost px-2.5 py-1.5 text-[12px]" href={outcome.url} target="_blank" rel="noreferrer" data-testid="sign-open">
                    Open in a new tab
                  </a>
                </div>
              </div>
            )}
          </section>

          <Notice tone="warn">
            <p className="font-medium">Honest notes</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
              <li>This is a visual signature drawn into the page content. It is not a certificate-based digital signature, doesn&apos;t lock the document, and anyone can still edit the file afterwards.</li>
              <li>Signing rewrites the PDF, so existing digital signatures become invalid. The signature only shows on the pages and position you choose — the same placement is used on every selected page.</li>
              <li>The preview shows page 1; check the saved PDF if later pages are rotated or a different size. Annotations and form fields are not moved.</li>
              <li>Caps: 150 MB and {MAX_PAGES} pages. Password-protected PDFs can&apos;t be opened here. Your drawing and uploaded image stay in this tab&apos;s memory and are never uploaded.</li>
            </ul>
          </Notice>
        </aside>
      </div>
    </ToolFrame>
  );
}

function copyBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}
