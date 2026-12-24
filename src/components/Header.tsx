import { Link, useLocation } from "react-router-dom";
import { Grid2x2, Lock } from "lucide-react";
import InstallButton from "./InstallButton";
import LogoMark from "./LogoMark";

export default function Header() {
  const { pathname } = useLocation();
  const onHome = pathname === "/";
  return (
    <header className="sticky top-0 z-30 border-b border-rule-soft bg-ink/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1400px] items-center justify-between gap-2 px-4 sm:gap-3 sm:px-5 md:px-8">
        <Link
          to="/"
          className="flex min-w-0 items-center gap-2 rounded-[3px] text-left sm:gap-3"
          aria-label="All For One Tool — all tools"
        >
          <LogoMark size={30} />
          <span className="flex items-baseline gap-2.5">
            <span className="whitespace-nowrap font-display text-[clamp(15px,4.3vw,23px)] font-extrabold leading-none tracking-[-0.035em] text-paper">
              All For One Tool
            </span>
            <span className="hidden font-mono text-[10px] uppercase tracking-[0.18em] text-mute lg:inline">
              local toolbox
            </span>
          </span>
        </Link>

        <div className="flex shrink-0 items-center gap-2">
          {!onHome && (
            <Link to="/" className="btn btn-ghost px-2 sm:px-3">
              <Grid2x2 size={14} strokeWidth={2.2} className="hidden sm:block" aria-hidden="true" />
              <span>
                <span className="hidden sm:inline">All </span>tools
              </span>
            </Link>
          )}
          <span className="hidden items-center gap-1.5 rounded-full border border-rule px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-mint sm:inline-flex">
            <Lock size={11} strokeWidth={2.5} aria-hidden="true" />
            Local only
          </span>
          <InstallButton />
        </div>
      </div>
    </header>
  );
}
