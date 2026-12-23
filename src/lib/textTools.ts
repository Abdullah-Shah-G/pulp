/**
 * Pure text transformations for the Text toolkit. Everything here works on
 * plain strings so it can be unit-tested in Node without a DOM.
 */

export type CaseMode = "lower" | "upper" | "title" | "sentence" | "camel" | "pascal" | "snake" | "kebab" | "constant";

export const CASE_MODES: Array<{ mode: CaseMode; label: string; example: string }> = [
  { mode: "upper", label: "UPPERCASE", example: "HELLO WORLD" },
  { mode: "lower", label: "lowercase", example: "hello world" },
  { mode: "title", label: "Title Case", example: "Hello World" },
  { mode: "sentence", label: "Sentence case", example: "Hello world" },
  { mode: "camel", label: "camelCase", example: "helloWorld" },
  { mode: "pascal", label: "PascalCase", example: "HelloWorld" },
  { mode: "snake", label: "snake_case", example: "hello_world" },
  { mode: "kebab", label: "kebab-case", example: "hello-world" },
  { mode: "constant", label: "CONSTANT_CASE", example: "HELLO_WORLD" },
];

function capitaliseWord(word: string): string {
  return word.length === 0 ? word : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/** Split text into words on separators, camelCase boundaries and acronym runs. */
export function splitWords(text: string): string[] {
  return text
    .normalize("NFKC")
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 0);
}

/** Change the case of text. Title and sentence case keep punctuation and line breaks. */
export function changeCase(text: string, mode: CaseMode): string {
  switch (mode) {
    case "lower":
      return text.toLowerCase();
    case "upper":
      return text.toUpperCase();
    case "title":
      return text.replace(/[\p{L}\p{N}]+/gu, (word) => capitaliseWord(word));
    case "sentence": {
      const lower = text.toLowerCase();
      return lower.replace(/(^|[.!?]\s+|\n\s*)(\p{Ll})/gu, (_match, prefix: string, letter: string) => prefix + letter.toUpperCase());
    }
    case "camel": {
      const words = splitWords(text);
      return words.map((word, index) => (index === 0 ? word.toLowerCase() : capitaliseWord(word))).join("");
    }
    case "pascal":
      return splitWords(text).map(capitaliseWord).join("");
    case "snake":
      return splitWords(text).map((word) => word.toLowerCase()).join("_");
    case "kebab":
      return splitWords(text).map((word) => word.toLowerCase()).join("-");
    case "constant":
      return splitWords(text).map((word) => word.toUpperCase()).join("_");
  }
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Lower-case, accent-stripped, separator-joined URL slug. Non-Latin scripts are kept. */
export function slugify(text: string, separator = "-"): string {
  const escaped = escapeRegExp(separator);
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, separator)
    .replace(new RegExp(`^${escaped}+|${escaped}+$`, "g"), "");
}

