import { createContext, useContext } from "react";

/**
 * In-memory hand-off for the drop-anywhere file router. A dropped file is
 * parked here (never in storage, never sent anywhere) so the chosen tool can
 * pick it up on mount and feed it to its own drop handler.
 */

interface PendingHandoff {
  files: File[];
  slug: string;
  at: number;
}

const HANDOFF_TTL_MS = 2 * 60 * 1000;
let pending: PendingHandoff | null = null;

export function offerFilesToTool(files: File[], slug: string): void {
  pending = { files, slug, at: Date.now() };
}

export function takeOfferedFiles(slug: string | null): File[] | null {
  if (!pending) return null;
  if (pending.slug !== slug) return null;
  if (Date.now() - pending.at > HANDOFF_TTL_MS) {
    pending = null;
    return null;
  }
  const files = pending.files;
  pending = null;
  return files;
}

export function clearOfferedFiles(): void {
  pending = null;
}

/** Set by `ToolRoute` so shared drop zones know which tool they belong to. */
export const ToolSlugContext = createContext<string | null>(null);

export function useToolSlug(): string | null {
  return useContext(ToolSlugContext);
}
