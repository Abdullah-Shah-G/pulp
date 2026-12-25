import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Eye, Image as ImageIcon, LoaderCircle, MapPin, ScanSearch, ShieldCheck, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { decodeImage } from "../../lib/decode";
import {
  containerLabel,
  detectContainer,
  injectSampleExif,
  inspectMetadata,
  stripMetadata,
  type MetaEntry,
  type MetaGroup,
  type MetaReport,
} from "../../lib/exifMeta";
import { downloadBlob, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { ACCEPT_IMAGE_FILES, encodeCanvas } from "../../lib/imageOps";
import { createSamplePhoto } from "../../lib/sample";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("exif-meta")!;

const MAX_BYTES = 60 * 1024 * 1024;

const GROUP_ORDER: MetaGroup[] = ["GPS", "Camera", "Capture", "Dates", "Descriptive", "XMP", "Comment"];

const GROUP_LABELS: Record<MetaGroup, string> = {
  GPS: "Location",
  Camera: "Camera & lens",
  Capture: "Capture settings",
  Dates: "Dates",
  Descriptive: "Descriptive",
  XMP: "XMP",
  Comment: "Comments",
};

interface LoadedFile {
  name: string;
  size: number;
  container: MetaReport["container"];
  report: MetaReport;
  strippedBytes: Uint8Array | null;
  strippedCount: number;
  strippedName: string;
  mode: "lossless" | "reencode" | "unavailable";
  note: string | null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong while reading this file.";
}

function groupEntries(entries: MetaEntry[]): Array<{ group: MetaGroup; items: MetaEntry[] }> {
  return GROUP_ORDER.map((group) => ({ group, items: entries.filter((entry) => entry.group === group) })).filter(
    (section) => section.items.length > 0,
  );
}

function extensionFor(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export default function ExifTool() {
  const [loaded, setLoaded] = useState<LoadedFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedName, setSavedName] = useState<string | null>(null);

  const loadedRef = useRef<LoadedFile | null>(null);

  useEffect(
    () => () => {
      loadedRef.current = null;
    },
    [],
  );

  const loadFile = useCallback(async (file: Blob & { name?: string }) => {
    const run = startToolRun(meta.slug, "reading image metadata");
    setBusy(true);
    setError(null);
    setSavedName(null);
    try {
      if (file.size > MAX_BYTES) {
        throw new Error("This file is larger than 60 MB. Metadata is stripped in memory, so pick a smaller image.");
      }
      const name = file.name ?? "image";
      const buffer = await file.arrayBuffer();
      run.guard();
      const bytes = new Uint8Array(buffer);
      const container = detectContainer(bytes);
      const report = inspectMetadata(bytes);
      const strip = stripMetadata(bytes);
      run.guard();

      const extension = extensionFor(name) || (container === "jpeg" ? "jpg" : container === "png" ? "png" : container === "webp" ? "webp" : "bin");
      const stem = safeStem(name, "image");

      let next: LoadedFile;
      if (strip.stripped && container !== "unknown") {
        const after = inspectMetadata(strip.bytes);
        next = {
          name,
          size: file.size,
          container,
          report,
          strippedBytes: strip.bytes,
          strippedCount: after.count,
          strippedName: `${stem}-stripped.${extension}`,
          mode: "lossless",
          note: null,
        };
      } else {
        // Unknown container: fall back to re-encoding to PNG, which drops all metadata.
        let decoded: Awaited<ReturnType<typeof decodeImage>> | undefined;
        try {
          decoded = await decodeImage(file);
          run.guard();
          const canvas = document.createElement("canvas");
          canvas.width = decoded.width;
          canvas.height = decoded.height;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Canvas is not available in this browser.");
          ctx.drawImage(decoded.source, 0, 0);
          const blob = await encodeCanvas(canvas, "image/png", 1);
          run.guard();
          const output = new Uint8Array(await blob.arrayBuffer());
          canvas.width = 0;
          canvas.height = 0;
          next = {
            name,
            size: file.size,
            container,
            report,
            strippedBytes: output,
            strippedCount: inspectMetadata(output).count,
            strippedName: `${stem}-clean.png`,
            mode: "reencode",
            note: "This format can't be edited at the byte level here, so the clean copy is re-encoded to PNG. Pixels are kept, but the file is rewritten.",
          };
        } catch (caught) {
          if (isRunCancelled(caught)) throw caught;
          next = {
            name,
            size: file.size,
            container,
            report,
            strippedBytes: null,
            strippedCount: 0,
            strippedName: "",
            mode: "unavailable",
            note: "This file type can't be opened as an image here, so there is no clean copy to save. Convert it to JPEG, PNG or WebP and strip that copy.",
          };
        } finally {
          decoded?.release();
        }
      }

      loadedRef.current = next;
      setLoaded(next);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  }, []);

  const handleSample = useCallback(async () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "preparing a sample photo");
    setSampleBusy(true);
    try {
      const photo = await createSamplePhoto();
      run.guard();
      const bytes = new Uint8Array(await photo.arrayBuffer());
      const tagged = injectSampleExif(bytes);
      const copy = new Uint8Array(tagged.length);
      copy.set(tagged);
      const file = new File([copy], "allforone-sample-exif.jpg", { type: "image/jpeg", lastModified: Date.now() });
      run.finish();
      await loadFile(file);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  }, [loadFile, sampleBusy]);

  const chooseAnother = () => {
    loadedRef.current = null;
    setLoaded(null);
    setError(null);
    setSavedName(null);
  };

  const save = () => {
    if (!loaded?.strippedBytes || !loaded.strippedName) return;
    const copy = new Uint8Array(loaded.strippedBytes.length);
    copy.set(loaded.strippedBytes);
    const type = loaded.mode === "reencode" ? "image/png" : `image/${loaded.container === "jpeg" ? "jpeg" : loaded.container}`;
    downloadBlob(new Blob([copy], { type }), loaded.strippedName);
    setSavedName(loaded.strippedName);
  };

  const sections = loaded ? groupEntries(loaded.report.entries) : [];
  const savedBytes = loaded?.strippedBytes ? loaded.size - loaded.strippedBytes.length : 0;

  return (
    <ToolFrame meta={meta}>
      {!loaded ? (
        <div className="mx-auto max-w-2xl">
          <ToolDrop
            accept={ACCEPT_IMAGE_FILES}
            onFiles={(files) => {
              const file = files[0];
              if (file) void loadFile(file);
            }}
            title="Drop a photo to inspect its metadata"
            hint="JPEG · PNG · WebP · up to 60 MB · read on this device, never uploaded"
            onSample={() => void handleSample()}
            sampleLabel="Try it with a tagged sample photo"
            sampleBusy={sampleBusy}
          />
          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            {[
              ["JPEG", "EXIF · XMP · IPTC · comments"],
              ["PNG", "tEXt · iTXt · eXIf · tIME"],
              ["WebP", "EXIF · XMP"],
            ].map(([label, detail]) => (
              <p key={label} className="rounded-[3px] border border-rule bg-ink-2/50 px-3 py-2 font-mono text-[10.5px] uppercase tracking-[0.1em] text-mute">
                <span className="text-paper">{label}</span> · {detail}
              </p>
            ))}
          </div>
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            Shows camera, lens, exposure, dates and GPS coordinates — then strips them without re-encoding the image.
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
            <section className="panel overflow-hidden" aria-label="Embedded metadata">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                    <ScanSearch size={15} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-semibold text-paper" title={loaded.name}>
                      {loaded.name}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                      {containerLabel(loaded.container)} · {formatBytes(loaded.size)} · {loaded.report.count}{" "}
                      {loaded.report.count === 1 ? "entry" : "entries"} found
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost shrink-0 px-2.5 py-1.5"
                  onClick={chooseAnother}
                  aria-label="Choose a different file"
                  title="Choose a different file"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>

              {loaded.report.hasGps && loaded.report.gps && (
                <div
                  className="flex items-start gap-2.5 border-b border-amber/30 bg-amber/10 px-4 py-3 text-[12.5px] leading-relaxed text-paper-dim"
                  data-testid="exif-gps-warning"
                >
                  <MapPin size={15} className="mt-0.5 shrink-0 text-amber" aria-hidden="true" />
                  <p>
                    <span className="font-semibold text-paper">GPS coordinates are embedded:</span>{" "}
                    <span className="font-mono tabular-nums">
                      {loaded.report.gps.latitude.toFixed(5)}, {loaded.report.gps.longitude.toFixed(5)}
                    </span>
                    {loaded.report.gps.altitude !== null ? ` · ${Math.round(loaded.report.gps.altitude)} m` : ""}. Anyone with
                    the original file can see where it was taken.
                  </p>
                </div>
              )}

              {sections.length === 0 ? (
                <p className="px-4 py-8 text-center text-[13px] text-paper-dim">
                  No embedded EXIF, XMP, IPTC or text metadata was found in this file.
                </p>
              ) : (
                <div className="divide-y divide-rule-soft">
                  {sections.map((section) => (
                    <div key={section.group} className="px-4 py-3">
                      <p className="field-label">{GROUP_LABELS[section.group]}</p>
                      <dl className="mt-2 grid gap-x-5 gap-y-1.5 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
                        {section.items.map((entry, index) => (
                          <div key={`${entry.label}-${index}`} className="contents">
                            <dt className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-mute">{entry.label}</dt>
                            <dd className="break-words text-[13px] text-paper">{entry.value}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <Notice tone="info">
              <p className="font-medium">What was read</p>
              <p className="mt-1 text-paper-dim">
                EXIF (camera, exposure, dates, GPS), XMP packets, IPTC/Photoshop blocks, JPEG comments and PNG text/time
                chunks are all read directly from the file bytes. Nothing is decoded, uploaded or sent anywhere — this
                tab has no network access, so the data stays here.
              </p>
            </Notice>
          </div>

          <aside className="flex flex-col gap-4">
            <section className="panel p-4 sm:p-5" aria-label="Metadata remover">
              <div className="flex items-center gap-2">
                <ShieldCheck size={15} className="text-mint" aria-hidden="true" />
                <p className="field-label">Remove metadata</p>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <div className="rounded-[3px] border border-rule bg-ink-2/50 px-3 py-2.5">
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">Before</p>
                  <p className="mt-1 font-mono text-[15px] tabular-nums text-paper">{formatBytes(loaded.size)}</p>
                  <p className="mt-0.5 font-mono text-[10.5px] text-mute">
                    {loaded.report.count} {loaded.report.count === 1 ? "entry" : "entries"}
                  </p>
                </div>
                <div className="rounded-[3px] border border-rule bg-ink-2/50 px-3 py-2.5">
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">After</p>
                  <p className="mt-1 font-mono text-[15px] tabular-nums text-paper">
                    {loaded.strippedBytes ? formatBytes(loaded.strippedBytes.length) : "—"}
                  </p>
                  <p className="mt-0.5 font-mono text-[10.5px] text-mute">
                    {loaded.strippedBytes ? `${loaded.strippedCount} ${loaded.strippedCount === 1 ? "entry" : "entries"}` : "not available"}
                  </p>
                </div>
              </div>

              {loaded.mode === "lossless" && loaded.report.count > 0 && (
                <p className="mt-3 text-[12.5px] leading-relaxed text-paper-dim" data-testid="exif-saving">
                  Removes {formatBytes(Math.max(0, savedBytes))} of metadata segments. The compressed image data is copied
                  byte-for-byte — no re-encoding, no quality loss. ICC colour profiles are kept.
                </p>
              )}
              {loaded.mode === "lossless" && loaded.report.count === 0 && (
                <p className="mt-3 text-[12.5px] leading-relaxed text-paper-dim">
                  There&apos;s nothing embedded to remove, so the clean copy is identical to the original.
                </p>
              )}

              {loaded.note && (
                <Notice tone={loaded.mode === "unavailable" ? "warn" : "info"} className="mt-3">
                  {loaded.note}
                </Notice>
              )}

              <button
                type="button"
                className="btn btn-primary mt-3 w-full justify-center px-3 py-2.5 text-[13px]"
                onClick={save}
                disabled={!loaded.strippedBytes || busy}
                data-testid="exif-save"
              >
                {busy ? (
                  <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                ) : loaded.mode === "reencode" ? (
                  <ImageIcon size={15} aria-hidden="true" />
                ) : (
                  <Download size={15} aria-hidden="true" />
                )}
                {loaded.mode === "reencode" ? "Save clean PNG copy" : "Save stripped copy"}
              </button>

              {savedName && (
                <p className="mt-2 break-all text-center font-mono text-[10.5px] text-mint" data-testid="exif-saved">
                  Saved {savedName}
                </p>
              )}
              {error && (
                <Notice tone="error" className="mt-3">
                  {error}
                </Notice>
              )}
            </section>

            <Notice tone="warn">
              <p className="font-medium">Read the fine print</p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
                <li>
                  Lossless strip drops JPEG APP1/APP12/APP13/COM segments, PNG tEXt/iTXt/zTXt/eXIf/tIME chunks and WebP
                  EXIF/XMP chunks (clearing the VP8X flags).
                </li>
                <li>ICC colour profiles are kept so colours stay the same. XMP inside other containers or odd custom chunks may survive.</li>
                <li>Other formats (GIF, AVIF, HEIC, BMP…) are re-encoded to PNG, which keeps pixels but rewrites the file.</li>
                <li>Thumbnails embedded inside EXIF are removed with the EXIF block. Always check a copy of the saved file above.</li>
              </ul>
            </Notice>

            <div className="flex items-center justify-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-mute">
              <Eye size={12} aria-hidden="true" />
              Parsed and stripped on this device
            </div>
          </aside>
        </div>
      )}
    </ToolFrame>
  );
}
