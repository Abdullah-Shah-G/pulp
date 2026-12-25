/**
 * Word-by-word comparison of two PDFs' extracted page texts. Pure string logic
 * so it can be unit-tested without a browser.
 *
 * Text is compared as a sequence of words (runs of non-whitespace), so line
 * wrapping, indentation and extra spaces don't produce false differences.
 */

export interface WordOp {
  kind: "same" | "add" | "remove";
  /** Words in this run joined by single spaces (no trailing space). */
  text: string;
  /** Number of word tokens represented by this run. */
  words: number;
}

export interface PageComparison {
  /** 1-based page number. */
  page: number;
  oldText: string;
  newText: string;
  oldWords: number;
  newWords: number;
  added: number;
  removed: number;
  changed: boolean;
  /** "new" when the page only exists in the second PDF, "old" when only in the first. */
  onlyIn: "old" | "new" | null;
  /** Merged runs of unchanged, removed and added words. */
  ops: WordOp[];
}

export interface ComparisonResult {
  pages: PageComparison[];
  added: number;
  removed: number;
  changedPages: number;
  oldPages: number;
  newPages: number;
  identical: boolean;
}

export const MAX_COMPARE_WORDS = 12_000;

/** Normalise line endings and trim leading/trailing blank lines. */
export function normalisePageText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/^\n+|\n+$/g, "");
}

/** Split page text into plain word tokens (runs of non-whitespace). */
export function tokeniseWords(text: string): string[] {
  return normalisePageText(text).match(/\S+/g) ?? [];
}

/** Join a list of word tokens with single spaces. */
export function joinWords(words: string[]): string {
  return words.join(" ");
}

function pushOp(ops: WordOp[], kind: WordOp["kind"], word: string): void {
  const last = ops[ops.length - 1];
  if (last && last.kind === kind) {
    last.text = last.text.length > 0 ? `${last.text} ${word}` : word;
    last.words += 1;
  } else {
    ops.push({ kind, text: word, words: 1 });
  }
}

/**
 * Word-level diff of one page's text, returning merged runs of unchanged,
 * removed and added words. Within a cluster of changed words, removals are
 * listed before additions so a retyped word reads as "- old + new".
 */
export function diffWords(before: string, after: string): WordOp[] {
  const a = tokeniseWords(before);
  const b = tokeniseWords(after);
  if (a.length > MAX_COMPARE_WORDS || b.length > MAX_COMPARE_WORDS) {
    throw new Error(
      `One page has more than ${MAX_COMPARE_WORDS.toLocaleString("en-GB")} words, too many to compare word-by-word here. Compare a smaller document or split it first.`,
    );
  }

  // Trim the shared prefix and suffix so the LCS table only covers what differs.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }

  const ops: WordOp[] = [];
  for (let index = 0; index < start; index += 1) pushOp(ops, "same", a[index]!);

  const n = endA - start;
  const m = endB - start;
  if (n === 0) {
    for (let index = start; index < endB; index += 1) pushOp(ops, "add", b[index]!);
  } else if (m === 0) {
    for (let index = start; index < endA; index += 1) pushOp(ops, "remove", a[index]!);
  } else {
    const width = m + 1;
    const table = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        table[i * width + j] =
          a[start + i] === b[start + j]
            ? table[(i + 1) * width + j + 1]! + 1
            : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
      }
    }
    type Mark = { kind: "same" | "add" | "remove"; word: string };
    const marks: Mark[] = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[start + i] === b[start + j]) {
        marks.push({ kind: "same", word: a[start + i]! });
        i += 1;
        j += 1;
      } else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) {
        marks.push({ kind: "remove", word: a[start + i]! });
        i += 1;
      } else {
        marks.push({ kind: "add", word: b[start + j]! });
        j += 1;
      }
    }
    while (i < n) {
      marks.push({ kind: "remove", word: a[start + i]! });
      i += 1;
    }
    while (j < m) {
      marks.push({ kind: "add", word: b[start + j]! });
      j += 1;
    }
    for (let at = 0; at < marks.length; ) {
      if (marks[at]!.kind === "same") {
        pushOp(ops, "same", marks[at]!.word);
        at += 1;
        continue;
      }
      const removedWords: string[] = [];
      const addedWords: string[] = [];
      while (at < marks.length && marks[at]!.kind !== "same") {
        const mark = marks[at]!;
        if (mark.kind === "remove") removedWords.push(mark.word);
        else addedWords.push(mark.word);
        at += 1;
      }
      for (const word of removedWords) pushOp(ops, "remove", word);
      for (const word of addedWords) pushOp(ops, "add", word);
    }
  }

  for (let index = endA; index < a.length; index += 1) pushOp(ops, "same", a[index]!);
  return ops;
}

/** Compare two arrays of per-page texts (index 0 = page 1). */
export function comparePdfTexts(oldPages: string[], newPages: string[]): ComparisonResult {
  const total = Math.max(oldPages.length, newPages.length);
  const pages: PageComparison[] = [];
  let added = 0;
  let removed = 0;
  let changedPages = 0;
  for (let index = 0; index < total; index += 1) {
    const oldText = normalisePageText(oldPages[index] ?? "");
    const newText = normalisePageText(newPages[index] ?? "");
    const hasOld = index < oldPages.length;
    const hasNew = index < newPages.length;
    const page = index + 1;
    const ops = diffWords(oldText, newText);
    let pageAdded = 0;
    let pageRemoved = 0;
    let oldWords = 0;
    let newWords = 0;
    for (const op of ops) {
      if (op.kind === "add") {
        pageAdded += op.words;
        newWords += op.words;
      } else if (op.kind === "remove") {
        pageRemoved += op.words;
        oldWords += op.words;
      } else {
        oldWords += op.words;
        newWords += op.words;
      }
    }
    const onlyIn = !hasOld && hasNew ? "new" : hasOld && !hasNew ? "old" : null;
    const changed = pageAdded > 0 || pageRemoved > 0;
    if (changed) changedPages += 1;
    added += pageAdded;
    removed += pageRemoved;
    pages.push({
      page,
      oldText,
      newText,
      oldWords,
      newWords,
      added: pageAdded,
      removed: pageRemoved,
      changed,
      onlyIn,
      ops,
    });
  }
  return {
    pages,
    added,
    removed,
    changedPages,
    oldPages: oldPages.length,
    newPages: newPages.length,
    identical: added === 0 && removed === 0,
  };
}

/** Plain-text report of the comparison, handy for copying or downloading. */
export function comparisonToText(result: ComparisonResult): string {
  const lines: string[] = [];
  lines.push(`PDF comparison — ${result.oldPages} page(s) vs ${result.newPages} page(s)`);
  lines.push(
    result.identical
      ? "Result: identical text on every page."
      : `Result: ${result.changedPages} changed page(s); +${result.added} word(s), -${result.removed} word(s).`,
  );
  for (const page of result.pages) {
    if (!page.changed) continue;
    lines.push("");
    lines.push(
      `Page ${page.page}${page.onlyIn ? ` (only in ${page.onlyIn === "new" ? "second" : "first"} PDF)` : ""}: +${page.added} / -${page.removed}`,
    );
    for (const op of page.ops) {
      if (op.kind === "same") continue;
      const sign = op.kind === "add" ? "+" : "-";
      lines.push(`${sign} ${op.text}`);
    }
  }
  return `${lines.join("\n")}\n`;
}
