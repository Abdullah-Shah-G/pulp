import { useCallback, useEffect, useRef, useState } from "react";
import { Download, FileText, Info, LoaderCircle, Save, Tag, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadBlob, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { loadPdfDocument, pdfErrorMessage, savePdfDocument } from "../../lib/pdf";
import { applyPdfMetadata, extraInfoEntries, readPdfMetadata, type PdfMetadata } from "../../lib/pdfForm";
import { createSamplePdf } from "../../lib/samplePdf";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("pdf-metadata")!;
const MAX_BYTES = 150 * 1024 * 1024;

interface PdfSource {
  name: string;
  size: number;
  bytes: Uint8Array;
  metadata: PdfMetadata;
  extra: string[];
}

interface SavedResult {
  blob: Blob;
  name: string;
  size: number;
  url: string;
}

function friendlyDate(iso: string): string {
  if (!iso) return "Not set";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

interface EditableFields {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
  language: string;
}

function fieldsFrom(metadata: PdfMetadata): EditableFields {
  return {
    title: metadata.title,
    author: metadata.author,
    subject: metadata.subject,
    keywords: metadata.keywords,
    creator: metadata.creator,
    producer: metadata.producer,
    language: metadata.language,
  };
}

const FIELD_DEFS: Array<{ key: keyof EditableFields; label: string; placeholder: string; multiline?: boolean }> = [
  { key: "title", label: "Title", placeholder: "e.g. Quarterly report" },
  { key: "author", label: "Author", placeholder: "e.g. Ada Lovelace" },
  { key: "subject", label: "Subject", placeholder: "What the document is about" },
  { key: "keywords", label: "Keywords", placeholder: "Comma or newline separated" },
  { key: "creator", label: "Creator (application that made it)", placeholder: "e.g. Writer" },
  { key: "producer", label: "Producer (PDF engine)", placeholder: "e.g. pdf-lib" },
  { key: "language", label: "Document language (BCP 47 tag)", placeholder: "e.g. en-GB" },
];

export default function PdfMetadataTool() {
  const [source, setSource] = useState<PdfSource | null>(null);
  const [fields, setFields] = useState<EditableFields>({ title: "", author: "", subject: "", keywords: "", creator: "", producer: "", language: "" });
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedResult | null>(null);
  const savedUrlRef = useRef<string | null>(null);

  const clearSaved = useCallback(() => {
    if (savedUrlRef.current) URL.revokeObjectURL(savedUrlRef.current);
    savedUrlRef.current = null;
    setSaved(null);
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
      setError(null);
      clearSaved();
      if (file.size > MAX_BYTES) {
        setLoadError("That PDF is larger than 150 MB. Try splitting it first.");
        return;
      }
      const run = startToolRun(meta.slug, "reading PDF metadata");
      try {
        const bytes = await readBytes(file);
        run.guard();
        const doc = await loadPdfDocument(bytes);
        run.guard();
        const metadata = readPdfMetadata(doc);
        const extra = extraInfoEntries(doc);
        setSource({ name: file.name, size: file.size, bytes, metadata, extra });
        setFields(fieldsFrom(metadata));
      } catch (caught) {
        if (isRunCancelled(caught) || run.cancelled) return;
        setLoadError(pdfErrorMessage(caught));
      } finally {
        run.finish();
      }
    },
    [clearSaved],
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
    clearSaved();
    setSource(null);
    setError(null);
    setLoadError(null);
  };

  const original = source ? fieldsFrom(source.metadata) : null;
  const changed = original
    ? (Object.keys(fields) as Array<keyof EditableFields>).some((key) => fields[key].trim() !== original[key].trim())
    : false;

  const save = async () => {
    if (!source || busy) return;
    const run = startToolRun(meta.slug, "saving PDF metadata");
    setBusy(true);
    setError(null);
    clearSaved();
    try {
      const doc = await loadPdfDocument(source.bytes);
      run.guard();
      applyPdfMetadata(doc, {
        title: fields.title,
        author: fields.author,
        subject: fields.subject,
        keywords: fields.keywords,
        creator: fields.creator,
        producer: fields.producer,
        language: fields.language,
      });
      run.guard();
      const bytes = await savePdfDocument(doc);
      run.guard();
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy], { type: "application/pdf" });
      const name = `${safeStem(source.name, "document")}-metadata.pdf`;
      const url = URL.createObjectURL(blob);
      savedUrlRef.current = url;
      setSaved({ blob, name, size: blob.size, url });
      downloadBlob(blob, name);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(pdfErrorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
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
            title="Drop a PDF to view or edit its metadata"
            hint=".pdf · up to 150 MB · stays on this device"
            icon={<Tag size={18} strokeWidth={2.2} aria-hidden="true" />}
            onSample={() => void loadSample()}
            sampleLabel="Try it with a 4-page sample PDF"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            See the title, author, subject, keywords, creator, producer, language and dates a PDF carries. Edit any of them and
            save a copy with the rest of the file untouched.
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
                  {source.metadata.pageCount} {source.metadata.pageCount === 1 ? "page" : "pages"} · {formatBytes(source.size)}
                </p>
              </div>
            </div>
            <button type="button" className="btn btn-ghost shrink-0 px-2.5 py-1.5 text-[12px]" onClick={resetSource} disabled={busy}>
              <X size={13} aria-hidden="true" />
              Different PDF
            </button>
          </section>

          <section className="panel p-4 sm:p-5" aria-label="Edit metadata">
            <div className="flex items-center gap-2">
              <Tag size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Document metadata</p>
            </div>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-paper-dim">
              Edit the standard Info dictionary fields. Leave a field blank to clear it. Uncheck nothing — saving rewrites only
              the metadata; page content, bookmarks, forms and attachments are left as they are.
            </p>

            <div className="mt-4 grid gap-3 sm:grid-cols-2" data-testid="metadata-form">
              {FIELD_DEFS.map((field) => (
                <div key={field.key} className={field.key === "title" || field.key === "keywords" ? "sm:col-span-2" : undefined}>
                  <label htmlFor={`pdf-meta-${field.key}`} className="field-label">
                    {field.label}
                  </label>
                  {field.key === "keywords" || field.key === "subject" ? (
                    <textarea
                      id={`pdf-meta-${field.key}`}
                      value={fields[field.key]}
                      onChange={(event) => setFields((current) => ({ ...current, [field.key]: event.target.value }))}
                      placeholder={field.placeholder}
                      rows={field.key === "keywords" ? 2 : 2}
                      className="input-dark mt-1.5 w-full resize-y text-[12.5px]"
                      data-testid={`meta-${field.key}`}
                    />
                  ) : (
                    <input
                      id={`pdf-meta-${field.key}`}
                      type="text"
                      value={fields[field.key]}
                      onChange={(event) => setFields((current) => ({ ...current, [field.key]: event.target.value }))}
                      placeholder={field.placeholder}
                      className="input-dark mt-1.5 w-full text-[12.5px]"
                      data-testid={`meta-${field.key}`}
                    />
                  )}
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn btn-primary px-3 py-2.5 text-[13px]"
                onClick={() => void save()}
                disabled={busy || !changed}
                data-testid="metadata-save"
              >
                {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
                Save metadata PDF
              </button>
              <button
                type="button"
                className="btn btn-ghost px-3 py-2 text-[12.5px]"
                onClick={() => setFields(original ?? fieldsFrom(source.metadata))}
                disabled={busy || !changed}
                data-testid="metadata-reset"
              >
                Reset fields
              </button>
              {!changed && <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-mute">No changes yet</span>}
            </div>

            {saved && (
              <div className="mt-4 rounded-[3px] border border-mint/35 bg-mint/5 px-3 py-2.5" data-testid="metadata-saved">
                <p className="flex items-center gap-2 text-[12.5px] font-semibold text-mint">
                  <Download size={14} aria-hidden="true" /> Saved {saved.name} · {formatBytes(saved.size)}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="btn btn-secondary px-2.5 py-1.5 text-[12px]"
                    onClick={() => downloadBlob(saved.blob, saved.name)}
                  >
                    <Download size={13} aria-hidden="true" /> Download again
                  </button>
                  <a
                    className="btn btn-ghost px-2.5 py-1.5 text-[12px]"
                    href={saved.url}
                    target="_blank"
                    rel="noreferrer"
                    data-testid="metadata-open"
                  >
                    Open in a new tab
                  </a>
                </div>
              </div>
            )}
            {error && (
              <Notice tone="error" className="mt-4">
                {error}
              </Notice>
            )}
          </section>

          <Notice tone="info">
            <p className="font-medium">What gets written</p>
            <p className="mt-1 text-paper-dim">
              Title, author, subject, keywords, creator and producer are saved as UTF-16 text when they contain characters outside
              plain Latin. Keywords are split on commas, semicolons or new lines and duplicates are removed. Language is stored in
              the document catalogue&apos;s <code className="font-mono text-[11.5px] text-paper">/Lang</code> entry. Creation and
              modification dates are preserved unless the PDF had none, in which case pdf-lib writes fresh ones on save.
            </p>
          </Notice>
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="Current metadata">
            <div className="flex items-center gap-2">
              <Info size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Currently in the file</p>
            </div>
            <dl className="mt-3 grid gap-2.5 text-[12.5px]" data-testid="metadata-original">
              {[
                ["Title", source.metadata.title],
                ["Author", source.metadata.author],
                ["Subject", source.metadata.subject],
                ["Keywords", source.metadata.keywords],
                ["Creator", source.metadata.creator],
                ["Producer", source.metadata.producer],
                ["Language", source.metadata.language],
                ["Created", friendlyDate(source.metadata.created)],
                ["Modified", friendlyDate(source.metadata.modified)],
              ].map(([label, value]) => (
                <div key={label} className="flex flex-col gap-0.5 border-b border-rule-soft pb-2 last:border-0 last:pb-0">
                  <dt className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">{label}</dt>
                  <dd className={`break-words leading-snug ${value ? "text-paper" : "text-mute"}`}>{value || "Not set"}</dd>
                </div>
              ))}
            </dl>
            {source.extra.length > 0 && (
              <p className="mt-3 rounded-[3px] border border-rule bg-ink-2/45 px-3 py-2 font-mono text-[10.5px] leading-relaxed text-paper-dim">
                Other Info entries left untouched: {source.extra.join(", ")}
              </p>
            )}
            {!source.metadata.hasInfo && (
              <p className="mt-3 text-[12px] leading-relaxed text-amber">
                This PDF had no Info dictionary at all — it may be a clean PDF 2.0 file. Saving adds one with only the fields you
                fill in.
              </p>
            )}
          </section>

          <Notice tone="warn">
            <p className="font-medium">Honest notes</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
              <li>This edits the document Info dictionary (what most viewers show under Properties). XMP metadata streams, if a PDF carries them, are not rewritten and may still show older values in some tools.</li>
              <li>Digital signatures are not preserved as valid once any byte of the file changes — don&apos;t re-save a signed contract here.</li>
              <li>Password-protected PDFs can&apos;t be opened; remove the password first.</li>
              <li>Everything is read and written on this device. Nothing is uploaded.</li>
            </ul>
          </Notice>
        </aside>
      </div>
    </ToolFrame>
  );
}
