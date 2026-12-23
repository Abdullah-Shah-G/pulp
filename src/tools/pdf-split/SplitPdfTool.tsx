import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, FileArchive, FileText, LoaderCircle, Scissors, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadBlob, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { extractPages, splitPdf } from "../../lib/pdfOps";
import { loadPdfDocument, PDF_MIME, pdfErrorMessage } from "../../lib/pdf";
import { formatPageList, parseRangeList, splitRangeGroups } from "../../lib/ranges";
import { createSamplePdf } from "../../lib/samplePdf";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { buildZip } from "../../lib/zip";
import { getTool } from "../registry";

const meta = getTool("split-pdf")!;
const MAX_BYTES = 150 * 1024 * 1024;

type Mode = "extract" | "each" | "every" | "ranges";

const MODES: Array<{ id: Mode; label: string; blurb: string }> = [
  { id: "extract", label: "Extract pages", blurb: "Pick pages and get one PDF" },
  { id: "each", label: "One PDF per page", blurb: "Every page becomes its own file" },
  { id: "every", label: "Every N pages", blurb: "Chop into equal chunks" },
  { id: "ranges", label: "One PDF per line", blurb: "Each line is its own PDF" },
];

interface PdfSource {
  name: string;
  size: number;
  bytes: Uint8Array;
  pageCount: number;
}

interface OutputPart {
  name: string;
  detail: string;
  blob: Blob;
  pageCount: number;
}

interface ZipResult {
  url: string;
  blob: Blob;
  name: string;
  parts: OutputPart[];
  single: boolean;
}

function pad(value: number, length: number): string {
  return String(value).padStart(length, "0");
}

function chunk(list: number[], size: number): number[][] {
  const groups: number[][] = [];
  for (let index = 0; index < list.length; index += size) groups.push(list.slice(index, index + size));
  return groups;
}

