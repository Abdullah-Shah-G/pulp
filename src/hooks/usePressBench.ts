import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { compressImage, type PressedImage } from "../lib/engine";
import { compressedFileName } from "../lib/naming";
import { createTaskQueue, type TaskQueue } from "../lib/queue";
import { loadSettings, saveSettings } from "../lib/storage";
import {
  ACCEPTED_TYPES,
  MAX_FILE_BYTES,
  sanitizeSettings,
  type CompressSettings,
} from "../lib/types";
import { isRunCancelled, startToolRun, type ToolRun } from "../lib/toolRuntime";
import { buildZip, clickDownload } from "../lib/zip";

export type ItemStatus = "queued" | "pressing" | "done" | "error";

export interface PressResult extends PressedImage {
  /** Object URL for the pressed blob. Owned by the bench; revoked on replace/remove. */
  url: string;
  fileName: string;
}

export interface PressItem {
  id: string;
  file: File;
  originalUrl: string;
  name: string;
  type: string;
  size: number;
  status: ItemStatus;
  error?: string;
  /** Set when target mode could not reach the requested size. */
  missedTarget?: boolean;
  /** Last successful press. Kept while a new press is running so the card doesn't flicker. */
  result?: PressResult;
}

export interface Rejection {
  name: string;
  reason: string;
}

export interface BenchStats {
  total: number;
  ready: number;
  pending: number;
  failed: number;
  originalBytes: number;
  outputBytes: number;
  savedBytes: number;
  savedPercent: number;
}

/** Two encodes at once keeps multi-core phones responsive while staying quick. */
export const PRESS_CONCURRENCY = 2;

