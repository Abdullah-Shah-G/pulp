/**
 * Line-by-line text diffing for the local text diff tool: LCS-based ops,
 * side-by-side rows and a unified patch. Pure string logic, no DOM.
 */

export type DiffKind = "same" | "add" | "remove";

export interface DiffLine {
  kind: DiffKind;
  text: string;
  /** 1-based line number in the original text (null for added lines). */
  oldLine: number | null;
  /** 1-based line number in the changed text (null for removed lines). */
  newLine: number | null;
}

export interface DiffStats {
  added: number;
  removed: number;
  unchanged: number;
}

export interface DiffSideBySideRow {
  left: DiffLine | null;
  right: DiffLine | null;
}

export const MAX_DIFF_LINES = 2000;

/** Split text into lines, normalising CRLF/CR and ignoring the final trailing newline. */
export function splitDiffLines(text: string): string[] {
  const normalised = text.replace(/\r\n?/g, "\n");
  if (normalised.length === 0) return [];
  const lines = normalised.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** Compute a minimal-ish line diff with an LCS table over the changed middle section. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = splitDiffLines(before);
  const b = splitDiffLines(after);
  if (a.length > MAX_DIFF_LINES || b.length > MAX_DIFF_LINES) {
    throw new Error(
      `That's more than ${MAX_DIFF_LINES.toLocaleString("en-GB")} lines on one side. Split the file or compare a smaller section.`,
    );
  }

  // Trim the shared prefix and suffix so only the differing middle needs a table.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }

  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const n = midA.length;
  const m = midB.length;
  const width = m + 1;
  const table = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        midA[i] === midB[j]
          ? (table[(i + 1) * width + j + 1] as number) + 1
          : Math.max(table[(i + 1) * width + j] as number, table[i * width + j + 1] as number);
    }
  }

  const result: DiffLine[] = [];
  for (let index = 0; index < start; index += 1) {
    result.push({ kind: "same", text: a[index] as string, oldLine: index + 1, newLine: index + 1 });
  }

  let i = 0;
  let j = 0;
  let oldNo = start + 1;
  let newNo = start + 1;
  while (i < n || j < m) {
    if (i < n && j < m && midA[i] === midB[j]) {
      result.push({ kind: "same", text: midA[i] as string, oldLine: oldNo, newLine: newNo });
      i += 1;
      j += 1;
      oldNo += 1;
      newNo += 1;
    } else if (i < n && (j >= m || (table[(i + 1) * width + j] as number) >= (table[i * width + j + 1] as number))) {
      result.push({ kind: "remove", text: midA[i] as string, oldLine: oldNo, newLine: null });
      i += 1;
      oldNo += 1;
    } else {
      result.push({ kind: "add", text: midB[j] as string, oldLine: null, newLine: newNo });
      j += 1;
      newNo += 1;
    }
  }

  let suffixNew = endB + 1;
  for (let index = endA; index < a.length; index += 1) {
    result.push({ kind: "same", text: a[index] as string, oldLine: index + 1, newLine: suffixNew });
    suffixNew += 1;
  }
  return result;
}

export function diffStats(lines: DiffLine[]): DiffStats {
  let added = 0;
  let removed = 0;
  let unchanged = 0;
  for (const line of lines) {
    if (line.kind === "add") added += 1;
    else if (line.kind === "remove") removed += 1;
    else unchanged += 1;
  }
  return { added, removed, unchanged };
}

/** Pair changed lines into left (original) / right (changed) columns. */
export function sideBySideRows(lines: DiffLine[]): DiffSideBySideRow[] {
  const rows: DiffSideBySideRow[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] as DiffLine;
    if (line.kind === "same") {
      rows.push({ left: line, right: line });
      index += 1;
      continue;
    }
    const removed: DiffLine[] = [];
    const added: DiffLine[] = [];
    while (index < lines.length && (lines[index] as DiffLine).kind !== "same") {
      const changed = lines[index] as DiffLine;
      if (changed.kind === "remove") removed.push(changed);
      else added.push(changed);
      index += 1;
    }
    const count = Math.max(removed.length, added.length);
    for (let offset = 0; offset < count; offset += 1) {
      rows.push({ left: removed[offset] ?? null, right: added[offset] ?? null });
    }
  }
  return rows;
}

/**
 * Build a unified patch with `---`, `+++`, `@@ -a,b +c,d @@` hunks and the
 * requested number of context lines. Returns "" when the texts are identical.
 */
export function toUnifiedPatch(
  before: string,
  after: string,
  oldName = "before.txt",
  newName = "after.txt",
  context = 3,
): string {
  const lines = diffLines(before, after);
  const changedIndexes = lines.map((line, index) => (line.kind === "same" ? -1 : index)).filter((index) => index >= 0);
  if (changedIndexes.length === 0) return "";

  const span = Math.max(0, Math.floor(context));
  const hunks: Array<[number, number]> = [];
  for (const index of changedIndexes) {
    const start = Math.max(0, index - span);
    const end = Math.min(lines.length - 1, index + span);
    const last = hunks[hunks.length - 1];
    if (last && start <= last[1] + 1) last[1] = Math.max(last[1], end);
    else hunks.push([start, end]);
  }

  const out: string[] = [`--- ${oldName}`, `+++ ${newName}`];
  for (const [start, end] of hunks) {
    const slice = lines.slice(start, end + 1);
    const oldLines = slice.filter((line) => line.oldLine !== null);
    const newLines = slice.filter((line) => line.newLine !== null);
    const previousOld = lines.slice(0, start).reverse().find((line) => line.oldLine !== null)?.oldLine ?? 0;
    const previousNew = lines.slice(0, start).reverse().find((line) => line.newLine !== null)?.newLine ?? 0;
    const oldStart = oldLines.length > 0 ? (oldLines[0] as DiffLine).oldLine : previousOld;
    const newStart = newLines.length > 0 ? (newLines[0] as DiffLine).newLine : previousNew;
    out.push(`@@ -${oldStart},${oldLines.length} +${newStart},${newLines.length} @@`);
    for (const line of slice) {
      out.push(`${line.kind === "add" ? "+" : line.kind === "remove" ? "-" : " "}${line.text}`);
    }
  }
  return `${out.join("\n")}\n`;
}
