import { useRef, useState } from "react";
import {
  Download,
  FileArchive,
  FolderArchive,
  LoaderCircle,
  PackagePlus,
  Trash2,
  X,
} from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import {
  MAX_ARCHIVE_ENTRIES,
  MAX_ARCHIVE_FILE_BYTES,
  MAX_ARCHIVE_INPUT_BYTES,
  MAX_EXTRACTED_BYTES,
  createArchive,
  extractArchiveEntries,
  listArchive,
  type ArchiveEntryInfo,
  type ArchiveInputFile,
  type ArchiveLevel,
} from "../../lib/archive";
import { downloadBlob, downloadBytes } from "../../lib/files";
import { formatBytes, savingsPercent } from "../../lib/format";
import { createSampleZip, sampleArchiveFiles } from "../../lib/sampleArchive";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { uniqueNames } from "../../lib/zip";
import { getTool } from "../registry";

const meta = getTool("zip-tools")!;
const SAMPLE_ZIP_NAME = "allforone-sample-bundle.zip";

type Mode = "create" | "extract";

interface BundleFile {
  id: number;
  file: File;
  name: string;
  size: number;
}

interface ZipResult {
  blob: Blob;
  name: string;
  count: number;
}

interface LoadedArchive {
  name: string;
  size: number;
  bytes: Uint8Array;
  entries: ArchiveEntryInfo[];
}

const LEVELS: Array<{ id: ArchiveLevel; label: string; hint: string }> = [
  { id: 0, label: "Store", hint: "No compression — instant, best for photos, videos and other already-compressed files." },
  { id: 6, label: "Balanced", hint: "Deflate level 6 — the everyday default for documents and mixed folders." },
  { id: 9, label: "Smallest", hint: "Deflate level 9 — smallest output, noticeably slower on large files." },
];

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong while working with the ZIP.";
}

function toBlob(blobBytes: BlobPart, type: string): Blob {
  return new Blob([blobBytes], { type });
}

function copyBytes(bytes: Uint8Array) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

function zipBlob(bytes: Uint8Array): Blob {
  return toBlob(copyBytes(bytes), "application/zip");
}

