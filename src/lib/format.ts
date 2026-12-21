function trimNumber(value: number, digits: number): string {
  return value.toFixed(digits).replace(/\.0+$|(\.\d*[1-9])0+$/, "$1");
}

/** Human-readable byte size using binary units and at most 3 significant-ish digits. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) {
    const digits = kb >= 100 ? 0 : kb >= 10 ? 1 : 2;
    return `${trimNumber(kb, digits)} KB`;
  }
  const mb = kb / 1024;
  const digits = mb >= 100 ? 0 : mb >= 10 ? 1 : 2;
  return `${trimNumber(mb, digits)} MB`;
}

/** Percentage saved, rounded to the nearest whole number. Can be negative. */
export function savingsPercent(originalBytes: number, resultBytes: number): number {
  if (!Number.isFinite(originalBytes) || originalBytes <= 0) return 0;
  return Math.round((1 - resultBytes / originalBytes) * 100);
}

export function formatPercent(value: number): string {
  return `${value}%`;
}

export function formatDimensions(width: number, height: number): string {
  return `${width} × ${height}`;
}

export function formatQuality(quality: number): string {
  return `${Math.round(quality * 100)}`;
}

export function formatTime(date: Date = new Date()): string {
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