export default function SplitPdfTool() {
  const [source, setSource] = useState<PdfSource | null>(null);
  const [mode, setMode] = useState<Mode>("extract");
  const [ranges, setRanges] = useState("1-3");
  const [everyN, setEveryN] = useState("2");
  const [groupSpec, setGroupSpec] = useState("");
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ZipResult | null>(null);
  const resultRef = useRef<ZipResult | null>(null);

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
        setLoadError("That PDF is larger than 150 MB. Split it with another tool first, then try again.");
        return;
      }
      const run = startToolRun(meta.slug, "reading a PDF");
      try {
        const bytes = await readBytes(file);
        run.guard();
        const doc = await loadPdfDocument(bytes);
        run.guard();
        const pageCount = doc.getPageCount();
        setSource({ name: file.name, size: file.size, bytes, pageCount });
        setRanges(pageCount > 3 ? "1-3" : `1-${pageCount}`);
        setGroupSpec(
          pageCount >= 4
            ? `1-${Math.ceil(pageCount / 2)}\n${Math.ceil(pageCount / 2) + 1}-${pageCount}`
            : `1\n${pageCount > 1 ? `2-${pageCount}` : "1"}`.trim(),
        );
        setEveryN(String(Math.min(2, pageCount)));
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

  // Work out what the current inputs would produce, before any PDF work starts.
  const plan = useMemo((): { groups?: number[][]; error?: string; summary?: string } => {
    if (!source) return {};
    try {
      if (mode === "extract") {
        const pages = parseRangeList(ranges, source.pageCount);
        return {
          groups: [pages],
          summary: `${pages.length} ${pages.length === 1 ? "page" : "pages"} → one PDF (${formatPageList(pages)})`,
        };
      }
      if (mode === "each") {
        const groups = Array.from({ length: source.pageCount }, (_, index) => [index + 1]);
        return { groups, summary: `${source.pageCount} separate PDFs, one per page` };
      }
      if (mode === "every") {
        const size = Number(everyN);
        if (!Number.isInteger(size) || size < 1 || size > 500) {
          return { error: "Enter a whole number of pages between 1 and 500." };
        }
        const groups = chunk(
          Array.from({ length: source.pageCount }, (_, index) => index + 1),
          size,
        );
        return {
          groups,
          summary: `${groups.length} ${groups.length === 1 ? "PDF" : "PDFs"} of up to ${size} ${size === 1 ? "page" : "pages"} each`,
        };
      }
      const specs = splitRangeGroups(groupSpec);
      if (specs.length === 0) return { error: "Add at least one range — one per line, for example 1-3." };
      const groups = specs.map((line) => parseRangeList(line, source.pageCount));
      return {
        groups,
        summary: `${groups.length} PDFs: ${groups.map((group) => formatPageList(group)).join(" · ")}`,
      };
    } catch (caught) {
      return { error: caught instanceof Error ? caught.message : "Those page ranges don't make sense." };
    }
  }, [source, mode, ranges, everyN, groupSpec]);

  const run = async () => {
    if (!source || !plan.groups || plan.error || busy) return;
    const job = startToolRun(meta.slug, "splitting the PDF");
    setBusy(true);
    setError(null);
    try {
      const stem = safeStem(source.name, "document");
      const groups = plan.groups;
      const parts: OutputPart[] = [];
      const inputs: Array<{ name: string; blob: Blob }> = [];

      if (mode === "extract") {
        const pages = groups[0]!;
        const bytes = await extractPages(source.bytes, pages);
        job.guard();
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        parts.push({
          name: `${stem}-extract.pdf`,
          detail: `Pages ${formatPageList(pages)}`,
          blob: new Blob([copy], { type: PDF_MIME }),
          pageCount: pages.length,
        });
      } else {
        const outputs = await splitPdf(source.bytes, groups);
        job.guard();
        outputs.forEach((bytes, index) => {
          const copy = new Uint8Array(bytes.byteLength);
          copy.set(bytes);
          const pages = groups[index]!;
          let name: string;
          if (mode === "each") name = `${stem}-page-${pad(pages[0]!, 2)}.pdf`;
          else if (mode === "every") name = `${stem}-${pad(pages[0]!, 2)}-${pad(pages[pages.length - 1]!, 2)}.pdf`;
          else name = `${stem}-part-${pad(index + 1, 2)}.pdf`;
          const part: OutputPart = {
            name,
            detail:
              pages.length === 1 ? `Page ${pages[0]}` : `Pages ${formatPageList(pages)} · ${pages.length} pages`,
            blob: new Blob([copy], { type: PDF_MIME }),
            pageCount: pages.length,
          };
          parts.push(part);
          inputs.push({ name, blob: part.blob });
        });
      }

      if (parts.length === 1) {
        const only = parts[0]!;
        clearResult();
        const next: ZipResult = {
          url: URL.createObjectURL(only.blob),
          blob: only.blob,
          name: only.name,
          parts,
          single: true,
        };
        resultRef.current = next;
        setResult(next);
        downloadBlob(only.blob, only.name);
      } else {
        const zip = await buildZip(inputs);
        job.guard();
        const name = `${stem}-${mode === "each" ? "pages" : mode === "every" ? `every-${everyN}-pages` : "parts"}.zip`;
        clearResult();
        const next: ZipResult = { url: URL.createObjectURL(zip), blob: zip, name, parts, single: false };
        resultRef.current = next;
        setResult(next);
        downloadBlob(zip, name);
      }
    } catch (caught) {
      if (isRunCancelled(caught) || job.cancelled) return;
      setError(pdfErrorMessage(caught));
    } finally {
      job.finish();
      if (!job.cancelled) setBusy(false);
    }
  };

  const reset = () => {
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
            title="Drop a PDF to split"
            hint=".pdf · up to 150 MB"
            icon={<Scissors size={18} strokeWidth={2.2} aria-hidden="true" />}
            onSample={() => void loadSample()}
            sampleLabel="Try it with a 4-page sample PDF"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            Extract a page range, split every page, chop every N pages or turn each line into its own PDF.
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

  const outputCount = plan.groups?.length ?? 0;

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(300px,0.85fr)]">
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
            <button type="button" className="btn btn-ghost px-2.5 py-1.5" onClick={reset} title="Choose a different PDF">
              <X size={14} aria-hidden="true" />
              Change PDF
            </button>
          </section>

          <section className="panel p-4 sm:p-5">
            <p className="field-label">How do you want to split it?</p>
            <div className="mt-2.5 grid gap-2 sm:grid-cols-2" role="group" aria-label="Split mode">
              {MODES.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className="rounded-[4px] border border-rule bg-ink px-3.5 py-3 text-left transition hover:border-paper"
                  style={
                    mode === entry.id
                      ? { borderColor: "var(--color-flame)", background: "color-mix(in srgb, var(--color-flame) 9%, var(--color-ink))" }
                      : undefined
                  }
                  aria-pressed={mode === entry.id}
                  onClick={() => {
                    setMode(entry.id);
                    setError(null);
                    clearResult();
                  }}
                >
                  <span className="block text-[13.5px] font-semibold text-paper">{entry.label}</span>
                  <span className="mt-0.5 block text-[12px] text-mute">{entry.blurb}</span>
                </button>
              ))}
            </div>

            {mode === "extract" && (
              <div className="mt-5">
                <label htmlFor="split-ranges" className="field-label block">
                  Pages to keep
                </label>
                <input
                  id="split-ranges"
                  type="text"
                  value={ranges}
                  onChange={(event) => setRanges(event.target.value)}
                  className="input-dark mt-2 font-mono"
                  placeholder="1-3, 5, 8-"
                  spellCheck={false}
                />
                <p className="hint">
                  Commas between pages and ranges. Use <code>even</code>, <code>odd</code>, <code>last</code> or{" "}
                  <code>all</code> too. Order is kept, so <code>3, 1</code> puts page 3 first.
                </p>
              </div>
            )}

            {mode === "every" && (
              <div className="mt-5">
                <label htmlFor="split-every" className="field-label block">
                  Pages per PDF
                </label>
                <input
                  id="split-every"
                  type="number"
                  min={1}
                  max={500}
                  step={1}
                  value={everyN}
                  onChange={(event) => setEveryN(event.target.value)}
                  className="input-dark mt-2 w-32 font-mono tabular-nums"
                />
                <p className="hint">The last PDF may be shorter when the total isn&apos;t divisible by this number.</p>
              </div>
            )}

            {mode === "ranges" && (
              <div className="mt-5">
                <label htmlFor="split-groups" className="field-label block">
                  One range per line
                </label>
                <textarea
                  id="split-groups"
                  value={groupSpec}
                  onChange={(event) => setGroupSpec(event.target.value)}
                  className="textarea-dark mt-2 min-h-[7.5rem]"
                  placeholder={"1-3\n4-6\n7-"}
                  spellCheck={false}
                />
                <p className="hint">Each line becomes its own PDF, in the order written.</p>
              </div>
            )}
          </section>

          {error && <Notice tone="error">{error}</Notice>}
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5">
            <p className="field-label">Output</p>
            {plan.error ? (
              <Notice tone="warn" className="mt-3">
                {plan.error}
              </Notice>
            ) : (
              <p className="mt-2 text-[14px] leading-relaxed text-paper-dim">{plan.summary}</p>
            )}

            <button
              type="button"
              className="btn btn-primary mt-5 w-full"
              onClick={() => void run()}
              disabled={!plan.groups || Boolean(plan.error) || busy}
            >
              {busy ? (
                <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
              ) : outputCount > 1 ? (
                <FileArchive size={16} strokeWidth={2.2} aria-hidden="true" />
              ) : (
                <Scissors size={16} strokeWidth={2.2} aria-hidden="true" />
              )}
              {busy
                ? "Splitting…"
                : outputCount > 1
                  ? `Split & save ${outputCount} PDFs (.zip)`
                  : "Extract & save PDF"}
            </button>
            <p className="hint mt-2 text-center">Output is saved to your downloads — nothing is uploaded.</p>
          </section>

          {result && (
            <section className="panel overflow-hidden" aria-label="Split results">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
                <div className="min-w-0">
                  <p className="field-label">{result.single ? "PDF ready" : "ZIP ready"}</p>
                  <p className="mt-1 truncate font-mono text-[11.5px] text-paper-dim" title={result.name}>
                    {result.name} · {formatBytes(result.blob.size)}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary px-3 py-2 text-[12.5px]"
                  onClick={() => downloadBlob(result.blob, result.name)}
                >
                  <Download size={14} aria-hidden="true" />
                  Save again
                </button>
              </div>
              <ul className="max-h-[22rem] divide-y divide-rule-soft overflow-y-auto">
                {result.parts.map((part, index) => (
                  <li key={part.name} className="flex items-center gap-3 px-4 py-2.5">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink font-mono text-[10.5px] text-flame">
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] text-paper" title={part.name}>
                        {part.name}
                      </p>
                      <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                        {part.detail} · {formatBytes(part.blob.size)}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary px-2.5 py-1.5 text-[12px]"
                      onClick={() => downloadBlob(part.blob, part.name)}
                      aria-label={`Save ${part.name}`}
                    >
                      <Download size={13} aria-hidden="true" />
                      Save
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </ToolFrame>
  );
}
