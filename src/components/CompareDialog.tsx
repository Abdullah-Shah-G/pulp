import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Download, X } from "lucide-react";
import type { PressItem, PressResult } from "../hooks/usePressBench";
import { formatBytes, savingsPercent } from "../lib/format";

interface CompareDialogProps {
  item: PressItem | null;
  onClose: () => void;
  onDownload: (item: PressItem) => void;
}

const MIME_LABELS: Record<string, string> = {
  "image/jpeg": "JPEG",
  "image/png": "PNG",
  "image/webp": "WebP",
};

function Stat({
  term,
  value,
  detail,
  valueClass = "text-paper",
}: {
  term: string;
  value: string;
  detail: string;
  valueClass?: string;
}) {
  return (
    <div className="bg-ink-2 px-4 py-3.5">
      <dt className="field-label">{term}</dt>
      <dd
        className={`mt-1.5 font-display text-[24px] font-extrabold leading-none tracking-[-0.03em] tabular-nums ${valueClass}`}
      >
        {value}
      </dd>
      <dd className="mt-1.5 font-mono text-[11px] leading-snug text-mute">{detail}</dd>
    </div>
  );
}

function CompareBody({
  item,
  result,
  onClose,
  onDownload,
}: {
  item: PressItem;
  result: PressResult;
  onClose: () => void;
  onDownload: (item: PressItem) => void;
}) {
  const [position, setPosition] = useState(50);
  const stageRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const saved = savingsPercent(item.size, result.size);
  const grew = result.size > item.size;
  const beforeMime = MIME_LABELS[item.type] ?? "Image";
  const afterMime = MIME_LABELS[result.mime] ?? "Image";
  const lostQuality = result.mime === "image/png";
  const passes =
    result.attempts > 1
      ? `Best of ${result.attempts} binary-search passes`
      : "Single encode pass";

  const updateFromClientX = (clientX: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const next = Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100));
    setPosition(Math.round(next * 10) / 10);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    draggingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    updateFromClientX(event.clientX);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateFromClientX(event.clientX);
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    draggingRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  return (
    <>
      <div className="flex items-start justify-between gap-4 px-5 pb-4 pt-5 sm:px-6">
        <div className="min-w-0">
          <p className="eyebrow">Before / after</p>
          <h2
            id="compare-title"
            className="mt-1.5 truncate font-display text-[clamp(1.35rem,2.6vw,1.9rem)] font-bold leading-tight tracking-[-0.03em] text-paper"
            title={item.name}
          >
            {item.name}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close compare view"
          title="Close"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-rule text-paper-dim transition hover:border-paper hover:text-paper"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="px-5 pb-5 sm:px-6">
        <div
          ref={stageRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          className="relative h-[50vh] max-h-[580px] min-h-[240px] w-full cursor-ew-resize touch-none select-none overflow-hidden rounded-[4px] border border-rule bg-[#050807]"
        >
          <img
            src={item.originalUrl}
            alt={`Original photo: ${item.name}`}
            className="pointer-events-none absolute inset-0 h-full w-full object-contain"
            draggable={false}
          />
          <div
            className="pointer-events-none absolute inset-0"
            style={{ clipPath: `inset(0 0 0 ${position}%)` }}
          >
            <img
              src={result.url}
              alt="Pressed photo"
              className="absolute inset-0 h-full w-full object-contain"
              draggable={false}
            />
          </div>

          <div
            className="pointer-events-none absolute inset-y-0 z-10 w-0.5 -translate-x-1/2 bg-paper/90 shadow-[0_0_0_1px_rgba(12,16,15,0.35)]"
            style={{ left: `${position}%` }}
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute top-1/2 z-10 grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-ink bg-paper text-ink shadow-[0_8px_22px_rgba(0,0,0,0.45)]"
            style={{ left: `${position}%` }}
            aria-hidden="true"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m9 7-5 5 5 5" />
              <path d="m15 7 5 5-5 5" />
            </svg>
          </div>

          <span className="tag tag-dark pointer-events-none absolute left-3 top-3 z-10">
            Original · {formatBytes(item.size)}
          </span>
          <span className="tag tag-mint pointer-events-none absolute right-3 top-3 z-10">
            All For One Tool · {formatBytes(result.size)}
          </span>
        </div>

        <div className="mt-3 flex items-center gap-4">
          <span className="hidden font-mono text-[10px] uppercase tracking-[0.14em] text-mute sm:inline">
            Drag the divider
          </span>
          <input
            type="range"
            min={0}
            max={100}
            step={0.5}
            value={position}
            onChange={(event) => setPosition(Number(event.target.value))}
            aria-label="Reveal the pressed photo from the right"
            className="range flex-1"
          />
          <span className="w-12 text-right font-mono text-[11px] tabular-nums text-paper-dim">
            {Math.round(position)}%
          </span>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-[4px] border border-rule bg-rule md:grid-cols-4">
          <Stat
            term="Before"
            value={formatBytes(item.size)}
            detail={`${result.sourceWidth} × ${result.sourceHeight} px · ${beforeMime}`}
          />
          <Stat
            term="After"
            value={formatBytes(result.size)}
            detail={`${result.width} × ${result.height} px · ${afterMime}`}
            valueClass="text-mint"
          />
          <Stat
            term={grew ? "Grew" : "Saved"}
            value={grew ? `+${Math.max(1, Math.abs(saved))}%` : `${saved}%`}
            detail={`${formatBytes(Math.abs(result.size - item.size))} ${grew ? "larger" : "smaller"} than the original`}
            valueClass={grew ? "text-amber" : "text-flame"}
          />
          <Stat
            term="Encoding"
            value={lostQuality ? "Lossless" : `Quality ${Math.round(result.quality * 100)}`}
            detail={item.missedTarget ? `Target missed · ${passes}` : passes}
          />
        </dl>
      </div>

      <div className="flex flex-col gap-3 border-t border-rule-soft px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p className="min-w-0 font-mono text-[11px] leading-relaxed text-mute">
          <span className="uppercase tracking-[0.14em]">Saves as </span>
          <span className="break-all text-paper-dim">{result.fileName}</span>
        </p>
        <button
          type="button"
          className="btn btn-primary flex-1 sm:flex-none"
          onClick={() => onDownload(item)}
        >
          <Download size={15} strokeWidth={2.3} aria-hidden="true" />
          Save photo
        </button>
      </div>
    </>
  );
}

export default function CompareDialog({ item, onClose, onDownload }: CompareDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const ready = item !== null && item.result !== undefined;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (ready && !dialog.open) dialog.showModal();
    else if (!ready && dialog.open) dialog.close();
  }, [ready]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="compare-title"
      className="m-auto w-[min(1120px,calc(100vw-1rem))] max-w-none overflow-y-auto overscroll-contain rounded-[6px] border border-rule bg-ink-2 p-0 text-paper shadow-[0_40px_120px_-30px_rgba(0,0,0,0.95)] sm:w-[min(1120px,calc(100vw-2rem))]"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
    >
      {ready && item?.result ? (
        <CompareBody
          key={item.id}
          item={item}
          result={item.result}
          onClose={onClose}
          onDownload={onDownload}
        />
      ) : null}
    </dialog>
  );
}
