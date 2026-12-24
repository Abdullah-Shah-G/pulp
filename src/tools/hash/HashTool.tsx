import { useEffect, useMemo, useRef, useState } from "react";
import { Check, FileUp, Hash, LoaderCircle, Search, ShieldAlert, Sparkles, X } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { formatBytes } from "../../lib/format";
import {
  HASH_ALGORITHMS,
  hashAll,
  matchingAlgorithms,
  normaliseChecksum,
  type HashAlgorithm,
} from "../../lib/hash";
import { isRunCancelled, startToolRun, type ToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("hash-checksum")!;
const MAX_FILE = 100 * 1024 * 1024;
const SAMPLE_TEXT = "The quick brown fox jumps over the lazy dog";

interface FileInput {
  name: string;
  size: number;
  bytes: Uint8Array;
}

export default function HashTool() {
  const [text, setText] = useState("");
  const [file, setFile] = useState<FileInput | null>(null);
  const [result, setResult] = useState<{
    file: FileInput | null;
    text: string;
    digests: Record<HashAlgorithm, string> | null;
    error: string | null;
  } | null>(null);
  const [fileBusy, setFileBusy] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [checksum, setChecksum] = useState("");
  const tokenRef = useRef(0);
  const previousRunRef = useRef<ToolRun | null>(null);

  useEffect(() => {
    const token = ++tokenRef.current;
    // A new input supersedes the previous hash without counting as cancelled work.
    previousRunRef.current?.finish();
    const run = startToolRun(meta.slug, "hashing the input");
    previousRunRef.current = run;
    let alive = true;
    const bytes = file ? file.bytes : new TextEncoder().encode(text);
    hashAll(bytes)
      .then((digests) => {
        if (!alive || token !== tokenRef.current) return;
        setResult({ file, text, digests, error: null });
      })
      .catch((caught: unknown) => {
        if (!alive || token !== tokenRef.current || isRunCancelled(caught)) return;
        setResult({
          file,
          text,
          digests: null,
          error: caught instanceof Error ? caught.message : "Hashing failed in this browser.",
        });
      })
      .finally(() => {
        if (!alive) return;
        if (previousRunRef.current === run) previousRunRef.current = null;
        run.finish();
      });
    return () => {
      alive = false;
      if (tokenRef.current === token) tokenRef.current += 1;
    };
  }, [file, text]);

  // A result is only current when it was produced for the input on screen.
  const fresh = result !== null && result.file === file && result.text === text;
  const digests = fresh ? result.digests : null;
  const hashError = fresh ? result.error : null;
  const hashing = !fresh;

  const compare = useMemo(() => {
    if (!digests) return null;
    const wanted = normaliseChecksum(checksum);
    if (wanted.length === 0) return null;
    return { wanted, matches: matchingAlgorithms(checksum, digests) };
  }, [checksum, digests]);

  const loadFile = async (picked: File) => {
    setFileError(null);
    if (picked.size > MAX_FILE) {
      setFileError("That file is larger than 100 MB. Hash a smaller part or use a command-line tool for huge files.");
      return;
    }
    const run = startToolRun(meta.slug, "reading a file to hash");
    setFileBusy(true);
    try {
      const bytes = new Uint8Array(await picked.arrayBuffer());
      run.guard();
      setFile({ name: picked.name, size: picked.size, bytes });
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setFileError("Couldn't read that file. Try choosing it again.");
    } finally {
      run.finish();
      if (!run.cancelled) setFileBusy(false);
    }
  };

  const clearFile = () => {
    setFile(null);
    setFileError(null);
  };

  const inputLabel = file ? `${file.name} · ${formatBytes(file.size)}` : text.length === 0 ? "empty input" : `${text.length.toLocaleString("en-US")} characters`;
  const sourceBytes = file ? file.size : new TextEncoder().encode(text).length;
  const activeDigests = digests;
  const hasMatch = (compare?.matches.length ?? 0) > 0;
  const matchLabel = compare?.matches.length
    ? compare.matches.join(", ")
    : "";

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
        <div className="flex flex-col gap-4">
          <section className="panel flex flex-col overflow-hidden" aria-label="Hash input">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <p className="field-label">{file ? "File" : "Text"}</p>
                <span className="truncate font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute" title={inputLabel}>
                  {inputLabel}
                </span>
              </div>
              {!file && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="btn btn-secondary px-2.5 py-1.5 text-[12px]"
                    onClick={() => setText(SAMPLE_TEXT)}
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    Try sample text
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost px-2.5 py-1.5 text-[12px]"
                    onClick={() => setText("")}
                    disabled={text.length === 0}
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            {file ? (
              <div className="flex flex-col gap-4 p-4">
                <div className="flex items-start justify-between gap-3 rounded-[3px] border border-rule-soft bg-ink px-3.5 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink-2 text-flame">
                      <FileUp size={16} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-paper" title={file.name}>
                        {file.name}
                      </p>
                      <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                        {formatBytes(file.size)} · hashed byte-for-byte
                      </p>
                    </div>
                  </div>
                  <button type="button" className="btn btn-ghost px-2.5 py-1.5 text-[12px]" onClick={clearFile} title="Remove this file">
                    <X size={13} aria-hidden="true" />
                    Remove
                  </button>
                </div>
                <ToolDrop
                  accept="*/*"
                  compact
                  onFiles={(files) => {
                    const picked = files[0];
                    if (picked) void loadFile(picked);
                  }}
                  title="Drop a different file"
                  hint="any file type · up to 100 MB"
                  icon={<FileUp size={18} aria-hidden="true" />}
                  disabled={fileBusy}
                />
              </div>
            ) : (
              <textarea
                value={text}
                onChange={(event) => setText(event.target.value)}
                aria-label="Text to hash"
                spellCheck={false}
                placeholder="Type or paste text — every digest updates as you type. Or drop a file below to hash its bytes instead."
                className="min-h-[13rem] w-full flex-1 resize-y border-0 bg-transparent px-4 py-4 font-mono text-[13px] leading-relaxed text-paper outline-none placeholder:text-mute/70"
              />
            )}
          </section>

          {!file && (
            <section className="panel p-4" aria-label="Hash a file instead">
              <p className="field-label mb-2.5">Or hash a file</p>
              <ToolDrop
                accept="*/*"
                compact
                onFiles={(files) => {
                  const picked = files[0];
                  if (picked) void loadFile(picked);
                }}
                title="Drop a file to hash its bytes"
                hint="any file type · up to 100 MB · stays on this device"
                icon={fileBusy ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <FileUp size={18} aria-hidden="true" />}
                disabled={fileBusy}
              />
              {fileError && (
                <Notice tone="error" className="mt-3">
                  {fileError}
                </Notice>
              )}
            </section>
          )}

          <section className="panel p-4 sm:p-5" aria-label="Verify a checksum">
            <label htmlFor="known-checksum" className="field-label block">
              Check against a known checksum
            </label>
            <div className="relative mt-2">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" aria-hidden="true" />
              <input
                id="known-checksum"
                type="text"
                value={checksum}
                onChange={(event) => setChecksum(event.target.value)}
                placeholder="Paste a hash to compare…"
                spellCheck={false}
                autoComplete="off"
                className="input-dark pl-8 font-mono text-[12.5px]"
              />
            </div>
            <p className="hint">Case, spaces and colons are ignored. All For One Tool checks which algorithm (if any) produces this digest.</p>

            {compare && digests && (
              <div className="mt-3">
                {hasMatch ? (
                  <Notice tone="success">
                    <p className="font-medium">Matches {matchLabel}</p>
                    <p className="mt-1 text-paper-dim">
                      The {file ? "file's bytes" : "text"} produce this exact digest with {compare.matches.length === 1 ? "that algorithm" : "those algorithms"}.
                    </p>
                  </Notice>
                ) : (
                  <Notice tone="error">
                    <p className="font-medium">No digest matches</p>
                    <p className="mt-1 text-paper-dim">
                      None of the six algorithms above produce this value. Check for missing characters, or that the file
                      or text is the exact one the checksum was made for.
                    </p>
                    {compare.wanted.length > 0 && (
                      <p className="mt-1 font-mono text-[11px] break-all text-mute">
                        Comparing {compare.wanted.length} hex characters · expected digest lengths: MD5 32, SHA-1 40, SHA-256 64, SHA-384 96, SHA-512 128, CRC-32 8
                      </p>
                    )}
                  </Notice>
                )}
              </div>
            )}
          </section>
        </div>

        <div className="flex flex-col gap-4">
          <section className="panel overflow-hidden" aria-label="Digests">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <div>
                <p className="field-label">Digests</p>
                <p className="mt-1 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {sourceBytes.toLocaleString("en-US")} {sourceBytes === 1 ? "byte" : "bytes"} of input
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                {hashing ? (
                  <>
                    <LoaderCircle size={12} className="animate-spin text-flame" aria-hidden="true" />
                    Hashing
                  </>
                ) : (
                  <>
                    <Hash size={12} className="text-mint" aria-hidden="true" />
                    Ready
                  </>
                )}
              </span>
            </div>

            <ul className="divide-y divide-rule-soft">
              {HASH_ALGORITHMS.map((algorithm) => {
                const matched = compare?.matches.includes(algorithm.id) ?? false;
                return (
                  <li
                    key={algorithm.id}
                    className={`flex flex-col gap-2 px-4 py-3.5 transition sm:flex-row sm:items-center sm:gap-3 ${matched ? "bg-mint/10" : ""}`}
                  >
                    <div className="flex shrink-0 items-center justify-between gap-2 sm:block sm:w-[7.5rem]">
                      <p className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-paper">
                        {algorithm.label}
                        {matched && <Check size={13} strokeWidth={2.6} className="text-mint" aria-label="Matches checksum" />}
                      </p>
                      <p className="text-[11px] leading-snug text-mute sm:mt-0.5">{algorithm.note}</p>
                    </div>
                    <code className="min-w-0 flex-1 break-all font-mono text-[12px] leading-relaxed text-paper-dim" aria-label={`${algorithm.label} digest`}>
                      {activeDigests ? activeDigests[algorithm.id] : "—"}
                    </code>
                    <CopyButton
                      text={activeDigests?.[algorithm.id] ?? ""}
                      label="Copy"
                      className="btn btn-secondary shrink-0 self-start px-2.5 py-1.5 text-[11.5px] sm:self-center"
                    />
                  </li>
                );
              })}
            </ul>
          </section>

          {hashError && <Notice tone="error">{hashError}</Notice>}

          <Notice tone="warn">
            <p className="flex items-center gap-2 font-medium">
              <ShieldAlert size={15} className="text-amber" aria-hidden="true" />
              MD5 and SHA-1 are for spotting accidents, not attacks
            </p>
            <p className="mt-1 text-paper-dim">
              Both are fast and broken for security: use SHA-256 or stronger for integrity checks of downloads, and never
              store passwords with any plain hash. CRC-32 only catches transmission errors. SHA hashing runs through
              Web Crypto and needs https or localhost; MD5 and CRC-32 always work.
            </p>
          </Notice>

          <Notice tone="info">
            Text is hashed as UTF-8. Files are hashed byte-for-byte from the copy you dropped — nothing is read from disk
            again and nothing is uploaded. Digests update live as the input changes.
          </Notice>
        </div>
      </div>
    </ToolFrame>
  );
}
