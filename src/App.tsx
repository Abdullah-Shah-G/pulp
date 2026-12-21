import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { Plus, RefreshCw, X } from "lucide-react";
import CompareDialog from "./components/CompareDialog";
import Console from "./components/Console";
import EmptyState from "./components/EmptyState";
import Footer from "./components/Footer";
import Header from "./components/Header";
import LogoMark from "./components/LogoMark";
import RejectionsNotice from "./components/RejectionsNotice";
import ResultCard from "./components/ResultCard";
import { usePressBench } from "./hooks/usePressBench";
import { registerPwa } from "./lib/pwa";
import { createSamplePhoto } from "./lib/sample";
import { ACCEPT_ATTRIBUTE } from "./lib/types";

function hasFilePayload(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes("Files");
}

function DragOverlay() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-ink/90 p-6 backdrop-blur-sm"
    >
      <div className="flex w-full max-w-xl flex-col items-center gap-4 rounded-[6px] border-2 border-dashed border-flame bg-ink-2 px-8 py-14 text-center">
        <LogoMark size={64} />
        <p className="font-display text-[clamp(2rem,5vw,3rem)] font-extrabold leading-none tracking-[-0.04em] text-paper">
          Release to press
        </p>
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-mute">
          JPEG · PNG · WebP — nothing leaves this device
        </p>
      </div>
    </div>
  );
}

function UpdateToast({ onReload, onDismiss }: { onReload: () => void; onDismiss: () => void }) {
  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-md items-center gap-3 rounded-[4px] border border-rule bg-ink-3 px-4 py-3 text-[13px] text-paper shadow-[0_24px_60px_-18px_rgba(0,0,0,0.95)] sm:left-auto sm:right-6 sm:mx-0"
    >
      <RefreshCw size={15} className="shrink-0 text-mint" aria-hidden="true" />
      <p className="flex-1">A fresh version of Pulp is ready.</p>
      <button type="button" className="btn btn-primary px-3 py-1.5 text-[12.5px]" onClick={onReload}>
        Reload
      </button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss update notice"
        title="Dismiss"
        className="rounded-[2px] p-1 text-mute transition hover:text-paper"
      >
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  );
}

export default function App() {
  const {
    items,
    settings,
    updateSettings,
    stats,
    addFiles,
    removeItem,
    clearAll,
    downloadItem,
    downloadAll,
    zipping,
    rejections,
    reportProblem,
    dismissRejections,
  } = usePressBench();

  const [compareId, setCompareId] = useState<string | null>(null);
  const [updateReady, setUpdateReady] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const openPicker = useCallback(() => {
    inputRef.current?.click();
  }, []);

  // Register the precache service worker in production; offer a reload when a
  // newer worker takes over.
  useEffect(() => registerPwa(() => setUpdateReady(true)), []);

  // Paste images straight from the clipboard.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files ?? []).filter((file) =>
        file.type.startsWith("image/"),
      );
      if (files.length === 0) return;
      event.preventDefault();
      addFiles(files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [addFiles]);

  // Drop files anywhere on the page.
  useEffect(() => {
    const onDragEnter = (event: DragEvent) => {
      if (!hasFilePayload(event)) return;
      event.preventDefault();
      dragDepthRef.current += 1;
      setDragging(true);
    };
    const onDragOver = (event: DragEvent) => {
      if (!hasFilePayload(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const onDragLeave = (event: DragEvent) => {
      if (!hasFilePayload(event)) return;
      if (event.relatedTarget === null) {
        dragDepthRef.current = 0;
        setDragging(false);
        return;
      }
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setDragging(false);
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFilePayload(event)) return;
      event.preventDefault();
      dragDepthRef.current = 0;
      setDragging(false);
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length > 0) addFiles(files);
    };

    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [addFiles]);

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (files.length > 0) addFiles(files);
  };

  const handleSample = async () => {
    if (sampleBusy) return;
    setSampleBusy(true);
    try {
      const file = await createSamplePhoto();
      addFiles([file]);
    } catch (error) {
      console.error("Pulp: could not render the sample photo", error);
      reportProblem(
        "Sample photo",
        "Couldn't be rendered in this browser — try choosing a photo instead.",
      );
    } finally {
      setSampleBusy(false);
    }
  };

  const compareItem = compareId ? (items.find((item) => item.id === compareId) ?? null) : null;

  return (
    <div className="flex min-h-dvh flex-col">
      <Header onHome={() => window.scrollTo({ top: 0, behavior: "smooth" })} />

      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT_ATTRIBUTE}
        className="hidden"
        onChange={handleInputChange}
        aria-hidden="true"
        tabIndex={-1}
      />

      <main className="flex-1">
        {items.length === 0 ? (
          <EmptyState
            onPick={openPicker}
            onSample={() => {
              void handleSample();
            }}
            sampleBusy={sampleBusy}
            rejections={rejections}
            onDismissRejections={dismissRejections}
          />
        ) : (
          <div className="mx-auto max-w-[1400px] px-5 pb-6 pt-7 md:px-8 md:pt-9">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="eyebrow">Contact sheet</p>
                <h1 className="mt-1.5 font-display text-[clamp(2rem,4vw,2.9rem)] font-extrabold leading-none tracking-[-0.04em] text-paper">
                  The tray
                  <span className="ml-2.5 align-middle font-mono text-[11px] font-normal uppercase tracking-[0.16em] text-mute">
                    {items.length} {items.length === 1 ? "photo" : "photos"}
                  </span>
                </h1>
              </div>
              <button type="button" className="btn btn-secondary" onClick={openPicker}>
                <Plus size={15} strokeWidth={2.4} aria-hidden="true" />
                Add photos
              </button>
            </div>

            <Console
              settings={settings}
              onChange={updateSettings}
              stats={stats}
              zipping={zipping}
              onDownloadAll={() => {
                void downloadAll();
              }}
              onClear={clearAll}
            />

            <RejectionsNotice rejections={rejections} onDismiss={dismissRejections} />

            <div className="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {items.map((item) => (
                <ResultCard
                  key={item.id}
                  item={item}
                  onCompare={setCompareId}
                  onRemove={removeItem}
                  onDownload={downloadItem}
                />
              ))}
            </div>

            <p className="mt-6 font-mono text-[11px] leading-relaxed text-mute">
              Drop more photos anywhere on this page · or paste with Ctrl/⌘ V
            </p>
          </div>
        )}
      </main>

      <Footer />

      <CompareDialog
        item={compareItem}
        onClose={() => setCompareId(null)}
        onDownload={downloadItem}
      />

      {dragging && <DragOverlay />}
      {updateReady && (
        <UpdateToast
          onReload={() => window.location.reload()}
          onDismiss={() => setUpdateReady(false)}
        />
      )}
    </div>
  );
}
