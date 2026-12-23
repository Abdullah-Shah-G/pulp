import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Combine,
  Download,
  FileText,
  LoaderCircle,
  Trash2,
  X,
} from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadBlob, downloadBytes, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { mergePdfs } from "../../lib/pdfOps";
import { loadPdfDocument, PDF_MIME, pdfErrorMessage } from "../../lib/pdf";
import { createSampleCoverPdf, createSamplePdf } from "../../lib/samplePdf";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("merge-pdf")!;
const MAX_FILES = 40;

interface MergeItem {
  id: string;
  name: string;
  size: number;
  pageCount: number;
  bytes: Uint8Array;
}

interface MergeResult {
  url: string;
  blob: Blob;
  name: string;
  pageCount: number;
}

function makeId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `pdf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function MergePdfTool() {
  const [items, setItems] = useState<MergeItem[]>([]);
  const [rejected, setRejected] = useState<string[]>([]);
  const [outputName, setOutputName] = useState("merged.pdf");
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MergeResult | null>(null);
  const itemsRef = useRef<MergeItem[]>([]);
  const resultRef = useRef<MergeResult | null>(null);

  const replaceItems = useCallback((next: MergeItem[]) => {
    itemsRef.current = next;
    setItems(next);
  }, []);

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

  const addFiles = useCallback(
    async (files: File[]) => {
      setError(null);
      clearResult();
      const failures: string[] = [];
      const accepted: MergeItem[] = [];
      const room = MAX_FILES - itemsRef.current.length;
      if (room <= 0) {
        setRejected([`You already have ${MAX_FILES} PDFs in the list — merge those first.`]);
        return;
      }
      const run = startToolRun(meta.slug, "reading PDFs");
      try {
        for (const file of files.slice(0, room)) {
          if (run.cancelled) return;
          if (file.size > 150 * 1024 * 1024) {
            failures.push(`${file.name}: larger than 150 MB`);
            continue;
          }
          try {
            const bytes = await readBytes(file);
            run.guard();
            const doc = await loadPdfDocument(bytes);
            run.guard();
            accepted.push({ id: makeId(), name: file.name, size: file.size, pageCount: doc.getPageCount(), bytes });
          } catch (caught) {
            if (isRunCancelled(caught) || run.cancelled) return;
            failures.push(`${file.name}: ${pdfErrorMessage(caught)}`);
          }
        }
        if (files.length > room) failures.push(`${files.length - room} more file(s) skipped — the list holds ${MAX_FILES}.`);
        if (accepted.length > 0) replaceItems([...itemsRef.current, ...accepted]);
        setRejected(failures);
      } finally {
        run.finish();
      }
    },
    [clearResult, replaceItems],
  );

  const loadSample = async () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "preparing sample PDFs");
    setSampleBusy(true);
    try {
      const [cover, report] = await Promise.all([createSampleCoverPdf(), createSamplePdf()]);
      run.guard();
      await addFiles([cover, report]);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(pdfErrorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= itemsRef.current.length) return;
    const next = [...itemsRef.current];
    [next[index], next[target]] = [next[target]!, next[index]!];
    replaceItems(next);
    clearResult();
  };

  const remove = (id: string) => {
    replaceItems(itemsRef.current.filter((item) => item.id !== id));
    clearResult();
  };

  const clearAll = () => {
    replaceItems([]);
    setRejected([]);
    setError(null);
    clearResult();
  };

  const merge = async () => {
    const list = itemsRef.current;
    if (list.length < 2 || busy) return;
    const run = startToolRun(meta.slug, "merging PDFs");
    setBusy(true);
    setError(null);
    try {
      const outcome = await mergePdfs(list.map((item) => item.bytes));
      run.guard();
      const blob = new Blob([new Uint8Array(outcome.bytes)], { type: PDF_MIME });
      const name = `${safeStem(outputName, "merged")}.pdf`;
      clearResult();
      const next: MergeResult = { url: URL.createObjectURL(blob), blob, name, pageCount: outcome.pageCount };
      resultRef.current = next;
      setResult(next);
      downloadBytes(outcome.bytes, name, PDF_MIME);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(pdfErrorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  const totalPages = items.reduce((sum, item) => sum + item.pageCount, 0);
  const totalBytes = items.reduce((sum, item) => sum + item.size, 0);

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(300px,0.85fr)]">
        <div className="flex flex-col gap-4">
          <ToolDrop
            accept="application/pdf,.pdf"
            multiple
            onFiles={(files) => void addFiles(files)}
            title={items.length > 0 ? "Add more PDFs" : "Drop PDFs to merge"}
            hint=".pdf · two or more files · up to 150 MB each"
            icon={<Combine size={18} strokeWidth={2.2} aria-hidden="true" />}
            compact={items.length > 0}
            onSample={() => void loadSample()}
            sampleLabel="Try it with two sample PDFs"
            sampleBusy={sampleBusy}
          />

          {rejected.length > 0 && (
            <Notice tone="warn">
              <p className="font-medium">Skipped {rejected.length} {rejected.length === 1 ? "file" : "files"}</p>
              <ul className="mt-1 space-y-0.5 text-paper-dim">
                {rejected.map((line, index) => (
                  <li key={index} className="break-all text-[12.5px]">
                    {line}
                  </li>
                ))}
              </ul>
            </Notice>
          )}

          {items.length > 0 && (
            <section className="panel" aria-label="PDFs to merge">
              <div className="flex items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
                <p className="field-label">
                  Order · {items.length} {items.length === 1 ? "file" : "files"}
                </p>
                <button type="button" className="btn btn-ghost px-2.5 py-1.5" onClick={clearAll} disabled={busy}>
                  <Trash2 size={13} aria-hidden="true" />
                  Clear
                </button>
              </div>
              <ol className="divide-y divide-rule-soft">
                {items.map((item, index) => (
                  <li key={item.id} className="flex items-center gap-3 px-4 py-2.5" data-merge-item={index}>
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink font-mono text-[11px] text-flame">
                      {index + 1}
                    </span>
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[3px] border border-rule bg-[#050807] text-paper-dim">
                      <FileText size={15} aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] text-paper" title={item.name}>
                        {item.name}
                      </p>
                      <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                        {item.pageCount} {item.pageCount === 1 ? "page" : "pages"} · {formatBytes(item.size)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        className="rounded-[2px] p-1.5 text-mute transition hover:text-paper disabled:opacity-30"
                        onClick={() => move(index, -1)}
                        disabled={index === 0 || busy}
                        aria-label={`Move ${item.name} up`}
                        title="Move up"
                      >
                        <ArrowUp size={14} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="rounded-[2px] p-1.5 text-mute transition hover:text-paper disabled:opacity-30"
                        onClick={() => move(index, 1)}
                        disabled={index === items.length - 1 || busy}
                        aria-label={`Move ${item.name} down`}
                        title="Move down"
                      >
                        <ArrowDown size={14} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="rounded-[2px] p-1.5 text-mute transition hover:text-flame disabled:opacity-30"
                        onClick={() => remove(item.id)}
                        disabled={busy}
                        aria-label={`Remove ${item.name}`}
                        title="Remove"
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {error && <Notice tone="error">{error}</Notice>}

          {result && (
            <Notice tone="success">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-medium">
                    Merged into <span className="font-mono text-[12.5px]">{result.name}</span>
                  </p>
                  <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                    {result.pageCount} pages · {formatBytes(result.blob.size)} · downloaded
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
            </Notice>
          )}
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5">
            <p className="field-label">Summary</p>
            <dl className="mt-3 grid grid-cols-3 gap-2">
              {[
                ["Files", String(items.length)],
                ["Pages", String(totalPages)],
                ["Size", formatBytes(totalBytes)],
              ].map(([label, value]) => (
                <div key={label} className="rounded-[3px] border border-rule-soft bg-ink px-3 py-2.5">
                  <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-mute">{label}</dt>
                  <dd className="mt-1 font-display text-[22px] font-bold leading-none tracking-[-0.03em] text-paper">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>

            <label htmlFor="merge-output-name" className="field-label mt-5 block">
              Output file name
            </label>
            <input
              id="merge-output-name"
              type="text"
              value={outputName}
              onChange={(event) => setOutputName(event.target.value)}
              className="input-dark mt-2"
              spellCheck={false}
            />

            <button
              type="button"
              className="btn btn-primary mt-5 w-full"
              onClick={() => void merge()}
              disabled={items.length < 2 || busy}
            >
              {busy ? (
                <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <Combine size={16} strokeWidth={2.3} aria-hidden="true" />
              )}
              {busy
                ? "Merging…"
                : items.length < 2
                  ? items.length === 0
                    ? "Add at least two PDFs"
                    : "Add one more PDF"
                  : `Merge ${items.length} PDFs into one`}
            </button>
            <p className="hint mt-2 text-center">
              Pages stay exactly as they are — text, links and rotation are kept.
            </p>
          </section>

          <Notice tone="info">
            Use the arrows to set the order. Everything happens in this tab: the PDFs are read from disk, joined in
            memory and saved straight back to your downloads.
          </Notice>
        </aside>
      </div>
    </ToolFrame>
  );
}
