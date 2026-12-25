import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, FileUp, X } from "lucide-react";
import { clearOfferedFiles, offerFilesToTool } from "../lib/fileHandoff";
import { detectFileKind, kindLabel, knownSlugs, routeFiles } from "../lib/fileRouter";
import { formatBytes } from "../lib/format";
import { TOOLS, getTool } from "../tools/registry";

function hasFilePayload(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes("Files");
}

/**
 * Global drop/paste router. Dropping files on the home page, an info page or
 * anywhere that isn't already a tool drop zone opens a small chooser with the
 * compatible on-device tools. The files stay in memory and are handed to the
 * chosen tool's own drop handler.
 */
export default function FileRouter() {
  const navigate = useNavigate();
  const [dragging, setDragging] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [pasted, setPasted] = useState(false);

  const availableSlugs = useMemo(() => TOOLS.map((tool) => tool.slug), []);

  useEffect(() => {
    let depth = 0;

    const onDragEnter = (event: DragEvent) => {
      if (event.defaultPrevented || !hasFilePayload(event)) return;
      event.preventDefault();
      depth += 1;
      setDragging(true);
    };
    const onDragOver = (event: DragEvent) => {
      if (event.defaultPrevented || !hasFilePayload(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const onDragLeave = (event: DragEvent) => {
      if (event.defaultPrevented || !hasFilePayload(event)) return;
      if (event.relatedTarget === null) {
        depth = 0;
        setDragging(false);
        return;
      }
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onDrop = (event: DragEvent) => {
      if (event.defaultPrevented || !hasFilePayload(event)) return;
      event.preventDefault();
      depth = 0;
      setDragging(false);
      const dropped = Array.from(event.dataTransfer?.files ?? []);
      if (dropped.length === 0) return;
      clearOfferedFiles();
      setPasted(false);
      setFiles(dropped);
    };
    const onPaste = (event: ClipboardEvent) => {
      if (event.defaultPrevented) return;
      const pastedFiles = Array.from(event.clipboardData?.files ?? []);
      if (pastedFiles.length === 0) return;
      event.preventDefault();
      clearOfferedFiles();
      setPasted(true);
      setFiles(pastedFiles);
    };

    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("paste", onPaste);
    };
  }, []);

  const close = useCallback(() => {
    setFiles([]);
    setPasted(false);
    clearOfferedFiles();
  }, []);

  useEffect(() => {
    if (files.length === 0) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [files.length, close]);

  const route = useMemo(() => routeFiles(files), [files]);
  const tools = useMemo(() => knownSlugs(route.slugs, availableSlugs), [route.slugs, availableSlugs]);

  const choose = (slug: string) => {
    const target = `/tools/${slug}`;
    close();
    offerFilesToTool(files, slug);
    navigate(target);
  };

  return (
    <>
      {dragging && files.length === 0 && (
        <div
          className="pointer-events-none fixed inset-0 z-40 grid place-items-center bg-ink/70 p-6 backdrop-blur-sm"
          aria-hidden="true"
        >
          <div className="flex flex-col items-center gap-3 rounded-[4px] border-2 border-dashed border-flame bg-ink-2 px-8 py-7 text-center">
            <FileUp size={26} className="text-flame" aria-hidden="true" />
            <p className="font-display text-[1.35rem] font-bold tracking-[-0.03em] text-paper">Drop to choose a tool</p>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-mute">
              Files stay in this tab and are never uploaded
            </p>
          </div>
        </div>
      )}

      {files.length > 0 && (
        <div
          className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-ink/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="file-router-title"
          data-file-router
          onClick={(event) => {
            if (event.target === event.currentTarget) close();
          }}
        >
          <section className="panel w-full max-w-2xl overflow-hidden">
            <div className="flex items-start justify-between gap-4 border-b border-rule-soft px-4 py-4 sm:px-5">
              <div className="min-w-0">
                <p className="field-label">{pasted ? "Pasted file" : "Dropped file"}</p>
                <h2
                  id="file-router-title"
                  className="mt-1 font-display text-[clamp(1.35rem,3vw,1.9rem)] font-extrabold leading-[1.05] tracking-[-0.03em] text-paper"
                >
                  Open with a local tool
                </h2>
                <p className="mt-1.5 text-[13px] leading-relaxed text-paper-dim">
                  Nothing has been uploaded or saved. Pick a tool and your file is passed straight into it.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost shrink-0 px-2.5 py-2"
                onClick={close}
                aria-label="Close file chooser"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div className="border-b border-rule-soft px-4 py-3 sm:px-5">
              <ul className="flex flex-col gap-1.5">
                {files.slice(0, 6).map((file, index) => {
                  const kind = detectFileKind(file);
                  return (
                    <li key={`${file.name}-${index}`} className="flex items-center justify-between gap-3 text-[12.5px]">
                      <span className="min-w-0 truncate font-medium text-paper">{file.name || "Pasted image"}</span>
                      <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                        {kindLabel(kind)} · {formatBytes(file.size)}
                      </span>
                    </li>
                  );
                })}
                {files.length > 6 && (
                  <li className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                    + {files.length - 6} more files
                  </li>
                )}
              </ul>
            </div>

            <div className="px-4 py-4 sm:px-5">
              {tools.length === 0 ? (
                <p className="text-[13px] leading-relaxed text-paper-dim">
                  No on-device tool handles this file type yet. Nothing left your device.
                </p>
              ) : (
                <div
                  className="grid gap-2.5 sm:grid-cols-2"
                  role="group"
                  aria-label="Compatible tools"
                >
                  {tools.map((slug) => {
                    const tool = getTool(slug);
                    if (!tool) return null;
                    const Icon = tool.icon;
                    return (
                      <button
                        key={slug}
                        type="button"
                        onClick={() => choose(slug)}
                        className="group flex items-start gap-3 rounded-[3px] border border-rule bg-ink-2/60 px-3 py-2.5 text-left transition hover:border-flame hover:bg-ink-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
                        data-router-tool={slug}
                      >
                        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                          <Icon size={15} aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px] font-semibold text-paper">{tool.title}</span>
                          <span className="mt-0.5 line-clamp-2 block text-[12px] leading-snug text-paper-dim">
                            {tool.tagline}
                          </span>
                        </span>
                        <ArrowRight
                          size={14}
                          className="mt-1 shrink-0 text-mute transition group-hover:translate-x-0.5 group-hover:text-flame"
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </div>
              )}
              {route.notes.length > 0 && (
                <ul className="mt-3 flex flex-col gap-1">
                  {route.notes.map((note) => (
                    <li key={note} className="text-[12px] leading-relaxed text-amber">
                      {note}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
