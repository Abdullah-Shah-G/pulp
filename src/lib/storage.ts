import { DEFAULT_SETTINGS, sanitizeSettings, type CompressSettings, type OutputFormat } from "./types";

const SETTINGS_KEY = "allforone.settings.v1";
const LEGACY_SETTINGS_KEY = "pulp.settings.v1";

function parseFormat(value: unknown): OutputFormat {
  return value === "jpeg" || value === "webp" || value === "png" || value === "keep"
    ? value
    : DEFAULT_SETTINGS.format;
}

/**
 * Read the raw settings JSON, migrating the pre-rebrand `pulp.settings.v1` key
 * once when the new key is still absent.
 */
function readRawSettings(): string | null {
  try {
    const current = localStorage.getItem(SETTINGS_KEY);
    if (current !== null) return current;
    const legacy = localStorage.getItem(LEGACY_SETTINGS_KEY);
    if (legacy === null) return null;
    try {
      localStorage.setItem(SETTINGS_KEY, legacy);
      localStorage.removeItem(LEGACY_SETTINGS_KEY);
    } catch {
      // Keep using the legacy value even if copying it fails (private mode, quota).
    }
    return legacy;
  } catch {
    return null;
  }
}

/** Read saved press settings. Anything missing or malformed falls back to defaults. */
export function loadSettings(): CompressSettings {
  try {
    const raw = readRawSettings();
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<CompressSettings> | null;
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_SETTINGS };
    return sanitizeSettings({
      format: parseFormat(parsed.format),
      maxEdge:
        parsed.maxEdge === null
          ? null
          : typeof parsed.maxEdge === "number"
            ? parsed.maxEdge
            : DEFAULT_SETTINGS.maxEdge,
      mode: parsed.mode === "target" ? "target" : "quality",
      quality: typeof parsed.quality === "number" ? parsed.quality : DEFAULT_SETTINGS.quality,
      targetKb: typeof parsed.targetKb === "number" ? parsed.targetKb : DEFAULT_SETTINGS.targetKb,
    });
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: CompressSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    localStorage.removeItem(LEGACY_SETTINGS_KEY);
  } catch {
    // Private windows and full quotas can reject writes; settings just won't persist.
  }
}
