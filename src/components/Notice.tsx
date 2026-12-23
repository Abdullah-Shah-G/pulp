import type { ReactNode } from "react";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";

type Tone = "info" | "warn" | "error" | "success";

interface NoticeProps {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}

const STYLES: Record<Tone, { box: string; icon: string }> = {
  info: { box: "border-rule bg-ink-2/70 text-paper-dim", icon: "text-mint" },
  warn: { box: "border-amber/40 bg-amber/10 text-paper", icon: "text-amber" },
  error: { box: "border-flame/45 bg-flame/10 text-paper", icon: "text-flame" },
  success: { box: "border-mint/35 bg-mint/10 text-paper", icon: "text-mint" },
};

const ICONS: Record<Tone, typeof Info> = {
  info: Info,
  warn: TriangleAlert,
  error: CircleAlert,
  success: CircleCheck,
};

export default function Notice({ tone = "info", children, className = "" }: NoticeProps) {
  const Icon = ICONS[tone];
  return (
    <div
      role={tone === "error" || tone === "warn" ? "alert" : "status"}
      className={`flex items-start gap-3 rounded-[4px] border px-4 py-3 text-[13px] leading-relaxed ${STYLES[tone].box} ${className}`}
    >
      <Icon size={16} className={`mt-0.5 shrink-0 ${STYLES[tone].icon}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
