import { TriangleAlert, X } from "lucide-react";
import type { Rejection } from "../hooks/usePressBench";

interface RejectionsNoticeProps {
  rejections: Rejection[];
  onDismiss: () => void;
}

export default function RejectionsNotice({ rejections, onDismiss }: RejectionsNoticeProps) {
  if (rejections.length === 0) return null;
  return (
    <div
      role="status"
      className="mt-5 flex items-start gap-3 rounded-[4px] border border-amber/40 bg-amber/10 px-4 py-3 text-[13px] text-paper"
    >
      <TriangleAlert size={16} className="mt-0.5 shrink-0 text-amber" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          Skipped {rejections.length} {rejections.length === 1 ? "file" : "files"}
        </p>
        <ul className="mt-1 space-y-0.5 text-paper-dim">
          {rejections.map((rejection, index) => (
            <li key={`${rejection.name}-${index}`}>
              <span className="break-all font-mono text-[12px]">{rejection.name}</span> — {rejection.reason}
            </li>
          ))}
        </ul>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        className="rounded-[2px] p-1 text-mute transition hover:text-paper"
        aria-label="Dismiss skipped files notice"
        title="Dismiss"
      >
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  );
}