/** Split text into lines, normalising line endings and ignoring one trailing newline. */
export function toLines(text: string): string[] {
  if (text.length === 0) return [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

export interface SortOptions {
  descending?: boolean;
  ignoreCase?: boolean;
  numeric?: boolean;
}

/** Sort lines alphabetically (natural numeric order by default). */
export function sortLines(text: string, options: SortOptions = {}): string {
  const ignoreCase = options.ignoreCase ?? true;
  const numeric = options.numeric ?? true;
  const collator = new Intl.Collator(undefined, {
    numeric,
    sensitivity: ignoreCase ? "base" : "variant",
  });
  const sorted = toLines(text).sort((a, b) => collator.compare(a, b));
  if (options.descending) sorted.reverse();
  return sorted.join("\n");
}

export interface DedupeOptions {
  ignoreCase?: boolean;
  trim?: boolean;
  removeEmpty?: boolean;
}

/** Remove duplicate lines, keeping the first occurrence in order. */
export function dedupeLines(text: string, options: DedupeOptions = {}): string {
  const ignoreCase = options.ignoreCase ?? true;
  const trim = options.trim ?? true;
  const removeEmpty = options.removeEmpty ?? true;
  const seen = new Set<string>();
  const output: string[] = [];
  for (const raw of toLines(text)) {
    const line = trim ? raw.trim() : raw;
    if (removeEmpty && line.length === 0) continue;
    const key = ignoreCase ? line.toLocaleLowerCase() : line;
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(line);
  }
  return output.join("\n");
}

export function reverseLines(text: string): string {
  return toLines(text).reverse().join("\n");
}

export function trimLines(text: string): string {
  return toLines(text)
    .map((line) => line.trim())
    .join("\n");
}

export function removeBlankLines(text: string): string {
  return toLines(text)
    .filter((line) => line.trim().length > 0)
    .join("\n");
}

/** Collapse runs of spaces/tabs, trim line ends and squeeze 3+ blank lines down to one blank line. */
export function collapseSpaces(text: string): string {
  return toLines(text)
    .map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface TextStats {
  characters: number;
  charactersNoSpaces: number;
  words: number;
  sentences: number;
  paragraphs: number;
  lines: number;
  readingSeconds: number;
  speakingSeconds: number;
}

export function textStats(text: string): TextStats {
  const trimmed = text.trim();
  const characters = text.length;
  const charactersNoSpaces = text.replace(/\s/g, "").length;
  const words = trimmed.length === 0 ? 0 : trimmed.split(/\s+/).filter((token) => token.length > 0).length;
  const sentences = trimmed.length === 0 ? 0 : Math.max(1, (trimmed.match(/[.!?]+(?=\s|$)/g) ?? []).length);
  const paragraphs = trimmed.length === 0 ? 0 : trimmed.split(/\n\s*\n/).filter((block) => block.trim().length > 0).length;
  const lines = text.length === 0 ? 0 : text.replace(/\r\n?/g, "\n").split("\n").length;
  return {
    characters,
    charactersNoSpaces,
    words,
    sentences,
    paragraphs,
    lines,
    readingSeconds: Math.round((words / 200) * 60),
    speakingSeconds: Math.round((words / 130) * 60),
  };
}

/** Seconds → compact human duration like "2 min 15 sec" or "40 sec". */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} sec`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} sec`;
}

const LOREM_BANK =
  "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum eu fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum curabitur pretium tincidunt lacus nulla gravida orci a odio nullam varius turpis et commodo pharetra erat eros bibendum elit nec luctus magna felis sollicitudin mauris integer in mauris eu nibh euismod gravida duis ac tellus et risus vulputate vehicula donec lobortis risus a elit".split(
    " ",
  );

const LOREM_CLASSIC =
  "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua".split(
    " ",
  );

/**
 * Deterministic lorem ipsum with (roughly) the requested number of words.
 * Punctuation is attached to words so the word count stays exact.
 */
export function loremIpsum(wordCount: number, startWithClassic = true): string {
  const count = Math.max(0, Math.min(5000, Math.floor(wordCount)));
  if (count === 0) return "";
  let seed = 0x2f6e2b1;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const words: string[] = [];
  for (let index = 0; index < count; index += 1) {
    if (startWithClassic && index < LOREM_CLASSIC.length) {
      words.push(LOREM_CLASSIC[index]!);
    } else {
      words.push(LOREM_BANK[Math.floor(next() * LOREM_BANK.length)]!);
    }
  }

  const sentences: string[] = [];
  let cursor = 0;
  while (cursor < count) {
    const remaining = count - cursor;
    const wanted = cursor === 0 && startWithClassic ? 8 : 8 + Math.floor(next() * 9);
    const size = Math.min(wanted, remaining);
    const chunk = words.slice(cursor, cursor + size);
    chunk[0] = capitaliseWord(chunk[0]!);
    const commaAt = size >= 9 ? 4 + Math.floor(next() * 2) : -1;
    const text = chunk
      .map((word, index) => (index === commaAt ? `${word},` : index === size - 1 ? `${word}.` : word))
      .join(" ");
    sentences.push(text);
    cursor += size;
  }

  const paragraphs: string[] = [];
  for (let index = 0; index < sentences.length; index += 4) {
    paragraphs.push(sentences.slice(index, index + 4).join(" "));
  }
  return paragraphs.join("\n\n");
}
