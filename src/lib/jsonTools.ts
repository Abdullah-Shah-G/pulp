/**
 * JSON validation, formatting and inspection helpers. Parse errors are turned
 * into a friendly message with line, column and a caret pointing at the spot.
 */

export interface JsonErrorDetails {
  reason: string;
  line: number;
  column: number;
  /** The offending line, trimmed to a readable window around the column. */
  context: string;
  /** A line of spaces with a single ^ under the column. */
  caret: string;
}

export class JsonFormatError extends Error {
  readonly line: number;
  readonly column: number;
  readonly context: string;
  readonly caret: string;

  constructor(details: JsonErrorDetails) {
    super(`${details.reason} (line ${details.line}, column ${details.column})`);
    this.name = "JsonFormatError";
    this.line = details.line;
    this.column = details.column;
    this.context = details.context;
    this.caret = details.caret;
  }
}

function offsetToLineColumn(text: string, offset: number): { line: number; column: number } {
  const safeOffset = Math.max(0, Math.min(offset, text.length));
  let line = 1;
  let lineStart = 0;
  for (let index = 0; index < safeOffset; index += 1) {
    if (text.charCodeAt(index) === 10) {
      line += 1;
      lineStart = index + 1;
    }
  }
  return { line, column: safeOffset - lineStart + 1 };
}

function lineColumnToOffset(text: string, line: number, column: number): number {
  const lines = text.split("\n");
  let offset = 0;
  for (let index = 0; index < Math.min(line - 1, lines.length); index += 1) {
    offset += (lines[index]?.length ?? 0) + 1;
  }
  return offset + Math.max(0, column - 1);
}

function errorOffset(message: string, text: string): number {
  const lineColumn = /line (\d+) column (\d+)/i.exec(message);
  if (lineColumn) return lineColumnToOffset(text, Number(lineColumn[1]), Number(lineColumn[2]));
  const position = /position (\d+)/i.exec(message);
  if (position) return Math.min(text.length, Number(position[1]));
  // Newer V8 omits the position for some errors and quotes the offending text
  // instead: Unexpected token '}', ..."bad": }" is not valid JSON
  const token = /Unexpected token '(.)'(?:, (?:\.\.\.)?"([\s\S]*)" is not valid JSON)?/.exec(message);
  if (token) {
    const [, character, snippet] = token;
    if (snippet) {
      const index = text.indexOf(snippet);
      if (index >= 0) {
        const within = snippet.indexOf(character!);
        return index + (within >= 0 ? within : snippet.length - 1);
      }
    }
  }
  if (/end of (?:json )?(?:input|string|data)/i.test(message) || /unexpected end/i.test(message)) {
    return text.length;
  }
  return -1;
}

function detailsFromOffset(text: string, offset: number, reason: string): JsonErrorDetails {
  const position = offset < 0 ? 0 : Math.min(offset, text.length);
  const { line, column: rawColumn } = offsetToLineColumn(text, position);
  const allLines = text.replace(/\r\n?/g, "\n").split("\n");
  const lineText = allLines[line - 1] ?? "";
  const column = Math.min(rawColumn, lineText.length + 1);
  // Keep the context line readable for minified JSON with one enormous line.
  const windowSize = 56;
  const start = Math.max(0, column - 1 - windowSize);
  const end = Math.min(lineText.length, column - 1 + windowSize);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < lineText.length ? "…" : "";
  const context = `${prefix}${lineText.slice(start, end)}${suffix}`;
  const caretColumn = prefix.length + (column - 1 - start);
  const shownColumn = caretColumn + 1;
  return {
    reason,
    line,
    column: shownColumn,
    context,
    caret: `${" ".repeat(Math.max(0, caretColumn))}^`,
  };
}

function cleanReason(message: string): string {
  return message
    .replace(/ in JSON at position \d+(?: \(line \d+ column \d+\))?/i, "")
    .replace(/ at position \d+(?: \(line \d+ column \d+\))?/i, "")
    .replace(/,\s*(?:\.\.\.)?"[\s\S]*" is not valid JSON$/i, "")
    .replace(/^JSON\.parse: /, "")
    .trim();
}

/** Parse JSON, throwing a JsonFormatError with location info when it is invalid. */
export function parseJson(text: string): unknown {
  if (text.trim().length === 0) {
    throw new JsonFormatError(detailsFromOffset(text, 0, "The input is empty"));
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid JSON";
    const offset = errorOffset(message, text);
    let reason = cleanReason(message) || "Invalid JSON";
    if (offset >= text.length && /end of/i.test(message)) reason = "Unexpected end of input — a bracket, quote or value is missing";
    throw new JsonFormatError(detailsFromOffset(text, offset, reason));
  }
}

export function jsonTypeLabel(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return `Array · ${value.length} ${value.length === 1 ? "item" : "items"}`;
  if (typeof value === "object") {
    const count = Object.keys(value as Record<string, unknown>).length;
    return `Object · ${count} ${count === 1 ? "key" : "keys"}`;
  }
  if (typeof value === "string") return "String";
  if (typeof value === "number") return "Number";
  if (typeof value === "boolean") return "Boolean";
  return typeof value;
}

export interface JsonStats {
  keys: number;
  objects: number;
  arrays: number;
  strings: number;
  numbers: number;
  booleans: number;
  nulls: number;
  depth: number;
  nodes: number;
}

export function jsonStats(value: unknown): JsonStats {
  const stats: JsonStats = { keys: 0, objects: 0, arrays: 0, strings: 0, numbers: 0, booleans: 0, nulls: 0, depth: 0, nodes: 0 };
  const visit = (node: unknown, depth: number): void => {
    stats.nodes += 1;
    if (depth > stats.depth) stats.depth = depth;
    if (node === null) {
      stats.nulls += 1;
      return;
    }
    if (Array.isArray(node)) {
      stats.arrays += 1;
      for (const item of node) visit(item, depth + 1);
      return;
    }
    if (typeof node === "object") {
      stats.objects += 1;
      const entries = Object.entries(node as Record<string, unknown>);
      stats.keys += entries.length;
      for (const [, child] of entries) visit(child, depth + 1);
      return;
    }
    if (typeof node === "string") stats.strings += 1;
    else if (typeof node === "number") stats.numbers += 1;
    else if (typeof node === "boolean") stats.booleans += 1;
  };
  visit(value, 1);
  return stats;
}

/** Recursively sort object keys alphabetically; arrays keep their order. */
export function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJsonValue);
  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort((a, b) => a.localeCompare(b))) {
      sorted[key] = sortJsonValue(source[key]);
    }
    return sorted;
  }
  return value;
}

export type JsonIndent = 2 | 4 | "tab";

export interface JsonFormatOptions {
  indent?: JsonIndent;
  sortKeys?: boolean;
}

export interface JsonFormatResult {
  formatted: string;
  minified: string;
  typeLabel: string;
  stats: JsonStats;
}

/** Parse and format JSON. Throws JsonFormatError when the input is not valid JSON. */
export function formatJson(text: string, options: JsonFormatOptions = {}): JsonFormatResult {
  const parsed = parseJson(text);
  const value = options.sortKeys ? sortJsonValue(parsed) : parsed;
  const indent = options.indent === "tab" ? "\t" : (options.indent ?? 2);
  return {
    formatted: JSON.stringify(value, null, indent),
    minified: JSON.stringify(value),
    typeLabel: jsonTypeLabel(value),
    stats: jsonStats(value),
  };
}
