import { useCallback, useEffect, useRef, useState } from "react";
import { Download, FileOutput, FileText, LoaderCircle, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadBlob, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { closePdfDocument, openPdfDocument, pdfJsErrorMessage, renderPageToCanvas, type PDFDocumentProxy } from "../../lib/pdfjs";
import { itemsToLines, toPositionedText, type PositionedText } from "../../lib/pdfText";
import { pdfToCsvText, pdfToDocx, pdfToHtmlText, pdfToMarkdownText, type ConvertedTextPage } from "../../lib/pdfPagesToOffice";
import { buildPptxFromImages, buildTextPdf } from "../../lib/pdfConvert";
import { parseRangeList } from "../../lib/ranges";
import { createSamplePdf } from "../../lib/samplePdf";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("pdf-convert")!;
const MAX_BYTES = 150 * 1024 * 1024;
const MAX_PAGES = 100;
const MAX_PPTX_SLIDES = 60;

type InputKind = "pdf" | "text" | "markdown" | "html" | "csv";
type OutputKind = "docx" | "markdown" | "html" | "csv" | "pptx" | "pdf";

interface SourceFile {
  name: string;
  kind: InputKind;
  size: number;
  bytes: Uint8Array;
  text?: string;
  pageCount?: number;
}

interface ResultFile {
  name: string;
  blob: Blob;
  url: string;
  detail: string;
}

const INPUT_LABELS: Record<InputKind, string> = { pdf: "PDF", text: "Plain text", markdown: "Markdown", html: "HTML source", csv: "CSV" };
const OUTPUT_LABELS: Record<OutputKind, string> = { docx: "Word (.docx)", markdown: "Markdown (.md)", html: "HTML", csv: "CSV", pptx: "PowerPoint (.pptx)", pdf: "PDF (from text)" };

const OUTPUTS_FOR: Record<InputKind, OutputKind[]> = {
  pdf: ["docx", "markdown", "html", "csv", "pptx"],
  text: ["pdf"],
  markdown: ["pdf", "html"],
  html: ["pdf"],
  csv: ["pdf"],
};

const SAMPLE_MARKDOWN = `# Field notes

A short **markdown** sample with headings, lists and a horizontal rule.

## Highlights

- Trail camera sales grew in the north
- The south region was flat
- Stock checks happen on Mondays

1. Confirm the figures
2. Send the report

---

Prepared on this device.
`;

const SAMPLE_TEXT = `All For One — text to PDF sample

This plain text file is wrapped to A4 margins and written with the PDF standard Helvetica font.
Non-Latin characters such as 東京 are removed with a warning because the standard font cannot draw them.
`;

const SAMPLE_HTML = `<h1>HTML to PDF sample</h1>
<p>This is a small HTML fragment. Tags are stripped and text is laid out as a clean PDF using standard fonts.</p>
<ul><li>Lists become bullets</li><li>Headings keep their size</li></ul>`;

const SAMPLE_CSV = `Item,Region,Units,Revenue
Trail camera,North,120,4800
Tripod,South,95,3800
Head torch,East,140,5600
`;

function detectKind(name: string, mime: string): InputKind {
  const lower = name.toLowerCase();
  if (mime === "application/pdf" || lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".md") || lower.endsWith(".markdown") || mime === "text/markdown") return "markdown";
  if (lower.endsWith(".html") || lower.endsWith(".htm") || mime === "text/html") return "html";
  if (lower.endsWith(".csv") || lower.endsWith(".tsv") || mime === "text/csv") return "csv";
  return "text";
}

/** Crude HTML → structured lines for the text-PDF path: block tags become line breaks, list items get bullets, everything is entity-decoded and tag-stripped. */
export function htmlToStructuredText(source: string): string {
  const withoutNonContent = source
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, "");
  const decoded = withoutNonContent
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) => String.fromCodePoint(Number.parseInt(code, 16)));
  let text = decoded
    .replace(/<h([1-4])[^>]*>([\s\S]*?)<\/h\1>/gi, (_match, level: string, inner: string) => `\n${"#".repeat(Number(level))} ${inner.replace(/<[^>]+>/g, "").trim()}\n`)
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_match, inner: string) => `\n- ${inner.replace(/<[^>]+>/g, "").trim()}`)
    .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_match, inner: string) => `\n> ${inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()}\n`)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|header|footer|tr|table|ul|ol|pre|blockquote|h[1-6])>/gi, "\n")
    .replace(/<(p|div|section|article|header|footer|tr|table|ul|ol|pre|blockquote)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  text = text
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n\n")
    .trim();
  return `${text}\n`;
}

function kindForFile(file: File): InputKind {
  return detectKind(file.name, file.type);
}

