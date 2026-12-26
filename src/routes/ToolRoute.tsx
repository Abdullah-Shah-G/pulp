import {
  Component,
  Suspense,
  createElement,
  lazy,
  useEffect,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
} from "react";
import { Link, useParams } from "react-router-dom";
import { LoaderCircle, WifiOff } from "lucide-react";
import NotFound from "../components/NotFound";
import { ToolSlugContext } from "../lib/fileHandoff";
import { recordRecent } from "../lib/recent";
import { cancelToolRuns, clearClosureSummary } from "../lib/toolRuntime";
import { TOOLS, getTool, type ToolMeta } from "../tools/registry";

// Create one lazy wrapper per tool at module load so components are stable
// across renders and the tool chunks are only fetched when first rendered.
const LAZY_TOOLS = new Map<string, LazyExoticComponent<ComponentType>>(
  TOOLS.map((tool) => [tool.slug, lazy(tool.load)]),
);

function ToolLoading({ meta }: { meta: ToolMeta }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="mx-auto flex max-w-[1400px] flex-col items-center justify-center px-5 py-24 text-center md:px-8"
    >
      <LoaderCircle size={26} className="animate-spin text-flame" aria-hidden="true" />
      <p className="mt-4 font-display text-[22px] font-bold tracking-[-0.02em] text-paper">
        Loading {meta.title}…
      </p>
      <p className="mt-2 max-w-sm font-mono text-[11px] leading-relaxed text-mute">
        First visit downloads this tool&apos;s code once. After that it stays cached and works offline.
      </p>
    </div>
  );
}

function ToolLoadError({ meta }: { meta: ToolMeta }) {
  return (
    <div className="mx-auto flex max-w-[1400px] flex-col items-center justify-center px-5 py-24 text-center md:px-8">
      <span className="grid h-12 w-12 place-items-center rounded-full border border-rule bg-ink-2 text-flame">
        <WifiOff size={20} aria-hidden="true" />
      </span>
      <p className="mt-4 font-display text-[22px] font-bold tracking-[-0.02em] text-paper">
        {meta.title} isn&apos;t on this device yet
      </p>
      <p className="mt-2 max-w-md text-[13.5px] leading-relaxed text-paper-dim">
        Each tool downloads its own code the first time you open it, so the home page stays light. Connect to the
        internet once and open {meta.title} to cache it — after that it works offline like the rest of All For One.
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <button type="button" className="btn btn-primary px-4 py-2" onClick={() => window.location.reload()}>
          Try again
        </button>
        <Link to="/" className="btn btn-secondary px-4 py-2">
          All tools
        </Link>
      </div>
    </div>
  );
}

interface BoundaryProps {
  meta: ToolMeta;
  children: ReactNode;
}

/** Catches a failed lazy chunk (typically an uncached tool while offline). */
class ToolLoadBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) return <ToolLoadError meta={this.props.meta} />;
    return this.props.children;
  }
}

/** Resolves /tools/:slug to a lazily loaded tool component. */
export default function ToolRoute() {
  const { slug } = useParams();
  const meta = getTool(slug);

  useEffect(() => {
    // Entering (or switching to) a tool discards any earlier closure summary.
    clearClosureSummary();
    if (!meta) return;
    recordRecent(meta.slug);
    return () => {
      // Leaving a tool cancels its running work and records what was stopped;
      // Home picks that summary up and tells the visitor.
      cancelToolRuns(meta.slug);
    };
  }, [meta]);

  const Component = meta ? LAZY_TOOLS.get(meta.slug) : undefined;

  if (!meta || !Component) {
    return <NotFound message={slug ? `There is no tool called “${slug}”.` : undefined} />;
  }

  return (
    <ToolSlugContext.Provider value={meta.slug}>
      <ToolLoadBoundary key={meta.slug} meta={meta}>
        <Suspense fallback={<ToolLoading meta={meta} />}>{createElement(Component, { key: meta.slug })}</Suspense>
      </ToolLoadBoundary>
    </ToolSlugContext.Provider>
  );
}
