import { afterEach, describe, expect, it, vi } from "vitest";
import {
  RunCancelledError,
  activeToolRunCount,
  cancelToolRuns,
  clearClosureSummary,
  isRunCancelled,
  peekClosureSummary,
  startToolRun,
  takeClosureSummary,
} from "../src/lib/toolRuntime";

afterEach(() => {
  cancelToolRuns();
  takeClosureSummary();
});

describe("tool runtime", () => {
  it("registers a run, guards it, and removes it on finish", () => {
    const run = startToolRun("merge-pdf", "merging PDFs");
    expect(run.tool).toBe("merge-pdf");
    expect(run.label).toBe("merging PDFs");
    expect(activeToolRunCount()).toBe(1);
    expect(activeToolRunCount("merge-pdf")).toBe(1);
    expect(activeToolRunCount("split-pdf")).toBe(0);
    expect(run.cancelled).toBe(false);
    expect(run.signal.aborted).toBe(false);
    expect(() => run.guard()).not.toThrow();

    run.finish();
    run.finish();
    expect(activeToolRunCount()).toBe(0);
    expect(takeClosureSummary()).toBeNull();
  });

  it("cancels only the named tool's runs and aborts their signals", () => {
    const merge = startToolRun("merge-pdf", "merging PDFs");
    const split = startToolRun("split-pdf", "splitting PDFs");
    const listener = vi.fn();
    merge.signal.addEventListener("abort", listener);

    const summary = cancelToolRuns("merge-pdf");

    expect(summary).toEqual({ count: 1, tools: ["merge-pdf"], labels: ["merging PDFs"] });
    expect(merge.cancelled).toBe(true);
    expect(merge.signal.aborted).toBe(true);
    expect(merge.signal.reason).toBeInstanceOf(RunCancelledError);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(() => merge.guard()).toThrow(RunCancelledError);
    try {
      merge.guard();
    } catch (error) {
      expect(isRunCancelled(error)).toBe(true);
    }

    expect(split.cancelled).toBe(false);
    expect(split.signal.aborted).toBe(false);
    expect(activeToolRunCount()).toBe(1);
    expect(activeToolRunCount("split-pdf")).toBe(1);

    merge.finish();
    expect(peekClosureSummary()).toEqual({
      count: 1,
      tools: ["merge-pdf"],
      labels: ["merging PDFs"],
    });
    expect(takeClosureSummary()).toEqual({
      count: 1,
      tools: ["merge-pdf"],
      labels: ["merging PDFs"],
    });
    expect(takeClosureSummary()).toBeNull();
  });

  it("runs registered cancellation cleanup once, and skips it on normal finish", () => {
    const normal = startToolRun("favicon-generator", "building icons");
    const normalCleanup = vi.fn();
    normal.onCancel(normalCleanup);
    normal.finish();
    expect(normalCleanup).not.toHaveBeenCalled();
    cancelToolRuns();
    expect(normalCleanup).not.toHaveBeenCalled();

    const run = startToolRun("pdf-to-images", "rendering pages");
    const destroy = vi.fn();
    const revoke = vi.fn();
    const unregisterRevoke = run.onCancel(revoke);
    run.onCancel(destroy);
    unregisterRevoke();

    cancelToolRuns("pdf-to-images");
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(revoke).not.toHaveBeenCalled();

    // Cancelling again does not repeat cleanup.
    cancelToolRuns("pdf-to-images");
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(takeClosureSummary()?.count).toBe(1);
  });

  it("runs late-registered cleanup immediately when the run is already cancelled", () => {
    const run = startToolRun("pdf-to-text", "reading text");
    cancelToolRuns("pdf-to-text");
    const lateCleanup = vi.fn();
    const unregister = run.onCancel(lateCleanup);
    expect(lateCleanup).toHaveBeenCalledTimes(1);
    expect(() => unregister()).not.toThrow();
  });

  it("cancels a superseded run silently without a closure summary", () => {
    const run = startToolRun("organize-pdf", "rendering thumbnails");
    const cleanup = vi.fn();
    run.onCancel(cleanup);
    run.cancel();
    expect(run.cancelled).toBe(true);
    expect(run.signal.aborted).toBe(true);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(activeToolRunCount()).toBe(0);
    expect(peekClosureSummary()).toBeNull();
    // Cancelling a finished or already-cancelled run is a no-op.
    run.cancel();
    run.finish();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("keeps cancelling other runs when one cleanup throws", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const first = startToolRun("organize-pdf", "rendering thumbnails");
    const second = startToolRun("organize-pdf", "saving pages");
    const after = vi.fn();
    first.onCancel(() => {
      throw new Error("cleanup failed");
    });
    second.onCancel(after);

    const summary = cancelToolRuns();
    expect(summary.count).toBe(2);
    expect(after).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledTimes(1);
    consoleError.mockRestore();
  });

  it("merges closure summaries across overlapping cancellations", () => {
    const a = startToolRun("image-press", "pressing photos");
    const b = startToolRun("image-press", "building a ZIP");
    const c = startToolRun("organize-pdf", "rendering thumbnails");

    cancelToolRuns("image-press");
    cancelToolRuns("organize-pdf");
    expect(a.cancelled).toBe(true);
    expect(b.cancelled).toBe(true);
    expect(c.cancelled).toBe(true);

    const peeked = peekClosureSummary();
    expect(peeked).toEqual({
      count: 3,
      tools: ["image-press", "organize-pdf"],
      labels: ["pressing photos", "building a ZIP", "rendering thumbnails"],
    });
    // Peeking does not consume.
    expect(peekClosureSummary()).toEqual(peeked);
    expect(takeClosureSummary()).toEqual(peeked);
    expect(peekClosureSummary()).toBeNull();
  });

  it("clears a stale closure summary", () => {
    startToolRun("image-press", "pressing photos");
    cancelToolRuns();
    expect(peekClosureSummary()).not.toBeNull();
    clearClosureSummary();
    expect(takeClosureSummary()).toBeNull();
  });

  it("recognises standard AbortError values as cancellation", () => {
    const error = new Error("aborted");
    error.name = "AbortError";
    expect(isRunCancelled(error)).toBe(true);
    expect(isRunCancelled(new RunCancelledError())).toBe(true);
    expect(isRunCancelled(new Error("real failure"))).toBe(false);
  });
});
