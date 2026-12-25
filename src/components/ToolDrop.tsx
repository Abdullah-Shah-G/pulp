import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type ReactNode } from "react";
import { LoaderCircle, Sparkles, Upload } from "lucide-react";
import { takeOfferedFiles, useToolSlug } from "../lib/fileHandoff";

interface ToolDropProps {
  accept: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  title: string;
  hint: string;
  icon?: ReactNode;
  compact?: boolean;
  disabled?: boolean;
  onSample?: () => void;
  sampleLabel?: string;
  sampleBusy?: boolean;
}

/**
 * Reusable drop zone: click to browse, drag files over it, or try a locally
 * generated sample. Files never leave the browser.
 */
export default function ToolDrop({
  accept,
  multiple = false,
  onFiles,
  title,
  hint,
  icon,
  compact = false,
  disabled = false,
  onSample,
  sampleLabel = "Try a sample",
  sampleBusy = false,
}: ToolDropProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const toolSlug = useToolSlug();

  // Pick up files routed here by the global drop/paste chooser (in memory only).
  useEffect(() => {
    if (disabled) return;
    const offered = takeOfferedFiles(toolSlug);
    if (offered && offered.length > 0) onFiles(offered);
  }, [disabled, onFiles, toolSlug]);

  const openPicker = () => {
    if (disabled) return;
    inputRef.current?.click();
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (files.length > 0) onFiles(files);
  };

  const handleDragOver = (event: DragEvent<HTMLButtonElement>) => {
    if (disabled) return;
    event.preventDefault();
    setDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLButtonElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setDragging(false);
    if (disabled) return;
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length > 0) onFiles(files);
  };

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        onChange={handleChange}
        aria-hidden="true"
        tabIndex={-1}
      />
      <button
        type="button"
        className={`dropzone ${compact ? "dropzone-compact" : ""}`}
        data-dragging={dragging ? "true" : "false"}
        onClick={openPicker}
        onDragOver={handleDragOver}
        onDragEnter={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        disabled={disabled}
        aria-label={`${title} — click to choose a file${multiple ? "s" : ""} or drop here`}
      >
        <span className="grid h-11 w-11 place-items-center rounded-full border border-rule bg-ink text-flame">
          {icon ?? <Upload size={18} strokeWidth={2.2} aria-hidden="true" />}
        </span>
        <span className="font-display text-[clamp(1.25rem,2.2vw,1.6rem)] font-bold leading-tight tracking-[-0.03em] text-paper">
          {title}
        </span>
        <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-mute">{hint}</span>
      </button>

      {onSample && (
        <div className="mt-3 flex justify-center">
          <button
            type="button"
            className="btn btn-secondary px-3.5 py-2 text-[13px]"
            onClick={onSample}
            disabled={sampleBusy || disabled}
          >
            {sampleBusy ? (
              <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles size={14} strokeWidth={2.2} aria-hidden="true" />
            )}
            {sampleBusy ? "Preparing a sample…" : sampleLabel}
          </button>
        </div>
      )}
    </div>
  );
}
