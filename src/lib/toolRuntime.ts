/**
 * Tracks the work a tool starts (jobs, queues, PDF renders, file reads) so it
 * can be checked and cancelled the moment the visitor leaves the tool. All For One Tool
 * only ships client-side tools, so nothing should keep grinding away after the
 * person is back on the home bench.
 *
 * This module is deliberately framework-free and DOM-free: tools create runs,
 * register cancellation cleanup, and guard between async steps. The router
 * cancels a tool's runs on unmount, and Home cancels anything still active and
 * shows the closure summary to the visitor.
 */

export class RunCancelledError extends Error {
  constructor(message = "This task was stopped because you left the tool.") {
    super(message);
    this.name = "RunCancelledError";
  }
}

/** True when an error is the expected result of cancelling a run. */
export function isRunCancelled(error: unknown): boolean {
  return (
    error instanceof RunCancelledError ||
    (error instanceof Error && (error.name === "AbortError" || error.name === "RunCancelledError"))
  );
}

export interface ToolRun {
  readonly id: number;
  /** Registry slug of the tool that started this work. */
  readonly tool: string;
  /** Short human description of the work, e.g. "rendering PDF pages". */
  readonly label: string;
  /** Aborted synchronously when this run is cancelled. */
  readonly signal: AbortSignal;
  readonly cancelled: boolean;
  /**
   * Register cleanup that runs only if this run is cancelled (destroy a pdf.js
   * document, revoke a temporary URL, close a worker). Returns an unregister
   * function; call it before doing the same cleanup normally.
   */
  onCancel(cleanup: () => void): () => void;
  /** Throw a RunCancelledError when the run has been cancelled. */
  guard(): void;
  /**
   * Stop this run now without adding it to the Home closure summary. Use when
   * a tool supersedes or resets its own work (e.g. choosing a different file).
   */
  cancel(): void;
  /** Mark the work finished and remove it from the registry. Idempotent. */
  finish(): void;
}

export interface RunClosureSummary {
  /** Number of runs that were cancelled. */
  count: number;
  /** Unique tool slugs that had work stopped, in cancellation order. */
  tools: string[];
  /** Descriptions of the stopped work, in cancellation order. */
  labels: string[];
}

interface RunEntry {
  id: number;
  tool: string;
  label: string;
  controller: AbortController;
  cleanups: Set<() => void>;
  cancelled: boolean;
  finished: boolean;
}

const runs = new Map<number, RunEntry>();
let nextId = 1;
let pendingClosure: RunClosureSummary | null = null;

function mergeClosure(stopped: RunEntry[]): RunClosureSummary {
  const tools: string[] = [];
  const labels: string[] = [];
  for (const entry of stopped) {
    if (!tools.includes(entry.tool)) tools.push(entry.tool);
    labels.push(entry.label);
  }
  return { count: stopped.length, tools, labels };
}

function recordClosure(summary: RunClosureSummary): void {
  if (summary.count === 0) return;
  if (!pendingClosure) {
    pendingClosure = {
      count: summary.count,
      tools: [...summary.tools],
      labels: [...summary.labels],
    };
    return;
  }
  pendingClosure.count += summary.count;
  for (const tool of summary.tools) {
    if (!pendingClosure.tools.includes(tool)) pendingClosure.tools.push(tool);
  }
  pendingClosure.labels.push(...summary.labels);
}

function runCleanups(entry: RunEntry): void {
  const cleanups = [...entry.cleanups];
  entry.cleanups.clear();
  for (const cleanup of cleanups) {
    try {
      cleanup();
    } catch (error) {
      // Cleanup must never stop the rest of cancellation from finishing.
      console.error("All For One Tool: a tool cleanup failed while stopping work", error);
    }
  }
}

/** Cancel one entry, running its cleanup and aborting its signal. */
function stopEntry(entry: RunEntry): void {
  if (entry.cancelled || entry.finished) return;
  entry.cancelled = true;
  entry.finished = true;
  runs.delete(entry.id);
  runCleanups(entry);
  try {
    entry.controller.abort(new RunCancelledError());
  } catch (error) {
    console.error("All For One Tool: a tool abort listener failed", error);
  }
}

/**
 * Register a piece of active work for a tool. Callers must call `finish()`
 * in a finally block, and should check `run.guard()` / `run.cancelled` after
 * awaits and before updating state or downloading files.
 */
export function startToolRun(tool: string, label: string): ToolRun {
  const entry: RunEntry = {
    id: nextId++,
    tool,
    label,
    controller: new AbortController(),
    cleanups: new Set(),
    cancelled: false,
    finished: false,
  };
  runs.set(entry.id, entry);

  const handle: ToolRun = {
    id: entry.id,
    tool: entry.tool,
    label: entry.label,
    signal: entry.controller.signal,
    get cancelled() {
      return entry.cancelled;
    },
    onCancel(cleanup) {
      if (entry.cancelled) {
        try {
          cleanup();
        } catch (error) {
          console.error("All For One Tool: a tool cleanup failed while stopping work", error);
        }
        return () => {};
      }
      if (entry.finished) return () => {};
      entry.cleanups.add(cleanup);
      return () => {
        entry.cleanups.delete(cleanup);
      };
    },
    guard() {
      if (entry.cancelled) throw new RunCancelledError();
    },
    cancel() {
      stopEntry(entry);
    },
    finish() {
      if (entry.finished) return;
      entry.finished = true;
      entry.cleanups.clear();
      runs.delete(entry.id);
    },
  };
  return handle;
}

/**
 * Cancel every active run (optionally only one tool's runs). Cancellation is
 * synchronous: signals abort, onCancel cleanup runs, and the stopped runs are
 * folded into the closure summary shown on Home.
 */
export function cancelToolRuns(tool?: string): RunClosureSummary {
  const stopped: RunEntry[] = [];
  for (const entry of [...runs.values()]) {
    if (tool !== undefined && entry.tool !== tool) continue;
    if (entry.cancelled || entry.finished) continue;
    stopped.push(entry);
    stopEntry(entry);
  }

  const summary = mergeClosure(stopped);
  if (summary.count > 0) recordClosure(summary);
  return summary;
}

/** Number of active runs, optionally filtered to one tool. */
export function activeToolRunCount(tool?: string): number {
  let count = 0;
  for (const entry of runs.values()) {
    if (entry.finished || entry.cancelled) continue;
    if (tool !== undefined && entry.tool !== tool) continue;
    count += 1;
  }
  return count;
}

/** Read and clear the pending closure summary. */
export function takeClosureSummary(): RunClosureSummary | null {
  const summary = pendingClosure;
  pendingClosure = null;
  return summary;
}

/** Read the pending closure summary without clearing it. */
export function peekClosureSummary(): RunClosureSummary | null {
  return pendingClosure
    ? {
        count: pendingClosure.count,
        tools: [...pendingClosure.tools],
        labels: [...pendingClosure.labels],
      }
    : null;
}

/** Drop a closure summary that is no longer relevant (e.g. moved to another tool). */
export function clearClosureSummary(): void {
  pendingClosure = null;
}
