const RECENT_KEY = "allforone.recent.v1";
const LEGACY_RECENT_KEY = "pulp.recent.v1";
const MAX_RECENT = 6;

/**
 * Read the raw recent-tools JSON, migrating the pre-rebrand `pulp.recent.v1`
 * key once when the new key is still absent.
 */
function readRawRecent(): string | null {
  try {
    const current = localStorage.getItem(RECENT_KEY);
    if (current !== null) return current;
    const legacy = localStorage.getItem(LEGACY_RECENT_KEY);
    if (legacy === null) return null;
    try {
      localStorage.setItem(RECENT_KEY, legacy);
      localStorage.removeItem(LEGACY_RECENT_KEY);
    } catch {
      // Keep using the legacy value even if copying it fails (private mode, quota).
    }
    return legacy;
  } catch {
    return null;
  }
}

/** Read recently used tool slugs, newest first. Malformed storage is ignored. */
export function loadRecent(): string[] {
  try {
    const raw = readRawRecent();
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const slugs: string[] = [];
    for (const entry of parsed) {
      if (typeof entry === "string" && /^[a-z0-9-]+$/.test(entry) && !seen.has(entry)) {
        seen.add(entry);
        slugs.push(entry);
      }
    }
    return slugs.slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

/** Move a tool to the front of the recent list. Returns the updated list. */
export function recordRecent(slug: string): string[] {
  const next = [slug, ...loadRecent().filter((entry) => entry !== slug)].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    localStorage.removeItem(LEGACY_RECENT_KEY);
  } catch {
    // Storage may be blocked (private mode, quota); recents are a nice-to-have.
  }
  return next;
}