function kindForPasted(text: string): InputKind {
  const trimmed = text.trim();
  if (trimmed.startsWith("<") && /<\/?[a-z][\s\S]*>/i.test(trimmed)) return "html";
  if (/^#{1,4}\s+\S/m.test(trimmed) || /\*\*[^*]+\*\*/.test(trimmed) || /^[-*]\s+\S/m.test(trimmed)) return "markdown";
  const firstLine = trimmed.split(/\r?\n/, 1)[0] ?? "";
  if (firstLine.includes(",") && trimmed.split(/\r?\n/).length > 1 && trimmed.split(/\r?\n/).every((line) => line.split(",").length >= 2)) return "csv";
  return "text";
}

function containsNonLatin(text: string): boolean {
  // Characters outside the WinAnsi range that the standard fonts can draw.
  // eslint-disable-next-line no-control-regex
  return /[^\u0000-\u00ff\u2010-\u2027\u2030-\u205e\u20ac]/.test(text);
}

export default function PdfConvertTool() {
  const [source, setSource] = useState<SourceFile | null>(null);
  const [pasted, setPasted] = useState("");
  const [pastedKind, setPastedKind] = useState<InputKind>("markdown");
  const [target, setTarget] = useState<OutputKind>("docx");
  const [pagesSpec, setPagesSpec] = useState("all");
  const [pdfTitle, setPdfTitle] = useState("Converted document");
  const [fontSize, setFontSize] = useState(11);
  const [pageSize, setPageSize] = useState<"a4" | "letter">("a4");
  const [delimiter, setDelimiter] = useState<"," | ";" | "\t">(",");
  const [pageBreaks, setPageBreaks] = useState(true);
  const [dpi, setDpi] = useState<number>(110);
  const [quality, setQuality] = useState(72);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<ResultFile | null>(null);
  const resultUrlRef = useRef<string | null>(null);

  const clearResult = useCallback(() => {
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    resultUrlRef.current = null;
    setResult(null);
    setError(null);
    setNotice(null);
    setProgress(null);
  }, []);

  useEffect(
    () => () => {
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    },
    [],
  );

  const loadBytes = useCallback(
    async (name: string, bytes: Uint8Array, kind: InputKind, size: number, text?: string) => {
      const run = startToolRun(meta.slug, "reading a document");
      setBusy(true);
      setLoadError(null);
      clearResult();
      let doc: PDFDocumentProxy | null = null;
      try {
        let pageCount: number | undefined;
        if (kind === "pdf") {
          doc = await openPdfDocument(bytes, run);
          run.guard();
          pageCount = doc.numPages;
          if (pageCount > MAX_PAGES) throw new Error(`This PDF has ${pageCount} pages — the conversion cap is ${MAX_PAGES} pages. Split it first.`);
        }
        const next: SourceFile = { name, kind, size, bytes, text, pageCount };
        setSource(next);
        setPagesSpec("all");
        setPdfTitle(name.replace(/\.[^.]+$/, "") || "Converted document");
        setTarget(OUTPUTS_FOR[kind][0]!);
      } catch (caught) {
        if (isRunCancelled(caught) || run.cancelled) return;
        setLoadError(pdfJsErrorMessage(caught));
      } finally {
        await closePdfDocument(doc);
        run.finish();
        if (!run.cancelled) setBusy(false);
      }
    },
    [clearResult],
  );

  const loadFile = useCallback(
    async (file: File) => {
      setLoadError(null);
      if (file.size > MAX_BYTES) {
        setLoadError("That file is larger than 150 MB. Try splitting it first.");
        return;
      }
      const run = startToolRun(meta.slug, "reading a file");
      try {
        const bytes = await readBytes(file);
        run.guard();
        const kind = kindForFile(file);
        const text = kind === "pdf" ? undefined : await file.text();
        run.guard();
        run.finish();
        await loadBytes(file.name, bytes, kind, file.size, text);
      } catch (caught) {
        if (isRunCancelled(caught) || run.cancelled) return;
        setLoadError(caught instanceof Error ? caught.message : "Couldn't read that file.");
        run.finish();
      }
    },
    [loadBytes],
  );

  const loadSamplePdf = async () => {
    if (sampleBusy || busy) return;
    const run = startToolRun(meta.slug, "preparing a sample PDF");
    setSampleBusy(true);
    try {
      const file = await createSamplePdf();
      run.guard();
      const bytes = await readBytes(file);
      run.guard();
      run.finish();
      await loadBytes(file.name, bytes, "pdf", file.size);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setLoadError(caught instanceof Error ? caught.message : "Couldn't prepare the sample PDF.");
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  const loadSampleText = (kind: "markdown" | "text" | "html" | "csv") => {
    const text = kind === "markdown" ? SAMPLE_MARKDOWN : kind === "text" ? SAMPLE_TEXT : kind === "html" ? SAMPLE_HTML : SAMPLE_CSV;
    const name = kind === "markdown" ? "allforone-sample-notes.md" : kind === "text" ? "allforone-sample-note.txt" : kind === "html" ? "allforone-sample-page.html" : "allforone-sample-table.csv";
    const bytes = new TextEncoder().encode(text);
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    void loadBytes(name, copy, kind, copy.length, text);
  };

  const usePasted = () => {
    if (pasted.trim().length === 0) {
      setLoadError("Paste some text, Markdown, HTML or CSV first.");
      return;
    }
    const kind = pastedKind === "pdf" ? kindForPasted(pasted) : pastedKind;
    const bytes = new TextEncoder().encode(pasted);
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const name = kind === "markdown" ? "pasted.md" : kind === "html" ? "pasted.html" : kind === "csv" ? "pasted.csv" : "pasted.txt";
    void loadBytes(name, copy, kind, copy.length, pasted);
  };

  const resetSource = () => {
    clearResult();
    setSource(null);
    setLoadError(null);
  };

  const outputs = source ? OUTPUTS_FOR[source.kind] : [];

  const pagePlan = (() => {
    if (!source || source.kind !== "pdf" || source.pageCount === undefined) return { pages: [] as number[], error: null as string | null };
    try {
      return { pages: parseRangeList(pagesSpec, source.pageCount), error: null };
    } catch (caught) {
      return { pages: [], error: caught instanceof Error ? caught.message : "That page range doesn't make sense." };
    }
  })();

  const convert = async () => {
    if (!source || busy) return;
    const run = startToolRun(meta.slug, "converting the document");
    setBusy(true);
    setError(null);
    setNotice(null);
    setProgress(null);
    clearResult();
    let resultDoc: PDFDocumentProxy | null = null;
    try {
      const stem = safeStem(source.name, "document");
      const publish = (name: string, bytes: Uint8Array, mime: string, detail: string, warnings: string[] = []) => {
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const blob = new Blob([copy], { type: mime });
        const url = URL.createObjectURL(blob);
        resultUrlRef.current = url;
        setResult({ name, blob, url, detail });
        if (warnings.length > 0) setNotice(warnings.join(" "));
        downloadBlob(blob, name);
      };

      if (source.kind === "pdf") {
        if (pagePlan.error) throw new Error(pagePlan.error);
        if (pagePlan.pages.length === 0) throw new Error("Select at least one page to convert.");
        if (target === "pptx") {
          if (pagePlan.pages.length > MAX_PPTX_SLIDES) throw new Error(`PowerPoint export is capped at ${MAX_PPTX_SLIDES} slides — select fewer pages.`);
          resultDoc = await openPdfDocument(source.bytes, run);
          const slides: Array<{ jpeg: Uint8Array; widthPx: number; heightPx: number }> = [];
          const scale = dpi / 72;
          for (let index = 0; index < pagePlan.pages.length; index += 1) {
            run.guard();
            const pageNumber = pagePlan.pages[index]!;
            setProgress(`Rendering page ${pageNumber} as slide ${index + 1} of ${pagePlan.pages.length}…`);
            const page = await resultDoc.getPage(pageNumber);
            run.guard();
            const base = page.getViewport({ scale: 1 });
            const canvas = await renderPageToCanvas(page, { scale }, run);
            run.guard();
            const jpeg = await new Promise<Uint8Array>((resolve, reject) => {
              canvas.toBlob(
                async (blob) => {
                  if (!blob) {
                    reject(new Error("Couldn't encode a slide as JPEG in this browser."));
                    return;
                  }
                  const buffer = await blob.arrayBuffer();
                  const out = new Uint8Array(buffer.byteLength);
                  out.set(new Uint8Array(buffer));
                  resolve(out);
                },
                "image/jpeg",
                quality / 100,
              );
            });
            canvas.width = 0;
            canvas.height = 0;
            run.guard();
            slides.push({ jpeg, widthPx: Math.floor(base.width * scale), heightPx: Math.floor(base.height * scale) });
            await new Promise((resolve) => setTimeout(resolve, 0));
          }
          await closePdfDocument(resultDoc);
          resultDoc = null;
          run.guard();
          setProgress("Building the PowerPoint file…");
          await new Promise((resolve) => setTimeout(resolve, 0));
          const pptx = buildPptxFromImages(slides, { title: pdfTitle || stem });
          publish(`${stem}.pptx`, pptx.bytes, "application/vnd.openxmlformats-officedocument.presentationml.presentation", `${pptx.slides} slides · one full-page JPEG per slide at ${dpi} dpi / ${quality}% quality`);
          return;
        }

        // Text-based outputs need the positioned text of each selected page.
        resultDoc = await openPdfDocument(source.bytes, run);
        const loadedPages: ConvertedTextPage[] = [];
        for (const pageNumber of pagePlan.pages) {
          run.guard();
          setProgress(`Reading text from page ${pageNumber}…`);
          const page = await resultDoc.getPage(pageNumber);
          run.guard();
          const content = await page.getTextContent();
          run.guard();
          const items: PositionedText[] = toPositionedText(content.items as ReadonlyArray<{ str?: string; transform?: number[]; width?: number; height?: number }>);
          loadedPages.push({ page: pageNumber, items });
        }
        await closePdfDocument(resultDoc);
        resultDoc = null;
        run.guard();
        const emptyPages = loadedPages.filter((page) => page.items.length === 0).map((page) => page.page);
        const emptinessNote = emptyPages.length === loadedPages.length
          ? "None of the selected pages has selectable text (they may be scanned images) — the output will be mostly blank. Use PDF → images for scans."
          : emptyPages.length > 0
            ? `Page${emptyPages.length === 1 ? "" : "s"} ${emptyPages.join(", ")} had no selectable text (scanned images?) and came out blank.`
            : "";
        const warnings = emptinessNote ? [emptinessNote] : [];

        if (target === "docx") {
          setProgress("Writing the Word document…");
          await new Promise((resolve) => setTimeout(resolve, 0));
          const { result: docx, summary } = await pdfToDocx(pagePlan.pages, async (pageNumber) => {
            const found = loadedPages.find((page) => page.page === pageNumber);
            return found?.items ?? [];
          }, pdfTitle || stem);
          run.guard();
          publish(`${stem}.docx`, docx.bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", `${summary.pages} pages · ${docx.headings} headings · ${docx.paragraphs} paragraphs · ${docx.listItems} list items`, warnings);
        } else if (target === "markdown") {
          const markdown = pdfToMarkdownText(loadedPages, { pageBreaks });
          run.guard();
          publish(`${stem}.md`, new TextEncoder().encode(markdown), "text/markdown;charset=utf-8", `${loadedPages.length} pages · ${markdown.length.toLocaleString("en-GB")} characters · ${loadedPages.reduce((total, page) => total + itemsToLines(page.items).length, 0)} lines`, warnings);
        } else if (target === "html") {
          const html = pdfToHtmlText(loadedPages, pdfTitle || stem);
          run.guard();
          publish(`${stem}.html`, new TextEncoder().encode(html), "text/html;charset=utf-8", `${loadedPages.length} pages · standalone HTML with escaped text and print page breaks`, warnings);
        } else if (target === "csv") {
          const csv = pdfToCsvText(loadedPages, delimiter);
          if (csv.error) throw new Error(csv.error);
          publish(`${stem}.csv`, new TextEncoder().encode(csv.csv), "text/csv;charset=utf-8", `${csv.tables} table${csv.tables === 1 ? "" : "s"} · ${csv.rows} rows · delimiter ${delimiter === "\t" ? "tab" : delimiter === ";" ? "semicolon" : "comma"}`, warnings);
        }
        return;
      }

      // Text-family sources → PDF (text, Markdown, HTML, CSV).
      const rawText = source.text ?? new TextDecoder().decode(source.bytes);
      const a4 = pageSize === "a4" ? { pageWidth: 595.28, pageHeight: 841.89 } : { pageWidth: 612, pageHeight: 792 };
      setProgress("Laying out the PDF…");
      await new Promise((resolve) => setTimeout(resolve, 0));
      let layoutText: string;
      let markdownMode = false;
      const warnings: string[] = [];
      if (source.kind === "markdown") {
        layoutText = rawText;
        markdownMode = true;
      } else if (source.kind === "html") {
        layoutText = htmlToStructuredText(rawText);
        markdownMode = true;
      } else if (source.kind === "csv") {
        // Render CSV as a fixed-width table using a monospace Courier font.
        const rows = rawText.replace(/\r\n?/g, "\n").split("\n").filter((line) => line.trim().length > 0).map((line) => line.split(source.name.toLowerCase().endsWith(".tsv") ? "\t" : delimiter));
        const widths: number[] = [];
        for (const row of rows) row.forEach((cell, index) => { widths[index] = Math.max(widths[index] ?? 0, Math.min(28, cell.length)); });
        layoutText = rows.map((row) => row.map((cell, index) => (index === row.length - 1 ? cell : cell.padEnd(widths[index]!))).join("  ")).join("\n");
        markdownMode = false;
      } else {
        layoutText = rawText;
        markdownMode = false;
      }
      const pdf = await buildTextPdf(layoutText, { ...a4, margin: 56, fontSize, markdown: markdownMode, title: pdfTitle || stem });
      run.guard();
      if (pdf.dropped.length > 0) {
        warnings.push(`Removed ${pdf.dropped.length} character${pdf.dropped.length === 1 ? "" : "s"} the standard PDF font can't draw: ${pdf.dropped.slice(0, 12)}${pdf.dropped.length > 12 ? "…" : ""}`);
      }
      const detail =
        source.kind === "csv"
          ? `${pdf.pages} page${pdf.pages === 1 ? "" : "s"} · ${pdf.lines} table rows · Courier monospace`
          : `${pdf.pages} page${pdf.pages === 1 ? "" : "s"} · ${pdf.lines} lines · ${fontSize} pt ${source.kind === "text" ? "Helvetica" : "headings/lists styled"}`;
      publish(`${stem}.pdf`, pdf.bytes, "application/pdf", detail, warnings);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(caught instanceof Error ? caught.message : "That conversion failed.");
    } finally {
      await closePdfDocument(resultDoc);
      run.finish();
      if (!run.cancelled) {
        setBusy(false);
        setProgress(null);
      }
    }
  };

  const nonLatin = (() => {
    if (!source) return false;
    const text = source.text ?? "";
    return text.length > 0 && containsNonLatin(text);
  })();

  if (!source) {
    return (
      <ToolFrame meta={meta}>
        <div className="mx-auto flex max-w-3xl flex-col gap-4">
          <ToolDrop
            accept=".pdf,.md,.markdown,.txt,.html,.htm,.csv,.tsv,application/pdf,text/markdown,text/plain,text/html,text/csv,text/tab-separated-values"
            onFiles={(files) => {
              const file = files[0];
              if (file) void loadFile(file);
            }}
            title="Drop a PDF, Markdown, text, HTML or CSV file to convert"
            hint="PDF → Word / Markdown / HTML / CSV / PowerPoint · text, Markdown, HTML, CSV → PDF · up to 150 MB · stays on this device"
            icon={busy || sampleBusy ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <FileOutput size={18} aria-hidden="true" />}
            disabled={busy || sampleBusy}
            onSample={() => void loadSamplePdf()}
            sampleLabel="Try it with a 4-page sample PDF"
            sampleBusy={sampleBusy}
          />
          <div className="panel p-4 sm:p-5" aria-label="Paste text">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <label htmlFor="pdfconv-paste" className="field-label block">
                  Or paste text, Markdown, HTML or CSV
                </label>
                <p className="hint mt-1">Converted to a PDF on this device — headings, bullets, code and rules are styled for Markdown.</p>
              </div>
              <div className="seg grid-cols-4" role="group" aria-label="Pasted content type">
                {(["markdown", "text", "html", "csv"] as const).map((kind) => (
                  <button key={kind} type="button" className="seg-btn px-2 py-1.5 text-[11px]" aria-pressed={pastedKind === kind} onClick={() => setPastedKind(kind)} data-testid={`paste-kind-${kind}`}>
                    {kind === "markdown" ? "Markdown" : kind === "text" ? "Text" : kind === "html" ? "HTML" : "CSV"}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              id="pdfconv-paste"
              value={pasted}
              onChange={(event) => setPasted(event.target.value)}
              rows={5}
              spellCheck={false}
              placeholder="# Report title&#10;&#10;Paste something to turn into a PDF…"
              className="input-dark mt-2 w-full resize-y font-mono text-[12.5px]"
              data-testid="pdfconv-paste"
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button type="button" className="btn btn-secondary px-3 py-2 text-[12.5px]" onClick={usePasted} disabled={pasted.trim().length === 0 || busy} data-testid="pdfconv-paste-go">
                Use pasted {pastedKind === "markdown" ? "Markdown" : pastedKind === "text" ? "text" : pastedKind.toUpperCase()}
              </button>
              <button type="button" className="btn btn-ghost px-2.5 py-2 text-[12px]" onClick={() => loadSampleText("markdown")} disabled={busy}>Markdown sample</button>
              <button type="button" className="btn btn-ghost px-2.5 py-2 text-[12px]" onClick={() => loadSampleText("text")} disabled={busy}>Text sample</button>
              <button type="button" className="btn btn-ghost px-2.5 py-2 text-[12px]" onClick={() => loadSampleText("html")} disabled={busy}>HTML sample</button>
              <button type="button" className="btn btn-ghost px-2.5 py-2 text-[12px]" onClick={() => loadSampleText("csv")} disabled={busy}>CSV sample</button>
            </div>
          </div>
          {loadError && <Notice tone="error">{loadError}</Notice>}
          <Notice tone="info">
            <p className="font-medium">What converts to what</p>
            <p className="mt-1 text-paper-dim">
              <strong className="font-semibold text-paper">PDF → Word (.docx)</strong> rebuilds headings from text size, paragraphs, bullet/numbered lists and simple tables from positioned text
              (beta: no OCR, columns and merged cells are approximate). <strong className="font-semibold text-paper">PDF → Markdown</strong> adds heading levels, lists, fenced code blocks and markdown
              tables. <strong className="font-semibold text-paper">PDF → HTML</strong> writes one standalone escaped file with print page breaks. <strong className="font-semibold text-paper">PDF → CSV</strong>{" "}
              exports reconstructed table rows. <strong className="font-semibold text-paper">PDF → PowerPoint</strong> puts each page render on a full-slide JPEG.{" "}
              <strong className="font-semibold text-paper">Text / Markdown / HTML / CSV → PDF</strong> wraps text with standard fonts, styles Markdown headings/lists/code/rules, strips HTML tags and lays CSV out in
              monospace columns. Everything runs in this tab; no files or text are uploaded.
            </p>
          </Notice>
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
                {source.kind === "pdf" ? <FileText size={16} aria-hidden="true" /> : <FileOutput size={16} aria-hidden="true" />}
              </span>
              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-semibold text-paper" title={source.name}>
                  {source.name}
                </p>
                <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {INPUT_LABELS[source.kind]} · {source.pageCount ? `${source.pageCount} pages · ` : ""}
                  {formatBytes(source.size)}
                </p>
              </div>
            </div>
            <button type="button" className="btn btn-ghost shrink-0 px-2.5 py-1.5 text-[12px]" onClick={resetSource} disabled={busy}>
              <X size={13} aria-hidden="true" /> Different file
            </button>
          </section>

          <section className="panel p-4 sm:p-5" aria-label="Conversion options">
            <div className="flex items-center gap-2">
              <FileOutput size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Convert to</p>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Output format">
              {outputs.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={target === option}
                  onClick={() => {
                    setTarget(option);
                    clearResult();
                  }}
                  data-testid={`pdfconv-target-${option}`}
                  className={`rounded-[3px] border px-2.5 py-1.5 text-[11.5px] transition ${target === option ? "border-flame bg-flame/10 text-paper" : "border-rule bg-ink-2/50 text-paper-dim hover:border-mute"}`}
                >
                  {OUTPUT_LABELS[option]}
                </button>
              ))}
            </div>

            {source.kind === "pdf" && target !== "pptx" && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="pdfconv-pages" className="field-label block">
                    Pages
                  </label>
                  <input
                    id="pdfconv-pages"
                    type="text"
                    value={pagesSpec}
                    onChange={(event) => setPagesSpec(event.target.value)}
                    spellCheck={false}
                    placeholder="all or 1-3,5"
                    className="input-dark mt-1.5 w-full font-mono text-[13px]"
                    data-testid="pdfconv-pages"
                  />
                  {pagePlan.error ? (
                    <p className="mt-1 text-[11.5px] text-flame">{pagePlan.error}</p>
                  ) : (
                    <p className="hint mt-1">{pagePlan.pages.length} of {source.pageCount} pages selected</p>
                  )}
                </div>
                <div>
                  <label htmlFor="pdfconv-title" className="field-label block">
                    Document title (DOCX / HTML / PPTX metadata)
                  </label>
                  <input id="pdfconv-title" type="text" value={pdfTitle} onChange={(event) => setPdfTitle(event.target.value)} className="input-dark mt-1.5 w-full text-[13px]" data-testid="pdfconv-title" />
                </div>
              </div>
            )}

            {source.kind === "pdf" && target === "pptx" && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="pdfconv-pptx-pages" className="field-label block">Pages (one slide each)</label>
                  <input id="pdfconv-pptx-pages" type="text" value={pagesSpec} onChange={(event) => setPagesSpec(event.target.value)} spellCheck={false} className="input-dark mt-1.5 w-full font-mono text-[13px]" data-testid="pdfconv-pptx-pages" />
                  <p className="hint mt-1">{pagePlan.error ?? `${pagePlan.pages.length} slides (cap ${MAX_PPTX_SLIDES})`}</p>
                </div>
                <div>
                  <label htmlFor="pdfconv-pptx-dpi" className="field-label block">Slide render resolution</label>
                  <select id="pdfconv-pptx-dpi" value={dpi} onChange={(event) => setDpi(Number(event.target.value))} className="input-dark mt-1.5 w-full text-[12.5px]" data-testid="pdfconv-pptx-dpi">
                    <option value={72}>72 dpi (fast, small)</option>
                    <option value={110}>110 dpi (recommended)</option>
                    <option value={150}>150 dpi (sharper, larger)</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor="pdfconv-pptx-quality" className="field-label">JPEG quality</label>
                    <span className="font-mono text-[10.5px] tabular-nums text-mute" data-testid="pdfconv-pptx-quality-value">{quality}%</span>
                  </div>
                  <input id="pdfconv-pptx-quality" type="range" min={40} max={95} step={1} value={quality} onChange={(event) => setQuality(Number(event.currentTarget.value))} className="range mt-1.5" data-testid="pdfconv-pptx-quality" />
                </div>
                <p className="sm:col-span-2 text-[11.5px] leading-relaxed text-mute">
                  PowerPoint export renders each selected page to a JPEG and places it on a blank 16:9 slide — text on the slides is an image, so it isn&apos;t selectable or editable.
                </p>
              </div>
            )}

            {source.kind === "pdf" && target !== "pptx" && (
              <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
                {target === "markdown" && (
                  <label className="flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                    <input type="checkbox" className="checkbox" checked={pageBreaks} onChange={(event) => setPageBreaks(event.target.checked)} data-testid="pdfconv-pagebreaks" />
                    Put a <code className="font-mono text-[11px]">---</code> page break between pages
                  </label>
                )}
                {target === "csv" && (
                  <label className="flex items-center gap-2 text-[12px] text-paper-dim">
                    CSV delimiter
                    <select value={delimiter} onChange={(event) => setDelimiter(event.target.value as "," | ";" | "\t")} className="input-dark py-1 text-[12px]" data-testid="pdfconv-delimiter">
                      <option value=",">Comma</option>
                      <option value=";">Semicolon</option>
                      <option value="\t">Tab</option>
                    </select>
                  </label>
                )}
                {target !== "csv" && (
                  <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                    {target === "docx" ? "Beta: headings from text size, paragraphs, bullets — no OCR, columns approximate" : target === "markdown" ? "Headings, lists, code fences, tables — ignored layout is lost" : "Standalone escaped HTML with print page breaks — no scripts or remote assets"}
                  </p>
                )}
              </div>
            )}

            {source.kind !== "pdf" && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="pdfconv-fontsize" className="field-label block">Body font size</label>
                  <select id="pdfconv-fontsize" value={fontSize} onChange={(event) => setFontSize(Number(event.target.value))} className="input-dark mt-1.5 w-full text-[12.5px]" data-testid="pdfconv-fontsize">
                    <option value={9}>9 pt</option>
                    <option value={10}>10 pt</option>
                    <option value={11}>11 pt (recommended)</option>
                    <option value={12}>12 pt</option>
                    <option value={14}>14 pt</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="pdfconv-pagesize" className="field-label block">Page size</label>
                  <select id="pdfconv-pagesize" value={pageSize} onChange={(event) => setPageSize(event.target.value as "a4" | "letter")} className="input-dark mt-1.5 w-full text-[12.5px]" data-testid="pdfconv-pagesize">
                    <option value="a4">A4 (210 × 297 mm)</option>
                    <option value="letter">US Letter (8.5 × 11 in)</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="pdfconv-text-title" className="field-label block">PDF title metadata</label>
                  <input id="pdfconv-text-title" type="text" value={pdfTitle} onChange={(event) => setPdfTitle(event.target.value)} className="input-dark mt-1.5 w-full text-[13px]" data-testid="pdfconv-text-title" />
                  <p className="hint mt-1">
                    {source.kind === "html"
                      ? "Tags are stripped, headings become bold heads, list items become bullets; scripts/styles are ignored and nothing is fetched."
                      : source.kind === "markdown"
                        ? "Markdown subset: # headings, **bold**, bullet/numbered lists, ``` code blocks, --- rules and [links](url) as text."
                        : source.kind === "csv"
                          ? "CSV rows are laid out in monospace columns (Courier) with the chosen input delimiter."
                          : "Plain text is wrapped to the page margins with the standard Helvetica font."}
                  </p>
                </div>
                {nonLatin && (
                  <p className="sm:col-span-2 rounded-[3px] border border-amber/40 bg-amber/10 px-3 py-2 text-[11.5px] leading-relaxed text-amber">
                    This text contains characters outside the standard PDF font (for example CJK or emoji). They are removed when laying out the PDF and the count is reported after conversion.
                  </p>
                )}
              </div>
            )}

            <button
              type="button"
              className="btn btn-primary mt-4 w-full justify-center px-3 py-2.5 text-[13px]"
              onClick={() => void convert()}
              disabled={busy || Boolean(pagePlan.error) || (source.kind === "pdf" && pagePlan.pages.length === 0)}
              data-testid="pdfconv-run"
            >
              {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
              Convert to {OUTPUT_LABELS[target]}
            </button>
            {progress && (
              <p className="mt-2 text-center font-mono text-[10.5px] uppercase tracking-[0.1em] text-amber" data-testid="pdfconv-progress">
                {progress}
              </p>
            )}
            {error && (
              <Notice tone="error" className="mt-3">
                <span data-testid="pdfconv-error">{error}</span>
              </Notice>
            )}
            {notice && (
              <Notice tone="warn" className="mt-3">
                <span data-testid="pdfconv-notice">{notice}</span>
              </Notice>
            )}
            {result && (
              <div className="mt-4 rounded-[3px] border border-mint/35 bg-mint/5 px-3 py-2.5" data-testid="pdfconv-saved">
                <p className="flex items-center gap-2 text-[12.5px] font-semibold text-mint">
                  <Download size={14} aria-hidden="true" /> Saved {result.name} · {formatBytes(result.blob.size)}
                </p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-paper-dim" data-testid="pdfconv-detail">{result.detail}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button type="button" className="btn btn-secondary px-2.5 py-1.5 text-[12px]" onClick={() => downloadBlob(result.blob, result.name)}>
                    <Download size={13} aria-hidden="true" /> Download again
                  </button>
                  <a className="btn btn-ghost px-2.5 py-1.5 text-[12px]" href={result.url} target="_blank" rel="noreferrer" data-testid="pdfconv-open">
                    Open in a new tab
                  </a>
                </div>
              </div>
            )}
          </section>

          <section className="panel p-4 sm:p-5" aria-label="Paste text">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <label htmlFor="pdfconv-paste-inline" className="field-label block">
                  Or paste text, Markdown, HTML or CSV → PDF
                </label>
                <p className="hint mt-1">Replaces the current file with pasted text as a text source.</p>
              </div>
              <div className="seg grid-cols-4" role="group" aria-label="Pasted content type">
                {(["markdown", "text", "html", "csv"] as const).map((kind) => (
                  <button key={kind} type="button" className="seg-btn px-2 py-1.5 text-[11px]" aria-pressed={pastedKind === kind} onClick={() => setPastedKind(kind)}>
                    {kind === "markdown" ? "Markdown" : kind === "text" ? "Text" : kind === "html" ? "HTML" : "CSV"}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              id="pdfconv-paste-inline"
              value={pasted}
              onChange={(event) => setPasted(event.target.value)}
              rows={3}
              spellCheck={false}
              placeholder="Paste text here…"
              className="input-dark mt-2 w-full resize-y font-mono text-[12px]"
            />
            <div className="mt-2">
              <button
                type="button"
                className="btn btn-secondary px-3 py-2 text-[12.5px]"
                onClick={() => {
                  const kind = pastedKind === "pdf" ? kindForPasted(pasted) : pastedKind;
                  const bytes = new TextEncoder().encode(pasted);
                  const copy = new Uint8Array(bytes.length);
                  copy.set(bytes);
                  void loadBytes(kind === "markdown" ? "pasted.md" : kind === "html" ? "pasted.html" : kind === "csv" ? "pasted.csv" : "pasted.txt", copy, kind, copy.length, pasted);
                }}
                disabled={pasted.trim().length === 0 || busy}
              >
                Convert pasted text
              </button>
            </div>
          </section>
        </div>

        <aside className="flex flex-col gap-4">
          <Notice tone="warn">
            <p className="font-medium">Honest notes</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
              <li><strong className="font-semibold text-paper">PDF → Word and PDF → Markdown are beta layout reconstructions</strong> from positioned text. Headings come from glyph size and lists from bullet/number markers; multi-column layouts, merged table cells, rotated text and images aren&apos;t carried over.</li>
              <li>Scanned PDFs (images, no text layer) produce blank text outputs; use <em>PDF → images</em> for scans. PDF → PowerPoint renders each page to a JPEG instead, so scans work there as pictures.</li>
              <li>PDF → CSV exports rows guessed as tables (two or more columns with wide gaps); a page with no table returns a message instead of a file.</li>
              <li>Text-family → PDF uses the built-in Helvetica/Courier standard fonts. Characters outside WinAnsi (CJK, emoji, many symbols) are dropped and the count is reported. Markdown support is a small subset (headings, bold, lists, code blocks, rules, links as text).</li>
              <li>Caps: 150 MB per file, {MAX_PAGES} pages, {MAX_PPTX_SLIDES} PowerPoint slides. Password-protected PDFs can&apos;t be opened here.</li>
            </ul>
          </Notice>
          <section className="panel p-4 sm:p-5" aria-label="Conversion steps">
            <p className="field-label">Supported conversions</p>
            <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-[11.5px]">
              {[
                ["PDF", "Word .docx (beta), Markdown, HTML, CSV tables, PowerPoint .pptx (image slides)"],
                ["Markdown", "PDF (styled headings, lists, code, rules), HTML"],
                ["Text", "PDF (Helvetica)"],
                ["HTML", "PDF (tags stripped, lists preserved)"],
                ["CSV / TSV", "PDF (monospace columns)"],
              ].map(([from, to]) => (
                <div key={from} className="contents">
                  <dt className="whitespace-nowrap font-mono text-[11px] text-mint">{from}</dt>
                  <dd className="leading-snug text-paper-dim">{to}</dd>
                </div>
              ))}
            </dl>
          </section>
        </aside>
      </div>
    </ToolFrame>
  );
}
