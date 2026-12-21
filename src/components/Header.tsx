import { Lock } from "lucide-react";
import InstallButton from "./InstallButton";
import LogoMark from "./LogoMark";

export default function Header({ onHome }: { onHome: () => void }) {
  return (
    <header className="sticky top-0 z-30 border-b border-rule-soft bg-ink/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1400px] items-center justify-between gap-3 px-5 md:px-8">
        <button
          type="button"
          onClick={onHome}
          className="flex items-center gap-3 rounded-[3px] text-left"
          aria-label="Pulp — back to top"
        >
          <LogoMark size={30} />
          <span className="flex items-baseline gap-2">
            <span className="font-display text-[23px] font-extrabold leading-none tracking-[-0.035em] text-paper">
              Pulp
            </span>
            <span className="hidden font-mono text-[10px] uppercase tracking-[0.18em] text-mute sm:inline">
              image press
            </span>
          </span>
        </button>

        <div className="flex items-center gap-2">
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
