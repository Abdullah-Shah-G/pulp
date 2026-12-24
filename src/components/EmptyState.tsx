import { Images, LoaderCircle, Sparkles } from "lucide-react";
import type { Rejection } from "../hooks/usePressBench";
import RejectionsNotice from "./RejectionsNotice";

interface EmptyStateProps {
  onPick: () => void;
  onSample: () => void;
  sampleBusy: boolean;
  rejections: Rejection[];
  onDismissRejections: () => void;
}

const SPECS = ["JPEG · PNG · WebP", "Up to 60 MB each", "Works offline"];

export default function EmptyState({
  onPick,
  onSample,
  sampleBusy,
  rejections,
  onDismissRejections,
}: EmptyStateProps) {
  return (
    <section className="relative">
      <div className="mx-auto grid max-w-[1400px] items-center gap-10 px-5 pb-12 pt-12 md:px-8 lg:grid-cols-[minmax(0,1.04fr)_minmax(0,0.96fr)] lg:gap-14 lg:pb-20 lg:pt-20">
        <div>
          <p className="eyebrow flex items-center gap-3">
            <span aria-hidden="true" className="h-px w-8 bg-flame" />
            Image press · runs on your device
          </p>
          <h1 className="mt-5 font-display text-[clamp(3rem,6.6vw,5.75rem)] font-extrabold leading-[0.9] tracking-[-0.048em] text-paper">
            Heavy photos,
            <br />
            <span className="text-flame">light</span> files.
          </h1>
          <p className="mt-6 max-w-xl text-[17px] leading-relaxed text-paper-dim">
            Drop a pile of JPEGs, PNGs or WebPs. All For One Tool presses them down right inside your browser — no
            uploads, no queue, no account. Close the tab and your photos never went anywhere.
          </p>

          <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2.5">
            {SPECS.map((spec) => (
              <li
                key={spec}
                className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-paper-dim"
              >
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-mint" />
                {spec}
              </li>
            ))}
          </ul>

          <div className="mt-9 flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-primary" onClick={onPick}>
              <Images size={17} strokeWidth={2.2} aria-hidden="true" />
              Choose photos
            </button>
            <button type="button" className="btn btn-secondary" onClick={onSample} disabled={sampleBusy}>
              {sampleBusy ? (
                <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles size={16} strokeWidth={2.2} aria-hidden="true" />
              )}
              {sampleBusy ? "Rendering a sample…" : "Press a sample photo"}
            </button>
          </div>
          <p className="mt-5 font-mono text-[11px] leading-relaxed text-mute">
            Or drop files anywhere on this page · paste with Ctrl/⌘ V
          </p>

          <RejectionsNotice rejections={rejections} onDismiss={onDismissRejections} />
        </div>

        <button
          type="button"
          onClick={onPick}
          className="press-bed"
          aria-label="Drop photos here, or click to choose files"
        >
          <span className="corner corner-tl" aria-hidden="true" />
          <span className="corner corner-tr" aria-hidden="true" />
          <span className="corner corner-bl" aria-hidden="true" />
          <span className="corner corner-br" aria-hidden="true" />

          <div className="relative z-10">
            <svg width="176" height="176" viewBox="0 0 200 200" aria-hidden="true" className="mx-auto">
              <circle
                cx="100"
                cy="100"
                r="93"
                fill="none"
                stroke="#ff5a36"
                strokeOpacity="0.45"
                strokeWidth="2"
                strokeDasharray="3 7"
                className="press-ripple"
              />
              <rect x="26" y="26" width="148" height="148" rx="26" fill="none" stroke="#ff5a36" strokeWidth="20" />
              <rect x="68" y="68" width="64" height="64" rx="12" fill="#f4f1e6" />
              <circle cx="100" cy="100" r="11" fill="#6ee7c8" />
            </svg>
          </div>

          <div className="relative z-10">
            <p className="font-display text-[clamp(1.65rem,3vw,2.15rem)] font-bold leading-none tracking-[-0.035em] text-paper">
              Drop photos here
            </p>
            <p className="mt-2.5 font-mono text-[11px] uppercase tracking-[0.16em] text-mute">
              or click to browse
            </p>
          </div>

          <p className="relative z-10 inline-flex items-center gap-2 rounded-full border border-rule bg-ink/70 px-3.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-paper-dim">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-mint" />
            Nothing leaves this tab
          </p>
        </button>
      </div>
    </section>
  );
}
