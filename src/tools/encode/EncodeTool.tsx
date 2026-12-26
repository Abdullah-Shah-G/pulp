import { useMemo, useState } from "react";
import { ArrowLeftRight, Download, Eraser, FileUp, LoaderCircle, Sparkles, X } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import {
  base64ToBytes,
  bytesToBase64,
  bytesToDataUrl,
  decodeBase64Image,
  decodeBase64Text,
  decodeHtmlEntities,
  decodeTextBytes,
  decodeUrlText,
  encodeBase64Text,
  encodeHtmlEntities,
  encodeTextBytes,
  encodeUrlText,
  utf8ByteLength,
  wrapBase64,
  type HtmlEntityMode,
  type UrlMode,
} from "../../lib/encoding";
import { downloadBlob, downloadText, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("base64-encoder")!;
const MAX_FILE = 25 * 1024 * 1024;

type Tab = "base64" | "url" | "text" | "file";
type Direction = "encode" | "decode";
type FileFormat = "base64" | "dataurl";
type TextEncodingId = "entities" | "hex" | "binary" | "decimal";

const SAMPLE_BASE64 = "All For One keeps files on your device — café, 東京, ✓";
const SAMPLE_URL = "hello world & café — 50% off / 東京?next=/tools";
const SAMPLE_FILE_TEXT = "All For One sample note\nKept on this device — never uploaded. ✓\n";
const SAMPLE_ENTITIES = `<a href="/tools/encode" title="Encode & decode">Café & 東京 → ✓</a>`;
const SAMPLE_BYTES = "All For One ✓";

const TEXT_ENCODINGS: Array<{ id: TextEncodingId; label: string }> = [
  { id: "entities", label: "HTML entities" },
  { id: "hex", label: "Hex bytes" },
  { id: "binary", label: "Binary" },
  { id: "decimal", label: "Decimal bytes" },
];

interface FileInfo {
  name: string;
  size: number;
  type: string;
  base64: string;
}

export default function EncodeTool() {
  const [tab, setTab] = useState<Tab>("base64");
  const [direction, setDirection] = useState<Direction>("encode");
  const [input, setInput] = useState("");
  const [urlMode, setUrlMode] = useState<UrlMode>("component");
  const [plusAsSpace, setPlusAsSpace] = useState(false);
  const [wrap, setWrap] = useState(false);
  const [file, setFile] = useState<FileInfo | null>(null);
  const [fileFormat, setFileFormat] = useState<FileFormat>("base64");
  const [fileBusy, setFileBusy] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [textEncoding, setTextEncoding] = useState<TextEncodingId>("entities");
  const [entityMode, setEntityMode] = useState<HtmlEntityMode>("special");
  const [byteSeparator, setByteSeparator] = useState(" ");
  const [byteUppercase, setByteUppercase] = useState(true);
  const [bytePrefix, setBytePrefix] = useState(false);

  const textState = useMemo(() => {
    if (input.length === 0) return { output: "", error: null as string | null, bytes: 0, note: "" };
    if (textEncoding === "entities") {
      const result = direction === "encode" ? encodeHtmlEntities(input, entityMode) : decodeHtmlEntities(input);
      return {
        output: result.output,
        error: result.error,
        bytes: utf8ByteLength(result.output),
        note: `${result.replacements} ${result.replacements === 1 ? "character" : "characters"} ${direction === "encode" ? "encoded" : "decoded"}`,
      };
    }
    if (direction === "encode") {
      const result = encodeTextBytes(input, textEncoding === "hex" ? "hex" : "binary", {
        separator: byteSeparator === "space" ? " " : byteSeparator,
        uppercase: byteUppercase,
        prefix: bytePrefix,
      });
      return { output: result.output, error: result.error, bytes: result.bytes, note: `${result.bytes} UTF-8 ${result.bytes === 1 ? "byte" : "bytes"}` };
    }
    const result = decodeTextBytes(input, textEncoding);
    return { output: result.output, error: result.error, bytes: result.bytes, note: `${result.bytes} ${result.bytes === 1 ? "byte" : "bytes"} decoded` };
  }, [bytePrefix, byteSeparator, byteUppercase, direction, entityMode, input, textEncoding]);

  const base64State = useMemo(() => {
    if (input.length === 0) return { output: "", error: null as string | null, invalidUtf8: false, bytes: 0 };
    try {
      if (direction === "encode") {
        const encoded = encodeBase64Text(input);
        return {
          output: wrap ? wrapBase64(encoded, 76) : encoded,
          error: null,
          invalidUtf8: false,
          bytes: utf8ByteLength(input),
        };
      }
      const decoded = decodeBase64Text(input);
      return {
        output: decoded.text,
        error: null,
        invalidUtf8: !decoded.validUtf8,
        bytes: base64ToBytes(input).length,
      };
    } catch (caught) {
      return {
        output: "",
        error: caught instanceof Error ? caught.message : "That couldn't be converted.",
        invalidUtf8: false,
        bytes: 0,
      };
    }
  }, [direction, input, wrap]);

  const urlState = useMemo(() => {
    if (input.length === 0) return { output: "", error: null as string | null, bytes: 0 };
    try {
      if (direction === "encode") {
        return { output: encodeUrlText(input, urlMode), error: null, bytes: utf8ByteLength(input) };
      }
      return { output: decodeUrlText(input, urlMode, plusAsSpace), error: null, bytes: utf8ByteLength(input) };
    } catch (caught) {
      return {
        output: "",
        error: caught instanceof Error ? caught.message : "That couldn't be decoded.",
        bytes: 0,
      };
    }
  }, [direction, input, plusAsSpace, urlMode]);

  const fileOutput = useMemo(() => {
    if (!file) return "";
    return fileFormat === "base64" ? (wrap ? wrapBase64(file.base64, 76) : file.base64) : `data:${file.type};base64,${file.base64}`;
  }, [file, fileFormat, wrap]);

  // When pasted Base64 / a Data URL decodes to an image, offer a preview + download.
  const decodedImage = useMemo(() => {
    if (tab !== "base64" || direction !== "decode" || input.length === 0) return null;
    const payload = decodeBase64Image(input);
    if (!payload) return null;
    return {
      mime: payload.mime,
      extension: payload.extension,
      size: payload.bytes.length,
      previewUrl: bytesToDataUrl(payload.bytes, payload.mime),
      bytes: payload.bytes,
    };
  }, [direction, input, tab]);

  const fileIsImage = tab === "file" && file !== null && file.type.startsWith("image/") && file.size <= 15 * 1024 * 1024;

  const output = tab === "base64" ? base64State.output : tab === "url" ? urlState.output : tab === "text" ? textState.output : fileOutput;
  const error = tab === "base64" ? base64State.error : tab === "url" ? urlState.error : tab === "text" ? textState.error : null;
  const totalBytes = tab === "file" ? new Blob([output]).size : tab === "base64" ? base64State.bytes : tab === "url" ? urlState.bytes : new Blob([output]).size;

  const loadFile = async (picked: File) => {
    setFileError(null);
    if (picked.size > MAX_FILE) {
      setFileError("That file is larger than 25 MB. Base64 adds about a third on top, so paste it in pieces instead.");
      return;
    }
    const run = startToolRun(meta.slug, "reading a file to encode");
    setFileBusy(true);
    try {
      const bytes = await readBytes(picked);
      run.guard();
      setFile({
        name: picked.name,
        size: picked.size,
        type: picked.type || "application/octet-stream",
        base64: bytesToBase64(bytes),
      });
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setFileError("Couldn't read that file. Try choosing it again.");
    } finally {
      run.finish();
      if (!run.cancelled) setFileBusy(false);
    }
  };

  const loadSampleFile = async () => {
    await loadFile(
      new File([SAMPLE_FILE_TEXT], "allforone-sample-note.txt", { type: "text/plain", lastModified: Date.now() }),
    );
  };

  const switchTab = (next: Tab) => {
    setTab(next);
    if (next !== "file") {
      setDirection("encode");
      setInput("");
    }
  };

  const toggleDirection = () => {
    if (tab === "file") return;
    if (output.length > 0 && !error) {
      setInput(output);
    }
    setDirection((current) => (current === "encode" ? "decode" : "encode"));
  };

  const loadSampleText = () => {
    setDirection("encode");
    if (tab === "url") setInput(SAMPLE_URL);
    else if (tab === "text") setInput(direction === "encode" && textEncoding !== "entities" ? SAMPLE_BYTES : SAMPLE_ENTITIES);
    else setInput(SAMPLE_BASE64);
  };

  const clearInput = () => {
    if (tab === "file") {
      setFile(null);
      setFileError(null);
    } else {
      setInput("");
    }
  };

  const outputName =
    tab === "file" && file
      ? `${safeStem(file.name, "file")}.${fileFormat === "base64" ? "base64" : "data-url"}.txt`
      : tab === "base64"
        ? direction === "encode"
          ? "encoded.txt"
          : "decoded.txt"
        : tab === "text"
          ? direction === "encode"
            ? `${textEncoding}-encoded.txt`
            : `${textEncoding}-decoded.txt`
          : direction === "encode"
            ? "url-encoded.txt"
            : "url-decoded.txt";

  const renderTextInput = (placeholder: string) => (
    <textarea
      value={input}
      onChange={(event) => setInput(event.target.value)}
      aria-label="Input"
      spellCheck={false}
      placeholder={placeholder}
      className="min-h-[19rem] w-full flex-1 resize-y border-0 bg-transparent px-4 py-4 font-mono text-[12.5px] leading-relaxed text-paper outline-none placeholder:text-mute/70"
    />
  );

  return (
    <ToolFrame meta={meta}>
      <div className="flex flex-col gap-5">
        <section className="panel p-4 sm:p-5" aria-label="Encoding options">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-4">
              <div>
                <p className="field-label">What to encode</p>
                <div className="seg mt-2 grid-cols-4" role="group" aria-label="Encoding mode">
                  <button type="button" className="seg-btn" aria-pressed={tab === "base64"} onClick={() => switchTab("base64")} data-testid="encode-tab-base64">
                    Base64
                  </button>
                  <button type="button" className="seg-btn" aria-pressed={tab === "url"} onClick={() => switchTab("url")} data-testid="encode-tab-url">
                    URL
                  </button>
                  <button type="button" className="seg-btn" aria-pressed={tab === "text"} onClick={() => switchTab("text")} data-testid="encode-tab-text">
                    Entities / hex
                  </button>
                  <button type="button" className="seg-btn" aria-pressed={tab === "file"} onClick={() => switchTab("file")} data-testid="encode-tab-file">
                    File
                  </button>
                </div>
              </div>

              {tab !== "file" && (
                <div>
                  <p className="field-label">Direction</p>
                  <div className="seg mt-2 grid-cols-2" role="group" aria-label="Direction">
                    <button
                      type="button"
                      className="seg-btn"
                      aria-pressed={direction === "encode"}
                      onClick={() => direction !== "encode" && toggleDirection()}
                    >
                      Encode
                    </button>
                    <button
                      type="button"
                      className="seg-btn"
                      aria-pressed={direction === "decode"}
                      onClick={() => direction !== "decode" && toggleDirection()}
                    >
                      Decode
                    </button>
                  </div>
                </div>
              )}

              {tab === "url" && (
                <div>
                  <label htmlFor="url-mode" className="field-label">
                    URL scope
                  </label>
                  <select
                    id="url-mode"
                    className="select-dark mt-2 w-52"
                    value={urlMode}
                    onChange={(event) => setUrlMode(event.target.value as UrlMode)}
                  >
                    <option value="component">Component (encodeURIComponent)</option>
                    <option value="full">Full URL (encodeURI)</option>
                  </select>
                </div>
              )}

              {tab === "text" && (
                <div>
                  <label htmlFor="text-encoding" className="field-label">
                    Text encoding
                  </label>
                  <select
                    id="text-encoding"
                    className="select-dark mt-2 w-52"
                    value={textEncoding}
                    onChange={(event) => setTextEncoding(event.target.value as TextEncodingId)}
                    data-testid="text-encoding"
                  >
                    {TEXT_ENCODINGS.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {tab === "text" && direction === "encode" && textEncoding === "entities" && (
                <div>
                  <label htmlFor="entity-mode" className="field-label">
                    Which characters
                  </label>
                  <select
                    id="entity-mode"
                    className="select-dark mt-2 w-56"
                    value={entityMode}
                    onChange={(event) => setEntityMode(event.target.value as HtmlEntityMode)}
                    data-testid="entity-mode"
                  >
                    <option value="special">HTML special: &amp; &lt; &gt; &quot; &apos; only</option>
                    <option value="nonAscii">Special + non-ASCII (names/numbers)</option>
                    <option value="all">Every character (numeric references)</option>
                  </select>
                </div>
              )}

              {tab === "text" && textEncoding !== "entities" && (
                <div>
                  <label htmlFor="byte-separator" className="field-label">
                    Byte separator
                  </label>
                  <select
                    id="byte-separator"
                    className="select-dark mt-2 w-40"
                    value={byteSeparator}
                    onChange={(event) => setByteSeparator(event.target.value)}
                    data-testid="byte-separator"
                  >
                    <option value=" ">Space</option>
                    <option value=":">Colon</option>
                    <option value="-">Hyphen</option>
                    <option value=",">Comma</option>
                    <option value="">None</option>
                  </select>
                </div>
              )}

              {tab === "file" && (
                <div>
                  <p className="field-label">Output format</p>
                  <div className="seg mt-2 grid-cols-2" role="group" aria-label="File output format">
                    <button
                      type="button"
                      className="seg-btn"
                      aria-pressed={fileFormat === "base64"}
                      onClick={() => setFileFormat("base64")}
                    >
                      Base64
                    </button>
                    <button
                      type="button"
                      className="seg-btn"
                      aria-pressed={fileFormat === "dataurl"}
                      onClick={() => setFileFormat("dataurl")}
                    >
                      Data URL
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {tab !== "file" && (
                <>
                  <button type="button" className="btn btn-secondary px-3 py-2 text-[12.5px]" onClick={loadSampleText}>
                    <Sparkles size={14} aria-hidden="true" />
                    Try a sample
                  </button>
                  <button type="button" className="btn btn-ghost px-3 py-2 text-[12.5px]" onClick={clearInput} disabled={input.length === 0}>
                    <Eraser size={14} aria-hidden="true" />
                    Clear
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
            {tab !== "file" && (
              <label className="flex items-center gap-2 text-[12.5px] text-paper-dim">
                <input type="checkbox" className="checkbox" checked={wrap} onChange={(event) => setWrap(event.target.checked)} />
                Wrap output at 76 characters
              </label>
            )}
            {tab === "file" && (
              <label className="flex items-center gap-2 text-[12.5px] text-paper-dim">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={wrap}
                  onChange={(event) => setWrap(event.target.checked)}
                  disabled={fileFormat === "dataurl"}
                />
                Wrap Base64 at 76 characters
                {fileFormat === "dataurl" && <span className="text-mute">(not for Data URLs)</span>}
              </label>
            )}
            {tab === "url" && direction === "decode" && (
              <label className="flex items-center gap-2 text-[12.5px] text-paper-dim">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={plusAsSpace}
                  onChange={(event) => setPlusAsSpace(event.target.checked)}
                />
                Treat <code>+</code> as a space (HTML form / query strings)
              </label>
            )}
            {tab === "text" && textEncoding !== "entities" && direction === "encode" && (
              <>
                <label className="flex items-center gap-2 text-[12.5px] text-paper-dim">
                  <input type="checkbox" className="checkbox" checked={byteUppercase} onChange={(event) => setByteUppercase(event.target.checked)} data-testid="byte-uppercase" />
                  Uppercase hex
                </label>
                <label className="flex items-center gap-2 text-[12.5px] text-paper-dim">
                  <input type="checkbox" className="checkbox" checked={bytePrefix} onChange={(event) => setBytePrefix(event.target.checked)} data-testid="byte-prefix" />
                  Add 0x / 0b prefix per byte
                </label>
              </>
            )}
            {tab === "text" && textEncoding !== "entities" && direction === "decode" && (
              <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                Accepts spaced groups or one continuous string · bytes are decoded as UTF-8
              </span>
            )}
            {tab === "text" && textEncoding === "entities" && (
              <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                Named &amp; numeric references · unknown entities stay untouched
              </span>
            )}
            {tab === "base64" && (
              <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                UTF-8 safe · accepts URL-safe Base64 when decoding
              </span>
            )}
            {tab === "url" && (
              <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                {urlMode === "component"
                  ? "Encodes / ? : @ & = + $ # too — best for a single query value"
                  : "Keeps URL separators like / : ? & = # readable"}
              </span>
            )}
          </div>
        </section>

        <div className="grid gap-5 lg:grid-cols-2">
          <section className="panel flex flex-col overflow-hidden" aria-label="Input">
            <div className="flex items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <p className="field-label">{tab === "file" ? "File" : "Input"}</p>
              <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                {tab === "file"
                  ? file
                    ? `${formatBytes(file.size)} · ${file.type}`
                    : "any file type · up to 25 MB"
                  : `${input.length.toLocaleString("en-US")} chars`}
              </span>
            </div>

            {tab === "file" ? (
              <div className="flex flex-1 flex-col gap-4 p-4">
                {file ? (
                  <>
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
                            {formatBytes(file.size)} · {file.type}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost px-2.5 py-1.5 text-[12px]"
                        onClick={clearInput}
                        title="Remove this file"
                      >
                        <X size={13} aria-hidden="true" />
                        Remove
                      </button>
                    </div>
                    {fileIsImage && file && (
                      <div className="overflow-hidden rounded-[3px] border border-rule bg-[#050807]" data-testid="encode-image-preview">
                        <img loading="lazy" decoding="async"
                          src={`data:${file.type};base64,${file.base64}`}
                          alt={`Preview of ${file.name}`}
                          className="mx-auto block max-h-56 w-auto max-w-full object-contain"
                        />
                      </div>
                    )}
                    <ToolDrop
                      accept="*/*"
                      onFiles={(files) => {
                        const picked = files[0];
                        if (picked) void loadFile(picked);
                      }}
                      title="Drop another file"
                      hint="or click to choose a replacement"
                      icon={fileBusy ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <FileUp size={18} aria-hidden="true" />}
                      compact
                      disabled={fileBusy}
                    />
                  </>
                ) : (
                  <ToolDrop
                    accept="*/*"
                    onFiles={(files) => {
                      const picked = files[0];
                      if (picked) void loadFile(picked);
                    }}
                    title="Drop any file to turn it into Base64"
                    hint="any file type · up to 25 MB · stays on this device"
                    icon={fileBusy ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <FileUp size={18} aria-hidden="true" />}
                    disabled={fileBusy}
                    onSample={() => void loadSampleFile()}
                    sampleLabel="Try it with a small sample text file"
                    sampleBusy={fileBusy}
                  />
                )}
                <p className="text-center font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  The file is read locally; its bytes never leave the tab
                </p>
                {fileError && <Notice tone="error">{fileError}</Notice>}
              </div>
            ) : (
              renderTextInput(
                tab === "base64"
                  ? direction === "encode"
                    ? "Type or paste text to encode as Base64…"
                    : "Paste Base64 to decode back to text…"
                  : tab === "text"
                    ? textEncoding === "entities"
                      ? direction === "encode"
                        ? "Type or paste text or HTML to encode entities in…"
                        : "Paste HTML with entities (&amp; &#169; &#x1F600;) to decode…"
                      : direction === "encode"
                        ? "Type or paste text to show its UTF-8 bytes…"
                        : "Paste hex, binary or decimal bytes to decode to text…"
                    : direction === "encode"
                      ? "Type or paste text to percent-encode…"
                      : "Paste an encoded URL or query value to decode…",
              )
            )}
          </section>

          <section className="panel flex flex-col overflow-hidden" aria-label="Output">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <p className="field-label">Output</p>
                {tab !== "file" && (
                  <span className="tag tag-dark">
                    <ArrowLeftRight size={10} aria-hidden="true" />
                    {direction === "encode" ? "Encoded" : "Decoded"}
                  </span>
                )}
                {tab === "file" && file && (
                  <span className="tag tag-dark">{fileFormat === "dataurl" ? "Data URL" : "Base64"}</span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {tab !== "file" && (
                  <button
                    type="button"
                    className="btn btn-secondary px-2.5 py-1.5 text-[12px]"
                    onClick={toggleDirection}
                    title="Swap input and output and flip encode/decode"
                  >
                    <ArrowLeftRight size={13} aria-hidden="true" />
                    Swap
                  </button>
                )}
                <CopyButton text={output} label="Copy" className="btn btn-secondary px-2.5 py-1.5 text-[12px]" />
                <button
                  type="button"
                  className="btn btn-primary px-2.5 py-1.5 text-[12px]"
                  onClick={() => downloadText(output, outputName)}
                  disabled={output.length === 0}
                >
                  <Download size={13} aria-hidden="true" />
                  Save .txt
                </button>
              </div>
            </div>

            <textarea
              readOnly
              value={output}
              aria-label="Output"
              spellCheck={false}
              placeholder={
                tab === "file"
                  ? "Choose a file on the left and its Base64 or Data URL appears here."
                  : direction === "encode"
                    ? "The encoded result appears here as you type."
                    : "The decoded result appears here as you type."
              }
              className={`${decodedImage ? "min-h-[9rem]" : "min-h-[19rem]"} w-full flex-1 resize-y border-0 bg-transparent px-4 py-4 font-mono text-[12.5px] leading-relaxed text-paper outline-none placeholder:text-mute/70`}
            />
            {decodedImage && (
              <div className="border-t border-rule-soft bg-ink px-4 py-3.5" data-testid="base64-image-preview">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                    Image preview · {decodedImage.mime} · {formatBytes(decodedImage.size)}
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary px-2.5 py-1.5 text-[12px]"
                    data-testid="base64-image-save"
                    onClick={() => {
                      const copy = new Uint8Array(decodedImage.bytes.length);
                      copy.set(decodedImage.bytes);
                      downloadBlob(new Blob([copy], { type: decodedImage.mime }), `decoded-image.${decodedImage.extension}`);
                    }}
                  >
                    <Download size={13} aria-hidden="true" />
                    Save image
                  </button>
                </div>
                <div className="mt-2.5 overflow-hidden rounded-[3px] border border-rule bg-[#050807]">
                  <img loading="lazy" decoding="async"
                    src={decodedImage.previewUrl}
                    alt="Decoded image preview"
                    className="mx-auto block max-h-64 w-auto max-w-full object-contain"
                  />
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule-soft px-4 py-2.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
              <span>{output.length.toLocaleString("en-US")} chars</span>
              <span>{totalBytes > 0 ? formatBytes(totalBytes) : "—"}</span>
            </div>
          </section>
        </div>

        {tab === "base64" && base64State.invalidUtf8 && (
          <Notice tone="warn">
            <p className="font-medium">The decoded bytes aren&apos;t valid UTF-8</p>
            <p className="mt-1 text-paper-dim">
              {decodedImage
                ? "This Base64 is an image. Use the preview above to check it and Save image to get the original bytes back."
                : "This looks like Base64 of a binary file such as a PDF or ZIP, so the text view shows replacement characters. Image payloads get a preview and Save image button; other binaries aren't downloadable here yet."}
            </p>
          </Notice>
        )}

        {error && <Notice tone="error">{error}</Notice>}

        <Notice tone="info">
          {tab === "base64" && (
            <>
              Base64 text is encoded as UTF-8 before conversion, so accents, emoji and non-Latin scripts survive the
              round trip. When decoding, whitespace is ignored and both standard and URL-safe alphabets are accepted.
              Paste Base64 or a Data URL of a PNG, JPEG, GIF, WebP, BMP, AVIF or SVG and a preview with a{" "}
              <span className="text-paper">Save image</span> button appears. Use the{" "}
              <span className="text-paper">File</span> tab to encode any file (images get a preview there too).
            </>
          )}
          {tab === "url" && (
            <>
              <span className="text-paper">Component</span> encodes every reserved character and is what you want for a
              single query value or path segment. <span className="text-paper">Full URL</span> leaves separators such as{" "}
              <code>/</code>, <code>?</code> and <code>&amp;</code> alone. Decoding is strict: a lone <code>%</code> is
              an error.
            </>
          )}
          {tab === "text" && textEncoding === "entities" && (
            <>
              <span className="text-paper">HTML entities</span>: &quot;special&quot; converts <code>&amp; &lt; &gt; &quot; &apos;</code>{" "}
              (the apostrophe becomes <code>&amp;#39;</code>); &quot;special + non-ASCII&quot; also turns accents, symbols and CJK
              into named references (© → <code>&amp;copy;</code>, → → <code>&amp;rarr;</code>) or decimal numbers; &quot;every
              character&quot; writes numeric references for everything. Decoding understands named, decimal and hex
              references and leaves unknown ones untouched.
            </>
          )}
          {tab === "text" && textEncoding !== "entities" && (
            <>
              <span className="text-paper">Hex, binary and decimal bytes</span> work on the UTF-8 bytes of the text (so
              &quot;é&quot; is two bytes, <code>c3 a9</code>). When decoding you can paste spaced groups such as{" "}
              <code>41 42 c3 a9</code>, <code>0x41 0x42</code>, or one continuous string like <code>4142c3a9</code>; a single
              byte width is required for continuous input.
            </>
          )}
          {tab === "file" && (
            <>
              A Data URL is <code>data:&lt;type&gt;;base64,…</code> and can be pasted straight into an{" "}
              <code>img src</code> or CSS <code>url()</code> for small assets. Everything happens in this tab — nothing
              is uploaded.
            </>
          )}
        </Notice>
      </div>
    </ToolFrame>
  );
}
