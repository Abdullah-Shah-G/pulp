import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Lock } from "lucide-react";
import { getCategory, type ToolMeta } from "../tools/registry";

interface ToolFrameProps {
  meta: ToolMeta;
  children: ReactNode;
}

/** Shared page chrome for every tool: breadcrumb, title block and privacy chip. */
export default function ToolFrame({ meta, children }: ToolFrameProps) {
  const category = getCategory(meta.category);
  const Icon = meta.icon;
  const CategoryIcon = category.icon;
  return (
    <div className="mx-auto max-w-[1400px] px-5 pb-10 pt-7 md:px-8 md:pt-9">
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-mute"
      >
        <Link to="/" className="transition hover:text-paper">
          Tools
        </Link>
        <ChevronRight size={11} aria-hidden="true" />
        <span className="inline-flex items-center gap-1.5">
          <CategoryIcon size={11} aria-hidden="true" />
          {category.label}
        </span>
      </nav>

      <header className="mt-5 flex flex-col gap-4 border-b border-rule-soft pb-6 md:flex-row md:items-end md:justify-between">
        <div className="flex items-start gap-4">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[4px] border border-rule bg-ink-2 text-flame md:h-12 md:w-12">
            <Icon size={22} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h1 className="font-display text-[clamp(1.95rem,4vw,3rem)] font-extrabold leading-[0.95] tracking-[-0.04em] text-paper">
              {meta.title}
            </h1>
            <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-paper-dim">{meta.tagline}</p>
          </div>
        </div>
        <p className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border border-rule px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-mint md:self-auto">
          <Lock size={11} strokeWidth={2.5} aria-hidden="true" />
          Runs on your device
        </p>
      </header>

      <div className="mt-7">{children}</div>
    </div>
  );
}