function makeId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `photo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong while pressing this photo.";
}

function isAcceptedType(type: string): boolean {
  return (ACCEPTED_TYPES as readonly string[]).includes(type);
}

function settingsKeyOf(settings: CompressSettings): string {
  return [settings.format, settings.maxEdge, settings.mode, settings.quality, settings.targetKb].join("|");
}

export function usePressBench(tool: string) {
  const [items, setItemsState] = useState<PressItem[]>([]);
  const itemsRef = useRef<PressItem[]>([]);
  const [settings, setSettings] = useState<CompressSettings>(() => loadSettings());
  const settingsRef = useRef(settings);
  const [rejections, setRejections] = useState<Rejection[]>([]);
  const [zipping, setZipping] = useState(false);

  const queueRef = useRef<TaskQueue | null>(null);
  if (queueRef.current === null) {
    queueRef.current = createTaskQueue(PRESS_CONCURRENCY);
  }
  const tokensRef = useRef(new Map<string, number>());
  const tokenCounterRef = useRef(0);
  const benchRunRef = useRef<ToolRun | null>(null);
  const outstandingRef = useRef(0);
  const mountedRef = useRef(true);

  /** One runtime run covers the whole active press batch. */
  const ensureBenchRun = useCallback((): ToolRun => {
    const current = benchRunRef.current;
    if (current && !current.cancelled) return current;
    const run = startToolRun(tool, "pressing photos");
    benchRunRef.current = run;
    run.onCancel(() => {
      tokensRef.current.clear();
      queueRef.current?.clearPending();
      outstandingRef.current = 0;
      if (benchRunRef.current === run) benchRunRef.current = null;
    });
    return run;
  }, [tool]);

  /** Stop the current batch for an in-tool reset, without recording a home closure. */
  const retireBenchRun = useCallback(() => {
    tokensRef.current.clear();
    outstandingRef.current = 0;
    queueRef.current?.clearPending();
    const current = benchRunRef.current;
    benchRunRef.current = null;
    current?.finish();
  }, []);

  const commit = useCallback((updater: (previous: PressItem[]) => PressItem[]) => {
    const next = updater(itemsRef.current);
    itemsRef.current = next;
    setItemsState(next);
  }, []);

  const patchItem = useCallback(
    (id: string, patch: (item: PressItem) => PressItem) => {
      commit((previous) => previous.map((item) => (item.id === id ? patch(item) : item)));
    },
    [commit],
  );

  const schedule = useCallback(
    (item: PressItem) => {
      const queue = queueRef.current;
      if (!queue) return;
      const run = ensureBenchRun();
      const id = item.id;
      const token = (tokenCounterRef.current += 1);
      tokensRef.current.set(id, token);
      outstandingRef.current += 1;
      patchItem(id, (current) => ({ ...current, status: "queued", error: undefined, missedTarget: false }));

      void queue.push(async () => {
        try {
          if (tokensRef.current.get(id) !== token || run.cancelled) return;
          patchItem(id, (current) => ({ ...current, status: "pressing" }));

          const pressed = await compressImage(item.file, settingsRef.current, run.signal);
          if (tokensRef.current.get(id) !== token || run.cancelled) return;

          const url = URL.createObjectURL(pressed.blob);
          const fileName = compressedFileName(item.name, pressed.mime);
          let kept = false;
          patchItem(id, (current) => {
            if (tokensRef.current.get(id) !== token || run.cancelled) return current;
            kept = true;
            if (current.result) URL.revokeObjectURL(current.result.url);
            return {
              ...current,
              status: "done",
              error: undefined,
              missedTarget: !pressed.withinTarget,
              result: { ...pressed, url, fileName },
            };
          });
          if (!kept) URL.revokeObjectURL(url);
        } catch (error) {
          if (tokensRef.current.get(id) !== token || run.cancelled) return;
          patchItem(id, (current) => {
            if (current.result) URL.revokeObjectURL(current.result.url);
            return {
              ...current,
              status: "error",
              result: undefined,
              missedTarget: false,
              error: errorMessage(error),
            };
          });
        } finally {
          if (outstandingRef.current > 0) outstandingRef.current -= 1;
          if (mountedRef.current && outstandingRef.current === 0 && benchRunRef.current === run) {
            benchRunRef.current = null;
            run.finish();
          }
        }
      });
    },
    [ensureBenchRun, patchItem],
  );

  // Persist settings whenever they change.
  useEffect(() => {
    settingsRef.current = settings;
    saveSettings(settings);
  }, [settings]);

  // Re-press every photo shortly after a setting changes (debounced so slider
  // drags don't flood the queue).
  const settingsKey = settingsKeyOf(settings);
  const lastSettingsKeyRef = useRef(settingsKey);
  useEffect(() => {
    if (lastSettingsKeyRef.current === settingsKey) return;
    lastSettingsKeyRef.current = settingsKey;
    if (itemsRef.current.length === 0) return;
    const timer = window.setTimeout(() => {
      for (const item of itemsRef.current) schedule(item);
    }, 160);
    return () => window.clearTimeout(timer);
  }, [settingsKey, schedule]);

  // Release object URLs if the bench unmounts for good. The runtime run itself
  // stays registered until ToolRoute/Home cancels it, so leaving mid-press
  // still produces the visible closure confirmation.
  useEffect(() => {
    const queue = queueRef.current;
    const tokens = tokensRef.current;
    return () => {
      mountedRef.current = false;
      tokens.clear();
      queue?.clearPending();
      for (const item of itemsRef.current) {
        URL.revokeObjectURL(item.originalUrl);
        if (item.result) URL.revokeObjectURL(item.result.url);
      }
      itemsRef.current = [];
    };
  }, []);

  const updateSettings = useCallback((patch: Partial<CompressSettings>) => {
    setSettings((previous) => {
      const next = sanitizeSettings({ ...previous, ...patch });
      settingsRef.current = next;
      return next;
    });
  }, []);

  const reportProblem = useCallback((name: string, reason: string) => {
    setRejections([{ name, reason }]);
  }, []);

  const dismissRejections = useCallback(() => setRejections([]), []);

  const addFiles = useCallback(
    (incoming: Iterable<File>) => {
      const accepted: PressItem[] = [];
      const rejected: Rejection[] = [];

      for (const file of incoming) {
        const label = file.name || "Pasted image";
        if (!isAcceptedType(file.type)) {
          rejected.push({ name: label, reason: "Unsupported format — use JPEG, PNG or WebP." });
          continue;
        }
        if (file.size <= 0) {
          rejected.push({ name: label, reason: "This file is empty." });
          continue;
        }
        if (file.size > MAX_FILE_BYTES) {
          rejected.push({ name: label, reason: "Larger than 60 MB." });
          continue;
        }
        accepted.push({
          id: makeId(),
          file,
          originalUrl: URL.createObjectURL(file),
          name: label,
          type: file.type,
          size: file.size,
          status: "queued",
        });
      }

      if (accepted.length > 0) {
        commit((previous) => [...previous, ...accepted]);
        for (const item of accepted) schedule(item);
      }
      setRejections(rejected.slice(-4));
    },
    [commit, schedule],
  );

  const removeItem = useCallback(
    (id: string) => {
      tokensRef.current.delete(id);
      const target = itemsRef.current.find((item) => item.id === id);
      commit((previous) => previous.filter((item) => item.id !== id));
      if (target) {
        URL.revokeObjectURL(target.originalUrl);
        if (target.result) URL.revokeObjectURL(target.result.url);
      }
    },
    [commit],
  );

  const clearAll = useCallback(() => {
    retireBenchRun();
    for (const item of itemsRef.current) {
      URL.revokeObjectURL(item.originalUrl);
      if (item.result) URL.revokeObjectURL(item.result.url);
    }
    commit(() => []);
    setRejections([]);
  }, [commit, retireBenchRun]);

  const downloadItem = useCallback((item: PressItem) => {
    if (!item.result) return;
    clickDownload(item.result.url, item.result.fileName);
  }, []);

  const downloadAll = useCallback(async () => {
    const ready = itemsRef.current.filter((item) => item.status === "done" && item.result);
    if (ready.length === 0 || zipping) return;

    if (ready.length === 1) {
      const only = ready[0];
      if (only?.result) clickDownload(only.result.url, only.result.fileName);
      return;
    }

    const run = startToolRun(tool, "building a ZIP");
    setZipping(true);
    try {
      const zip = await buildZip(
        ready.map((item) => ({ name: item.result?.fileName ?? item.name, blob: item.result?.blob as Blob })),
      );
      if (run.cancelled) return;
      const url = URL.createObjectURL(zip);
      clickDownload(url, `allforone-${ready.length}-photos.zip`);
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (error) {
      if (isRunCancelled(error) || run.cancelled) return;
      console.error("All For One Tool: could not build the ZIP", error);
    } finally {
      run.finish();
      if (!run.cancelled) setZipping(false);
    }
  }, [tool, zipping]);

  const stats = useMemo<BenchStats>(() => {
    let ready = 0;
    let pending = 0;
    let failed = 0;
    let originalBytes = 0;
    let outputBytes = 0;
    for (const item of items) {
      if (item.status === "queued" || item.status === "pressing") pending += 1;
      if (item.status === "error") failed += 1;
      if (item.result) {
        ready += 1;
        originalBytes += item.size;
        outputBytes += item.result.size;
      }
    }
    const savedBytes = originalBytes - outputBytes;
    return {
      total: items.length,
      ready,
      pending,
      failed,
      originalBytes,
      outputBytes,
      savedBytes,
      savedPercent: originalBytes > 0 ? Math.round((savedBytes / originalBytes) * 100) : 0,
    };
  }, [items]);

  return {
    items,
    settings,
    updateSettings,
    stats,
    addFiles,
    removeItem,
    clearAll,
    downloadItem,
    downloadAll,
    zipping,
    rejections,
    reportProblem,
    dismissRejections,
  };
}

export type PressBench = ReturnType<typeof usePressBench>;
