import { RefreshCw, X } from "lucide-react";

export default function UpdateToast({
  onReload,
  onDismiss,
}: {
  onReload: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-md items-center gap-3 rounded-[4px] border border-rule bg-ink-3 px-4 py-3 text-[13px] text-paper shadow-[0_24px_60px_-18px_rgba(0,0,0,0.95)] sm:left-auto sm:right-6 sm:mx-0"
    >
      <RefreshCw size={15} className="shrink-0 text-mint" aria-hidden="true" />
      <p className="flex-1">A fresh version of All For One Tool is ready.</p>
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
