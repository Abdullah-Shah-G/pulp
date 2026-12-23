import { Link } from "react-router-dom";
import { ArrowLeft, Compass } from "lucide-react";
import { TOOLS } from "../tools/registry";

export default function NotFound({ message }: { message?: string }) {
  return (
    <div className="mx-auto flex max-w-[1400px] flex-col items-start px-5 pb-12 pt-16 md:px-8">
      <p className="eyebrow flex items-center gap-3">
        <span aria-hidden="true" className="h-px w-8 bg-flame" />
        404 · tool not found
      </p>
      <h1 className="mt-5 max-w-2xl font-display text-[clamp(2.4rem,5.5vw,4.5rem)] font-extrabold leading-[0.95] tracking-[-0.045em] text-paper">
        That shelf is <span className="text-flame">empty</span>.
      </h1>
      <p className="mt-5 max-w-xl text-[16px] leading-relaxed text-paper-dim">
        {message ?? "The page you were looking for doesn't exist — or it may have moved to another bench."}
      </p>
      <Link to="/" className="btn btn-primary mt-8">
        <ArrowLeft size={16} strokeWidth={2.3} aria-hidden="true" />
        Back to all tools
      </Link>
      <p className="mt-4 inline-flex items-center gap-2 font-mono text-[11px] text-mute">
        <Compass size={13} aria-hidden="true" />
        All {TOOLS.length} tools live on the home page.
      </p>
    </div>
  );
}
