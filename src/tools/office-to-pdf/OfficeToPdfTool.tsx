import { useCallback, useEffect, useRef, useState } from "react";
import { BookOpen, Download, FileOutput, FileText, LoaderCircle, Presentation, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadBlob, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { detectOfficeKind, officeToPdf, type OfficeToPdfOutcome } from "../../lib/officeToPdf";
import { pdfErrorMessage } from "../../lib/pdf";
import { createSampleEpub, createSampleOdp, createSamplePptx } from "../../lib/sampleOffice";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("office-to-pdf")!;
const MAX_BYTES = 120 * 1024 * 1024;

type SourceKind = "pptx" | "odp" | "epub";

const KIND_LABEL: Record<SourceKind, string> = { pptx: "PowerPoint (.pptx)", odp: "OpenDocument presentation (.odp)", epub: "EPUB book" };

interface Source {
  name: string;
  kind: SourceKind;
  size: number;
  bytes: Uint8Array;
}

interface Result {
  name: string;
  blob: Blob;
  url: string;
  outcome: OfficeToPdfOutcome;
}

/** Read a file (validating the extension and cap) and detect its office kind. */
function classifyFile(file: File): SourceKind | null {
  const kind = detectOfficeKind(file.name);
  return kind === "pptx" || kind === "odp" || kind === "epub" ? kind : null;
}

export default function OfficeToPdfTool() {
  const [source, setSource] = useState<Source | null>(null);
  const [fontSize, setFontSize] = useState<number>(11);
  const [pageSize, setPageSize] = useState<"a4" | "letter">("a4");
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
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
    async (name: string, bytes: Uint8Array, kind: SourceKind, size: number) => {
      clearResult();
      setLoadError(null);
      setSource({ name, kind, size, bytes });
      setFontSize(kind === "epub" ? 11 : 12);
    },
    [clearResult],
  );

  const loadFile = useCallback(
    async (file: File) => {
      setLoadError(null);
      if (file.size > MAX_BYTES) {
        setLoadError("That file is larger than 120 MB. Try a smaller document first.");
        return;
      }
      const kind = classifyFile(file);
      if (!kind) {
        setLoadError("That isn't a .pptx, .odp or .epub file. Choose a PowerPoint presentation, an OpenDocument presentation or an EPUB book.");
        return;
      }
      const run = startToolRun(meta.slug, "reading the document");
      try {
        const bytes = await readBytes(file);
        run.guard();
        run.finish();
        await loadBytes(file.name, bytes, kind, file.size);
      } catch (caught) {
        if (isRunCancelled(caught) || run.cancelled) return;
        setLoadError(caught instanceof Error ? caught.message : "Couldn't read that file.");
        run.finish();
      }
    },
    [loadBytes],
  );

  const loadSample = async (kind: SourceKind) => {
    if (sampleBusy || busy) return;
    const run = startToolRun(meta.slug, "preparing a sample document");
    setSampleBusy(true);
    setLoadError(null);
    try {
      const file = kind === "pptx" ? createSamplePptx() : kind === "odp" ? createSampleOdp() : createSampleEpub();
      run.guard();
      const bytes = await readBytes(file);
      run.guard();
      run.finish();
      await loadBytes(file.name, bytes, kind, file.size);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setLoadError(caught instanceof Error ? caught.message : "Couldn't prepare the sample document.");
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  const resetSource = () => {
    clearResult();
    setSource(null);
    setLoadError(null);
  };

  const convert = async () => {
    if (!source || busy) return;
    const run = startToolRun(meta.slug, "converting the document to PDF");
    setBusy(true);
    setError(null);
    setNotice(null);
    setProgress("Unpacking the document…");
    clearResult();
    try {
      await new Promise((resolve) => setTimeout(resolve, 0));
      run.guard();
      const declared = detectOfficeKind(source.name);
      if (declared !== "auto" && declared !== source.kind) {
        throw new Error(`The file name says ${KIND_LABEL[declared]} but the file was loaded as ${KIND_LABEL[source.kind]}. Start again with the right file.`);
      }
      setProgress(source.kind === "epub" ? "Reading chapters and laying out the PDF…" : "Reading slides and laying out the PDF…");
      await new Promise((resolve) => setTimeout(resolve, 0));
      run.guard();
      const { pdf, outcome } = await officeToPdf(source.bytes, source.kind, { fontSize, pageSize });
      run.guard();
      const copy = new Uint8Array(pdf.byteLength);
      copy.set(pdf);
      const blob = new Blob([copy], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      resultUrlRef.current = url;
      const name = `${safeStem(source.name, "document")}.pdf`;
      setResult({ name, blob, url, outcome });
      if (outcome.dropped.length > 0) {
        setNotice(
          `Removed ${outcome.dropped.length} character${outcome.dropped.length === 1 ? "" : "s"} the standard PDF font can't draw: ${outcome.dropped.slice(0, 12)}${outcome.dropped.length > 12 ? "…" : ""}`,
        );
      }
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

  const headerIcon =
    source?.kind === "epub" ? <BookOpen size={16} aria-hidden="true" /> : source?.kind === "odp" ? <Presentation size={16} aria-hidden="true" /> : <FileOutput size={16} aria-hidden="true" />;

  const detail = (outcome: OfficeToPdfOutcome, kind: SourceKind): string => {
    const unit = kind === "epub" ? "chapter" : "slide";
    const count = outcome.slides;
    return `${outcome.pages} PDF page${outcome.pages === 1 ? "" : "s"} · ${count} ${unit}${count === 1 ? "" : "s"} · ${outcome.characters.toLocaleString("en-GB")} characters of text${outcome.approximate ? " · approximate geometry" : ""}`;
  };

  if (!source) {
    return (
      <ToolFrame meta={meta}>
        <div className="mx-auto flex max-w-3xl flex-col gap-4">
          <ToolDrop
            accept=".pptx,.odp,.epub,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.oasis.opendocument.presentation,application/epub+zip"
            onFiles={(files) => {
              const file = files[0];
              if (file) void loadFile(file);
            }}
            title="Drop a PowerPoint, OpenDocument presentation or EPUB file"
            hint="PPTX / ODP → one PDF page per slide · EPUB → one PDF section per chapter · text-only rebuild, up to 120 MB (expands to at most 200 MB / 4,096 files) · stays on this device"
            icon={busy || sampleBusy ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <FileOutput size={18} aria-hidden="true" />}
            disabled={busy || sampleBusy}
            onSample={() => void loadSample("pptx")}
            sampleLabel="Try it with a 3-slide sample PPTX"
            sampleBusy={sampleBusy}
          />
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className="btn btn-ghost px-3 py-2 text-[12.5px]" onClick={() => void loadSample("odp")} disabled={busy || sampleBusy} data-testid="office-sample-odp">
              <FileOutput size={14} aria-hidden="true" /> or try a 2-slide sample ODP
            </button>
            <button type="button" className="btn btn-ghost px-3 py-2 text-[12.5px]" onClick={() => void loadSample("epub")} disabled={busy || sampleBusy} data-testid="office-sample-epub">
              <BookOpen size={14} aria-hidden="true" /> or a 2-chapter sample EPUB
            </button>
          </div>
          {loadError && (
            <Notice tone="error">
              <span data-testid="office-load-error">{loadError}</span>
            </Notice>
          )}
          <Notice tone="info">
            <p className="font-medium">What this tool does — and doesn&apos;t — recreate</p>
            <p className="mt-1 text-paper-dim">
              <strong className="font-semibold text-paper">PowerPoint (.pptx)</strong> and{" "}
              <strong className="font-semibold text-paper">OpenDocument Presentation (.odp)</strong> are ZIP archives of XML. This tool reads the text on every slide in shape
              order — the title becomes a heading, bullet paragraphs follow, and PowerPoint speaker notes are listed under <em>Notes</em> — then lays each slide out as a
              section of a PDF with the built-in Helvetica/Courier fonts. <strong className="font-semibold text-paper">EPUB</strong> books are read in spine order: each
              chapter becomes a heading with its paragraphs and bullet lists. Nothing is uploaded; the sample files are generated in this tab.
            </p>
          </Notice>
          <Notice tone="warn">
            <p className="font-medium">Honest limits</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
              <li>
                <strong className="font-semibold text-paper">Beta: this rebuilds the text, not the visual design.</strong> Slide geometry (positions, themes, colours, images,
                charts, tables, animations, transitions) and EPUB CSS styling are not recreated; only the text order is kept. Slides or chapters that contain only images
                produce little or no text.
              </li>
              <li>Characters outside the standard PDF fonts (CJK, emoji, many symbols) are removed, and the count is reported after conversion.</li>
              <li>PDF is written with embedded standard fonts (Helvetica, Helvetica-Bold, Courier) — the PDF itself works anywhere; only the removed characters are missing.</li>
              <li>DRM-protected EPUBs and password-protected PPTX/ODP files can&apos;t be opened or decrypted here. Legacy binary formats (.ppt, .odp older than 1.2) aren&apos;t supported.</li>
              <li>Caps: 120 MB per file, and the unpacked document must stay under 200 MB and 4,096 files; the output is capped by the text-PDF path at a few hundred pages in practice. Very large decks take a few seconds.</li>
            </ul>
          </Notice>
        </div>
      </ToolFrame>
    );
  }

  const kind = source.kind;

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.08fr)_minmax(310px,0.92fr)]">
        <div className="flex flex-col gap-4">
          <section className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[3px] border border-rule bg-[#050807] text-paper-dim">{headerIcon}</span>
              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-semibold text-paper" title={source.name}>
                  {source.name}
                </p>
                <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {KIND_LABEL[kind]} · {formatBytes(source.size)}
                </p>
              </div>
            </div>
            <button type="button" className="btn btn-ghost shrink-0 px-2.5 py-1.5 text-[12px]" onClick={resetSource} disabled={busy} data-testid="office-reset">
              <X size={13} aria-hidden="true" /> Different file
            </button>
          </section>

          <section className="panel p-4 sm:p-5" aria-label="Conversion options">
            <div className="flex items-center gap-2">
              <FileOutput size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Output PDF</p>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="office-fontsize" className="field-label block">
                  Body font size
                </label>
                <select
                  id="office-fontsize"
                  value={fontSize}
                  onChange={(event) => {
                    setFontSize(Number(event.target.value));
                    clearResult();
                  }}
                  className="input-dark mt-1.5 w-full text-[12.5px]"
                  data-testid="office-fontsize"
                >
                  <option value={9}>9 pt</option>
                  <option value={10}>10 pt</option>
                  <option value={11}>11 pt</option>
                  <option value={12}>12 pt (recommended for slides)</option>
                  <option value={14}>14 pt</option>
                </select>
              </div>
              <div>
                <label htmlFor="office-pagesize" className="field-label block">
                  Page size
                </label>
                <select
                  id="office-pagesize"
                  value={pageSize}
                  onChange={(event) => {
                    setPageSize(event.target.value as "a4" | "letter");
                    clearResult();
                  }}
                  className="input-dark mt-1.5 w-full text-[12.5px]"
                  data-testid="office-pagesize"
                >
                  <option value="a4">A4 (210 × 297 mm)</option>
                  <option value="letter">US Letter (8.5 × 11 in)</option>
                </select>
              </div>
            </div>
            <p className="hint mt-2">
              {kind === "epub"
                ? "Chapters are laid out in spine order with heading, paragraph and bullet styling; CSS, images and cover art are not included."
                : "Each slide becomes a heading (its title) plus its text paragraphs; PowerPoint speaker notes are included under a Notes line. Slide shapes are not positioned."}
            </p>

            <button
              type="button"
              className="btn btn-primary mt-4 w-full justify-center px-3 py-2.5 text-[13px]"
              onClick={() => void convert()}
              disabled={busy}
              data-testid="office-run"
            >
              {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
              Convert to PDF
            </button>
            {progress && (
              <p className="mt-2 text-center font-mono text-[10.5px] uppercase tracking-[0.1em] text-amber" data-testid="office-progress">
                {progress}
              </p>
            )}
            {error && (
              <Notice tone="error" className="mt-3">
                <span data-testid="office-error">{error}</span>
              </Notice>
            )}
            {notice && (
              <Notice tone="warn" className="mt-3">
                <span data-testid="office-notice">{notice}</span>
              </Notice>
            )}
            {result && (
              <div className="mt-4 rounded-[3px] border border-mint/35 bg-mint/5 px-3 py-2.5" data-testid="office-saved">
                <p className="flex items-center gap-2 text-[12.5px] font-semibold text-mint">
                  <Download size={14} aria-hidden="true" /> Saved {result.name} · {formatBytes(result.blob.size)}
                </p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-paper-dim" data-testid="office-detail">
                  {detail(result.outcome, kind)}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button type="button" className="btn btn-secondary px-2.5 py-1.5 text-[12px]" onClick={() => downloadBlob(result.blob, result.name)}>
                    <Download size={13} aria-hidden="true" /> Download again
                  </button>
                  <a className="btn btn-ghost px-2.5 py-1.5 text-[12px]" href={result.url} target="_blank" rel="noreferrer" data-testid="office-open">
                    Open in a new tab
                  </a>
                </div>
              </div>
            )}
          </section>

          <Notice tone="info">
            <p className="font-medium">What ends up in the PDF</p>
            <p className="mt-1 text-paper-dim">
              The document is unzipped in this tab, its XML/XHTML is read without executing anything (scripts and styles in an EPUB are ignored), and the text is laid out
              with the built-in Helvetica and Courier fonts. No remote files, images or scripts are fetched.
            </p>
          </Notice>
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="Supported formats">
            <p className="field-label">Supported inputs</p>
            <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-[11.5px]">
              {[
                ["PPTX", "Slides in numeric order — title heading, body paragraphs, speaker notes"],
                ["ODP", "Slides in document order — title and outline text"],
                ["EPUB", "Chapters in spine order — headings, paragraphs and bullet lists; no DRM"],
              ].map(([from, to]) => (
                <div key={from} className="contents">
                  <dt className="whitespace-nowrap font-mono text-[11px] text-mint">{from}</dt>
                  <dd className="leading-snug text-paper-dim">{to}</dd>
                </div>
              ))}
            </dl>
          </section>

          <Notice tone="warn">
            <p className="font-medium">Honest notes</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
              <li>
                <strong className="font-semibold text-paper">Beta: text-only rebuild.</strong> Layout, design, images, charts and tables are not recreated; slides and chapters
                become headings, paragraphs and bullets in reading order.
              </li>
              <li>Slides with only pictures produce little or no text. Use screenshot/print-to-PDF from the original app if you need the exact visual layout.</li>
              <li>Characters outside the standard PDF fonts are removed and reported after conversion.</li>
              <li>DRM-protected EPUBs can&apos;t be decrypted; password-protected Office files can&apos;t be opened.</li>
              <li>Caps: 120 MB per file. Everything is processed in this tab.</li>
            </ul>
          </Notice>

          <div className="flex items-center justify-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-mute">
            <FileText size={12} aria-hidden="true" /> Text-only rebuild · nothing uploaded
          </div>
        </aside>
      </div>
    </ToolFrame>
  );
}