export default function ZipTool() {
  const [mode, setMode] = useState<Mode>("create");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);

  // Create mode
  const [files, setFiles] = useState<BundleFile[]>([]);
  const filesRef = useRef<BundleFile[]>([]);
  const nextId = useRef(1);
  const [level, setLevel] = useState<ArchiveLevel>(6);
  const [built, setBuilt] = useState<(ZipResult & { sourceBytes: number }) | null>(null);

  // Extract mode
  const [archive, setArchive] = useState<LoadedArchive | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [extractedResult, setExtractedResult] = useState<ZipResult | null>(null);

  const switchMode = (next: Mode) => {
    if (next === mode) return;
    setMode(next);
    setError(null);
    setStatus(null);
  };

  // --- Create mode ---------------------------------------------------------

  const commitFiles = (next: BundleFile[]) => {
    filesRef.current = next;
    setFiles(next);
    setBuilt(null);
  };

  const addCreateFiles = (incoming: File[]) => {
    if (incoming.length === 0) return;
    const current = filesRef.current;
    if (current.length + incoming.length > MAX_ARCHIVE_ENTRIES) {
      setError(
        `A ZIP built here holds up to ${MAX_ARCHIVE_ENTRIES.toLocaleString("en-GB")} files — you'd have ${
          current.length + incoming.length
        }. Remove some or split the batch.`,
      );
      return;
    }
    for (const file of incoming) {
      if (file.size > MAX_ARCHIVE_FILE_BYTES) {
        setError(`"${file.name}" is ${formatBytes(file.size)} — one file can be at most 100 MB in this tab.`);
        return;
      }
    }
    const currentBytes = current.reduce((sum, entry) => sum + entry.size, 0);
    const incomingBytes = incoming.reduce((sum, file) => sum + file.size, 0);
    if (currentBytes + incomingBytes > MAX_ARCHIVE_INPUT_BYTES) {
      setError(
        `Those files add up to ${formatBytes(currentBytes + incomingBytes)} — keep the total under 200 MB in this tab.`,
      );
      return;
    }
    setError(null);
    commitFiles([
      ...current,
      ...incoming.map((file) => ({ id: nextId.current++, file, name: file.name || "file", size: file.size })),
    ]);
  };

  const removeCreateFile = (id: number) => {
    commitFiles(filesRef.current.filter((entry) => entry.id !== id));
  };

  const handleCreateSample = () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "preparing sample files");
    setSampleBusy(true);
    try {
      const sample = sampleArchiveFiles().map(
        (entry) => new File([copyBytes(entry.bytes)], entry.name, { type: "text/plain", lastModified: Date.now() }),
      );
      run.guard();
      addCreateFiles(sample);
    } catch (caught) {
      if (!isRunCancelled(caught) && !run.cancelled) setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  const buildArchive = async () => {
    const entries = filesRef.current;
    if (busy || entries.length === 0) return;
    const run = startToolRun(meta.slug, "building the ZIP");
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const inputs: ArchiveInputFile[] = [];
      for (const entry of entries) {
        const bytes = new Uint8Array(await entry.file.arrayBuffer());
        run.guard();
        inputs.push({ name: entry.name, bytes });
      }
      const archiveBytes = createArchive(inputs, level);
      run.guard();
      const sourceBytes = inputs.reduce((sum, input) => sum + input.bytes.byteLength, 0);
      const blob = zipBlob(archiveBytes);
      const result: ZipResult & { sourceBytes: number } = {
        blob,
        name: "allforone-bundle.zip",
        count: inputs.length,
        sourceBytes,
      };
      setBuilt(result);
      downloadBlob(blob, result.name);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  // --- Extract mode --------------------------------------------------------

  const loadArchive = async (file: File) => {
    if (!/\.zip$/i.test(file.name) && file.type !== "application/zip" && file.type !== "application/x-zip-compressed") {
      setError("Choose a .zip archive — All For One can't open RAR, 7z or renamed files.");
      return;
    }
    if (file.size > MAX_ARCHIVE_INPUT_BYTES) {
      setError(`That ZIP is ${formatBytes(file.size)} — keep archives under 200 MB in this tab.`);
      return;
    }
    const run = startToolRun(meta.slug, "reading the ZIP listing");
    setBusy(true);
    setError(null);
    setStatus(null);
    setExtractedResult(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      run.guard();
      const entries = listArchive(bytes);
      run.guard();
      setArchive({ name: file.name, size: file.size, bytes, entries });
      setSelected(new Set(entries.map((entry) => entry.name)));
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setArchive(null);
      setSelected(new Set());
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  const handleExtractSample = async () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "preparing a sample ZIP");
    setSampleBusy(true);
    try {
      const sample = createSampleZip();
      run.guard();
      const file = new File([copyBytes(sample)], SAMPLE_ZIP_NAME, {
        type: "application/zip",
        lastModified: Date.now(),
      });
      await loadArchive(file);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  const clearArchive = () => {
    setArchive(null);
    setSelected(new Set());
    setExtractedResult(null);
    setError(null);
    setStatus(null);
  };

  const toggleEntry = (name: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const selectedEntries = archive ? archive.entries.filter((entry) => selected.has(entry.name)) : [];
  const selectedBytes = selectedEntries.reduce((sum, entry) => sum + entry.size, 0);

  const extractToZip = async () => {
    if (!archive || busy || selectedEntries.length === 0) return;
    const run = startToolRun(meta.slug, "extracting selected files");
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const extracted = extractArchiveEntries(archive.bytes, selectedEntries.map((entry) => entry.name));
      run.guard();
      const zipped = createArchive(extracted, 6);
      run.guard();
      const blob = zipBlob(zipped);
      const result: ZipResult = { blob, name: "allforone-selected.zip", count: extracted.length };
      setExtractedResult(result);
      downloadBlob(blob, result.name);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  const extractEachFile = async () => {
    if (!archive || busy || selectedEntries.length === 0) return;
    const run = startToolRun(meta.slug, "extracting selected files");
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const extracted = extractArchiveEntries(archive.bytes, selectedEntries.map((entry) => entry.name));
      run.guard();
      const names = uniqueNames(extracted.map((entry) => entry.name.split("/").pop() || "file"));
      for (const [index, entry] of extracted.entries()) {
        run.guard();
        downloadBytes(entry.bytes, names[index] as string, "application/octet-stream");
      }
      run.guard();
      setStatus(
        `Saved ${extracted.length} ${extracted.length === 1 ? "file" : "files"} from ${archive.name}. Your browser may ask to allow multiple downloads.`,
      );
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  const currentLevel = LEVELS.find((option) => option.id === level) ?? LEVELS[1]!;
  const totalCreateBytes = files.reduce((sum, entry) => sum + entry.size, 0);

  return (
    <ToolFrame meta={meta}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="seg w-full max-w-md grid-cols-2" role="group" aria-label="ZIP mode">
            <button
              type="button"
              className="seg-btn"
              aria-pressed={mode === "create"}
              onClick={() => switchMode("create")}
            >
              <PackagePlus size={14} aria-hidden="true" />
              Create a ZIP
            </button>
            <button
              type="button"
              className="seg-btn"
              aria-pressed={mode === "extract"}
              onClick={() => switchMode("extract")}
            >
              <FolderArchive size={14} aria-hidden="true" />
              List &amp; extract
            </button>
          </div>
          <p className="font-mono text-[10.5px] uppercase tracking-[0.13em] text-mute">
            Up to 200 MB · {MAX_ARCHIVE_ENTRIES.toLocaleString("en-GB")} files · stays in this tab
          </p>
        </div>

        {mode === "create" ? (
          files.length === 0 ? (
            <div className="mx-auto max-w-2xl">
              <ToolDrop
                accept=""
                multiple
                onFiles={addCreateFiles}
                title="Drop files to bundle into a ZIP"
                hint="Any file types · up to 200 MB total · max 100 MB per file"
                onSample={handleCreateSample}
                sampleLabel="Try three sample files"
                sampleBusy={sampleBusy}
              />
              <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
                Choose Store or Deflate, build one archive and download it. Every byte is compressed by your browser
                with fflate — nothing is uploaded.
              </p>
              {error && (
                <Notice tone="error" className="mt-4">
                  {error}
                </Notice>
              )}
            </div>
          ) : (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(300px,0.85fr)]">
              <div className="flex flex-col gap-4">
                <section className="panel overflow-hidden" aria-label="Files to bundle">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <span className="grid h-8 w-8 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                        <FileArchive size={15} aria-hidden="true" />
                      </span>
                      <div>
                        <p className="field-label">Files to bundle</p>
                        <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                          {files.length} {files.length === 1 ? "file" : "files"} · {formatBytes(totalCreateBytes)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost px-2.5 py-1.5 text-[12px]"
                      onClick={() => commitFiles([])}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      Clear all
                    </button>
                  </div>
                  <ul className="max-h-[400px] divide-y divide-rule-soft overflow-y-auto">
                    {files.map((entry, index) => (
                      <li key={entry.id} className="flex items-center gap-3 px-4 py-2.5" data-bundle-file={index}>
                        <span
                          className="w-6 shrink-0 text-right font-mono text-[10px] tabular-nums text-mute"
                          aria-hidden="true"
                        >
                          {index + 1}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[13px] text-paper" title={entry.name}>
                          {entry.name}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] tabular-nums text-mute">
                          {formatBytes(entry.size)}
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost shrink-0 px-2 py-1.5"
                          onClick={() => removeCreateFile(entry.id)}
                          aria-label={`Remove ${entry.name}`}
                          title={`Remove ${entry.name}`}
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>

                <ToolDrop
                  accept=""
                  multiple
                  compact
                  onFiles={addCreateFiles}
                  title="Add more files"
                  hint={`${Math.max(0, MAX_ARCHIVE_ENTRIES - files.length).toLocaleString("en-GB")} more allowed · 200 MB total cap`}
                />

                {built && (
                  <section className="panel overflow-hidden" aria-label="Built ZIP">
                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <p className="field-label">ZIP built</p>
                        <p className="mt-1 break-all font-mono text-[11.5px] text-paper-dim">
                          {built.name} · {built.count} {built.count === 1 ? "file" : "files"} ·{" "}
                          {formatBytes(built.blob.size)}
                          {built.sourceBytes > 0
                            ? ` (${savingsPercent(built.sourceBytes, built.blob.size)}% smaller than ${formatBytes(
                                built.sourceBytes,
                              )})`
                            : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary shrink-0 px-3.5 py-2 text-[13px]"
                        onClick={() => downloadBlob(built.blob, built.name)}
                      >
                        <Download size={14} aria-hidden="true" />
                        Save ZIP again
                      </button>
                    </div>
                  </section>
                )}
              </div>

              <aside className="flex flex-col gap-4">
                <section className="panel p-4 sm:p-5">
                  <p className="field-label">Compression level</p>
                  <div className="seg mt-2 grid-cols-3" role="group" aria-label="Compression level">
                    {LEVELS.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        className="seg-btn"
                        aria-pressed={level === option.id}
                        onClick={() => setLevel(option.id)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                  <p className="hint">{currentLevel.hint}</p>

                  <button
                    type="button"
                    className="btn btn-primary mt-5 w-full"
                    onClick={() => void buildArchive()}
                    disabled={busy || files.length === 0}
                  >
                    {busy ? (
                      <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <FileArchive size={16} strokeWidth={2.3} aria-hidden="true" />
                    )}
                    {busy ? "Building the ZIP…" : `Build ZIP (${files.length} ${files.length === 1 ? "file" : "files"})`}
                  </button>
                  <p className="mt-2 text-center font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                    Downloads as allforone-bundle.zip
                  </p>
                </section>

                {error && <Notice tone="error">{error}</Notice>}

                <Notice tone="info">
                  <p className="font-medium">Good to know</p>
                  <p className="mt-1 text-paper-dim">
                    Files are added at the top level with their own names; duplicate names get &ldquo;(2)&rdquo; before the
                    extension. File names are cleaned of characters Windows forbids. ZIP64 extras and Unicode path extras
                    are written by fflate; encrypted or password-protected output isn&apos;t supported.
                  </p>
                </Notice>
              </aside>
            </div>
          )
        ) : archive ? (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(300px,0.85fr)]">
            <div className="flex flex-col gap-4">
              <section className="panel overflow-hidden" aria-label="ZIP contents">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                      <FolderArchive size={15} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[13.5px] font-semibold text-paper" title={archive.name}>
                        {archive.name}
                      </p>
                      <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                        {archive.entries.length} {archive.entries.length === 1 ? "file" : "files"} ·{" "}
                        {formatBytes(archive.size)} archive
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      className="btn btn-secondary px-2.5 py-1.5 text-[12px]"
                      onClick={() => setSelected(new Set(archive.entries.map((entry) => entry.name)))}
                    >
                      Select all
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary px-2.5 py-1.5 text-[12px]"
                      onClick={() => setSelected(new Set())}
                    >
                      None
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost px-2 py-1.5"
                      onClick={clearArchive}
                      aria-label="Choose a different ZIP"
                      title="Choose a different ZIP"
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <ul className="max-h-[420px] divide-y divide-rule-soft overflow-y-auto">
                  {archive.entries.map((entry, index) => (
                    <li key={entry.name} className="px-4 py-2.5" data-zip-entry={entry.name}>
                      <label className="flex cursor-pointer items-center gap-3">
                        <input
                          type="checkbox"
                          className="checkbox shrink-0"
                          checked={selected.has(entry.name)}
                          onChange={() => toggleEntry(entry.name)}
                          aria-label={`Select ${entry.name}`}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-mono text-[12.5px] text-paper" title={entry.name}>
                            {entry.name}
                          </span>
                          <span className="mt-0.5 block font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                            {formatBytes(entry.size)} · {formatBytes(entry.compressedSize)} stored
                          </span>
                        </span>
                        <span
                          className="hidden shrink-0 font-mono text-[10px] tabular-nums text-mute sm:inline"
                          aria-hidden="true"
                        >
                          #{index + 1}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>

              {extractedResult && (
                <section className="panel overflow-hidden" aria-label="Extracted ZIP">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="field-label">Selected files zipped</p>
                      <p className="mt-1 break-all font-mono text-[11.5px] text-paper-dim">
                        {extractedResult.name} · {extractedResult.count}{" "}
                        {extractedResult.count === 1 ? "file" : "files"} · {formatBytes(extractedResult.blob.size)}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary shrink-0 px-3 py-2 text-[12.5px]"
                      onClick={() => downloadBlob(extractedResult.blob, extractedResult.name)}
                    >
                      <Download size={14} aria-hidden="true" />
                      Save again
                    </button>
                  </div>
                </section>
              )}

              {status && <Notice tone="success">{status}</Notice>}
            </div>

            <aside className="flex flex-col gap-4">
              <section className="panel p-4 sm:p-5">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="field-label">Selected</p>
                  <span className="font-mono text-[11px] tabular-nums text-mute">
                    {selectedEntries.length} of {archive.entries.length}
                  </span>
                </div>
                <p className="mt-2 font-mono text-[11.5px] leading-relaxed text-paper-dim">
                  {formatBytes(selectedBytes)} uncompressed declared for the selection.
                </p>
                <p className="hint">
                  Extraction checks the declared sizes first: a selection over 200 MB is refused, and a damaged archive
                  stops with a plain-language error.
                </p>

                <button
                  type="button"
                  className="btn btn-primary mt-5 w-full"
                  onClick={() => void extractToZip()}
                  disabled={busy || selectedEntries.length === 0}
                >
                  {busy ? (
                    <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <PackagePlus size={16} strokeWidth={2.3} aria-hidden="true" />
                  )}
                  {busy
                    ? "Extracting files…"
                    : `Extract selected as ZIP (${selectedEntries.length})`}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary mt-2 w-full"
                  onClick={() => void extractEachFile()}
                  disabled={busy || selectedEntries.length === 0}
                >
                  <Download size={15} aria-hidden="true" />
                  Save each selected file separately
                </button>
                {selectedEntries.length === 0 && (
                  <p className="mt-2 text-center font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                    Tick at least one file to extract
                  </p>
                )}
              </section>

              {error && <Notice tone="error">{error}</Notice>}

              <Notice tone="info">
                <p className="font-medium">What this extractor does</p>
                <p className="mt-1 text-paper-dim">
                  Only the ticked entries are decompressed, in this tab. The re-zipped selection is stored at level 6.
                  Password-protected or encrypted ZIPs can&apos;t be opened — there is no password prompt. RAR, 7z and
                  TAR are not supported.
                </p>
              </Notice>
            </aside>
          </div>
        ) : (
          <div className="mx-auto max-w-2xl">
            <ToolDrop
              accept=".zip,application/zip,application/x-zip-compressed"
              onFiles={(dropped) => {
                const file = dropped[0];
                if (file) void loadArchive(file);
              }}
              title="Drop a ZIP to list & extract it"
              hint={`Reads the central directory first · up to 200 MB · ${MAX_ARCHIVE_ENTRIES.toLocaleString("en-GB")} entries`}
              onSample={() => void handleExtractSample()}
              sampleLabel="Try a sample ZIP"
              sampleBusy={sampleBusy}
            />
            <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
              Nothing is extracted until you tick the files you want. Lists up to {MAX_EXTRACTED_BYTES / (1024 * 1024)} MB
              of declared content; password-protected, RAR and 7z archives aren&apos;t supported.
            </p>
            {error && (
              <Notice tone="error" className="mt-4">
                {error}
              </Notice>
            )}
          </div>
        )}
      </div>
    </ToolFrame>
  );
}
