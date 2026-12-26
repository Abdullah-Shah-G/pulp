import { Download, LoaderCircle, ScanEye, TriangleAlert, X } from "lucide-react";
import type { PressItem } from "../hooks/usePressBench";
import { formatBytes, savingsPercent } from "../lib/format";

interface ResultCardProps {
  item: PressItem;
  onCompare: (id: string) => void;
  onRemove: (id: string) => void;
  onDownload: (item: PressItem) => void;
}

const MIME_LABELS: Record<string, string> = {
  "image/jpeg": "JPEG",
  "image/png": "PNG",
  "image/webp": "WebP",
};

function formatLabel(mime: string): string {
  return MIME_LABELS[mime] ?? "Image";
}

function SqueezeBar({ ratio, grew, saved }: { ratio: number; grew: boolean; saved: boolean }) {
  const width = Math.max(3, Math.min(100, ratio * 100));
  const tone = grew ? "bg-[#c2761a]" : saved ? "bg-flame" : "bg-ink/35";
  return (
    <div className="mt-2.5 h-[6px] w-full overflow-hidden rounded-full bg-ink/12" aria-hidden="true">
      <div className={`h-full rounded-full ${tone}`} style={{ width: `${width}%` }} />
    </div>
  );
}

export default function ResultCard({ item, onCompare, onRemove, onDownload }: ResultCardProps) {
  const result = item.result;
  const working = item.status === "queued" || item.status === "pressing";
  const saved = result ? savingsPercent(item.size, result.size) : 0;
  const grew = result ? result.size > item.size : false;
  const savedSomething = saved > 0;
  const stamp = grew ? `+${Math.max(1, Math.abs(saved))}%` : saved > 0 ? `−${saved}%` : "0%";
  const mime = result?.mime ?? item.type;

  return (
    <article className="group overflow-hidden rounded-[4px] bg-paper text-ink shadow-[0_1px_0_rgba(0,0,0,0.45),0_22px_44px_-26px_rgba(0,0,0,0.9)]">
      <div className="relative aspect-[4/3] overflow-hidden bg-[#070a09]">
        {result ? (
          <img loading="lazy" decoding="async"
            src={result.url}
            alt={`${item.name} after pressing`}
            className="h-full w-full object-cover"
            draggable={false}
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2.5 px-4 text-center">
            {item.status === "error" ? (
              <>
                <TriangleAlert size={24} className="text-amber" aria-hidden="true" />
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-mute">
                  Couldn't press this one
                </p>
              </>
            ) : (
              <>
                <LoaderCircle size={24} className="animate-spin text-flame" aria-hidden="true" />
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-mute">
                  {item.status === "queued" ? "Queued…" : "Pressing…"}
                </p>
              </>
            )}
          </div>
        )}

        {result && working && (
          <div className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center bg-ink/45">
            <span className="tag tag-paper">
              <LoaderCircle size={11} className="animate-spin" aria-hidden="true" />
              Re-pressing
            </span>
          </div>
        )}

        <div className="pointer-events-none absolute left-3 top-3 z-[15] flex max-w-[calc(100%-4.5rem)] flex-wrap items-center gap-2">
          {result && !working && (
            <span className={grew ? "tag tag-amber" : "tag tag-flame"}>{stamp}</span>
          )}
          {item.status === "error" && (
            <span className="tag tag-amber">
              <TriangleAlert size={11} aria-hidden="true" />
              Failed
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => onRemove(item.id)}
          aria-label={`Remove ${item.name}`}
          title="Remove"
          className="absolute right-3 top-3 z-20 grid h-8 w-8 place-items-center rounded-full bg-ink/75 text-paper backdrop-blur transition hover:bg-flame hover:text-ink focus-visible:bg-flame focus-visible:text-ink sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
        >
          <X size={15} strokeWidth={2.4} aria-hidden="true" />
        </button>

        {result && (
          <button
            type="button"
            onClick={() => onCompare(item.id)}
            disabled={working}
            aria-label={`Compare before and after for ${item.name}`}
            className="absolute inset-0 z-10 flex items-center justify-center bg-ink/0 text-transparent transition hover:bg-ink/40 hover:text-paper focus-visible:bg-ink/40 focus-visible:text-paper disabled:cursor-wait disabled:hover:bg-transparent disabled:hover:text-transparent"
          >
            <span className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.16em]">
              <ScanEye size={14} aria-hidden="true" />
              Compare
            </span>
          </button>
        )}
      </div>

      <div className="px-4 pb-4 pt-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-[14px] font-semibold leading-tight text-ink" title={item.name}>
              {item.name}
            </h3>
            <p className="mt-1 truncate font-mono text-[11px] text-ink/60">
              {result
                ? result.width === result.sourceWidth && result.height === result.sourceHeight
                  ? `${result.width} × ${result.height} px`
                  : `${result.sourceWidth} × ${result.sourceHeight} → ${result.width} × ${result.height} px`
                : item.status === "error"
                  ? "Not pressed"
                  : "Reading photo…"}
            </p>
          </div>
          <span className="shrink-0 rounded-[2px] border border-ink/25 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-ink/75">
            {formatLabel(mime)}
          </span>
        </div>

        <div className="mt-3 flex items-baseline justify-between gap-3 font-mono tabular-nums">
          <span className="text-[16px] font-medium leading-none text-ink">
            {result && !working ? formatBytes(result.size) : "—"}
          </span>
          <span className="text-[11px] leading-none text-ink/60">
            {result ? `was ${formatBytes(item.size)}` : formatBytes(item.size)}
          </span>
        </div>

        {result && <SqueezeBar ratio={result.size / item.size} grew={grew} saved={savedSomething} />}

        {item.error && <p className="mt-2.5 text-[12px] leading-snug text-[#9c240b]">{item.error}</p>}
        {result && item.missedTarget && !working && (
          <p className="mt-2.5 flex items-start gap-1.5 text-[11.5px] leading-snug text-[#7d4700]">
            <TriangleAlert size={13} className="mt-px shrink-0" aria-hidden="true" />
            Couldn't reach the target size — this is the smallest it got.
          </p>
        )}

        <div className="mt-3.5 flex items-center gap-2">
          <button
            type="button"
            className="card-btn card-btn-primary flex-1"
            onClick={() => onDownload(item)}
            disabled={!result || working}
          >
            <Download size={13} strokeWidth={2.4} aria-hidden="true" />
            Save
          </button>
          <button
            type="button"
            className="card-btn flex-1"
            onClick={() => onCompare(item.id)}
            disabled={!result || working}
          >
            <ScanEye size={13} strokeWidth={2.2} aria-hidden="true" />
            Compare
          </button>
        </div>
      </div>
    </article>
  );
}
