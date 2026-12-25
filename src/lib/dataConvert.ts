/**
 * Self-contained JSON ↔ YAML ↔ XML ↔ CSV conversion helpers. No js-yaml, no
 * xml parser dependency, no DOM — every function is pure and unit-tested.
 * The YAML support is a practical subset of YAML 1.2 (block mappings/sequences,
 * flow collections, quoted and plain scalars, comments, block scalars).
 */

/* ------------------------------------------------------------------ */
/* YAML emitter                                                        */
/* ------------------------------------------------------------------ */

const YAML_RESERVED = new Set(["true", "false", "null", "yes", "no", "on", "off", "y", "n", "~"]);

function needsYamlQuote(value: string): boolean {
  if (value.length === 0) return true;
  if (value.trim() !== value) return true;
  if (/[\n\r\t]/.test(value)) return true;
  if (YAML_RESERVED.has(value.toLowerCase())) return true;
  if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(value)) return true;
  if (/^0x[0-9a-f]+$/i.test(value) || /^0o[0-7]+$/i.test(value)) return true;
  if (/^[\d]{4}-\d{2}-\d{2}/.test(value)) return true;
  // Plain scalars can contain spaces, but not start with an indicator or
  // contain a colon/hash followed by a space (which would read as a comment/key).
  if (/^[-?:,\[\]{}#&*!|>'"%@`]/.test(value)) return true;
  if (/[:#](\s|$)/.test(value)) return true;
  if (/[\[\]{},]/.test(value)) return true;
  return false;
}

function quoteYamlString(value: string): string {
  // JSON double-quoted strings are valid YAML double-quoted scalars.
  return JSON.stringify(value);
}

function yamlKey(key: string): string {
  return needsYamlQuote(key) ? quoteYamlString(key) : key;
}

function yamlScalar(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "null";
    return String(value);
  }
  if (typeof value === "string") {
    if (value.includes("\n")) {
      // Literal block scalar keeps newlines readable; indentation is handled by the caller through a marker.
      return quoteYamlString(value);
    }
    return needsYamlQuote(value) ? quoteYamlString(value) : value;
  }
  return quoteYamlString(String(value));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function emitYaml(value: unknown, indent: number): string {
  const pad = " ".repeat(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const lines: string[] = [];
    for (const item of value) {
      if (Array.isArray(item)) {
        if (item.length === 0) lines.push(`${pad}- []`);
        else lines.push(`${pad}-\n${emitYaml(item, indent + 2)}`);
      } else if (isPlainObject(item)) {
        const keys = Object.keys(item);
        if (keys.length === 0) lines.push(`${pad}- {}`);
        else {
          const nested = emitYaml(item, indent + 2).split("\n");
          // Put the first key on the dash line, as YAML allows.
          lines.push(`${pad}- ${nested[0]!.trimStart()}`);
          for (let index = 1; index < nested.length; index += 1) lines.push(nested[index]!);
        }
      } else {
        lines.push(`${pad}- ${yamlScalar(item)}`);
      }
    }
    return lines.join("\n");
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (keys.length === 0) return "{}";
    const lines: string[] = [];
    for (const key of keys) {
      const item = value[key];
      if (Array.isArray(item)) {
        if (item.length === 0) lines.push(`${pad}${yamlKey(key)}: []`);
        else lines.push(`${pad}${yamlKey(key)}:\n${emitYaml(item, indent + 2)}`);
      } else if (isPlainObject(item)) {
        if (Object.keys(item).length === 0) lines.push(`${pad}${yamlKey(key)}: {}`);
        else lines.push(`${pad}${yamlKey(key)}:\n${emitYaml(item, indent + 2)}`);
      } else {
        lines.push(`${pad}${yamlKey(key)}: ${yamlScalar(item)}`);
      }
    }
    return lines.join("\n");
  }
  return `${pad}${yamlScalar(value)}`;
}

/** Emit a JSON-compatible value as YAML (2-space indent by default). */
export function jsonToYaml(value: unknown, indentWidth = 2): string {
  const stored = emitYaml(value, 0);
  return `${indentWidth === 2 ? stored : reindent(stored, indentWidth)}\n`;
}

function reindent(yaml: string, width: number): string {
  if (width === 2) return yaml;
  return yaml
    .split("\n")
    .map((line) => {
      const match = /^( +)/.exec(line);
      if (!match) return line;
      return " ".repeat(Math.round(match[1]!.length / 2) * width) + line.slice(match[1]!.length);
    })
    .join("\n");
}

/* ------------------------------------------------------------------ */
/* YAML parser (practical subset)                                      */
/* ------------------------------------------------------------------ */

interface YamlLine {
  indent: number;
  content: string;
  lineNumber: number;
}

function stripYamlComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index]!;
    if (character === "'" && !inDouble) {
      if (inSingle && line[index + 1] === "'") {
        index += 1;
        continue;
      }
      inSingle = !inSingle;
    } else if (character === '"' && !inSingle) {
      if (inDouble && line[index - 1] === "\\") continue;
      inDouble = !inDouble;
    } else if (character === "#" && !inSingle && !inDouble && (index === 0 || /\s/.test(line[index - 1]!))) {
      return line.slice(0, index);
    }
  }
  return line;
}

function toYamlLines(text: string): YamlLine[] {
  const rawLines = text.replace(/\r\n?/g, "\n").split("\n");
  const lines: YamlLine[] = [];
  for (let index = 0; index < rawLines.length; index += 1) {
    const raw = rawLines[index]!;
    if (/^\s*---\s*$/.test(raw) && lines.length === 0) continue; // document start marker
    if (/^\s*\.\.\.\s*$/.test(raw)) break; // document end
    const noComment = stripYamlComment(raw);
    if (noComment.trim().length === 0) continue;
    // Tabs in indentation are invalid YAML.
    const indentMatch = /^[ \t]*/.exec(noComment)![0];
    if (indentMatch.includes("\t")) throw new Error(`Line ${index + 1}: tabs can't be used for YAML indentation — use spaces.`);
    const indent = indentMatch.length;
    const content = noComment.slice(indent).replace(/\s+$/, "");
    if (content.length === 0) continue;
    lines.push({ indent, content, lineNumber: index + 1 });
  }
  return lines;
}

class YamlParser {
  private index = 0;
  private readonly lines: YamlLine[];

  constructor(lines: YamlLine[]) {
    this.lines = lines;
  }

  parse(): unknown {
    if (this.lines.length === 0) return null;
    // A single flow value or scalar as the whole document.
    const first = this.lines[0]!;
    if (first.content.startsWith("[") || first.content.startsWith("{")) {
      return parseFlow(first.content, first.lineNumber);
    }
    const value = this.parseBlock(first.indent);
    if (this.index < this.lines.length) {
      const extra = this.lines[this.index]!;
      throw new Error(`Line ${extra.lineNumber}: unexpected content (check the indentation).`);
    }
    return value;
  }

  private parseBlock(indent: number): unknown {
    const line = this.lines[this.index]!;
    if (line.content === "-" || line.content.startsWith("- ")) return this.parseSequence(indent);
    if (findMappingColon(line.content) >= 0) return this.parseMapping(indent);
    // A plain multi-line scalar block is not supported beyond one line; parse the scalar.
    this.index += 1;
    return parseYamlScalar(line.content, line.lineNumber);
  }

  private parseSequence(indent: number): unknown[] {
    const out: unknown[] = [];
    while (this.index < this.lines.length) {
      const line = this.lines[this.index]!;
      if (line.indent < indent) break;
      if (line.indent > indent) throw new Error(`Line ${line.lineNumber}: unexpected indentation inside a list.`);
      if (!(line.content === "-" || line.content.startsWith("- "))) break;
      const rest = line.content === "-" ? "" : line.content.slice(2).trim();
      this.index += 1;
      if (rest.length === 0) {
        // Nested block on following lines, or an empty item.
        const next = this.lines[this.index];
        if (!next || next.indent <= indent) {
          out.push(null);
        } else {
          out.push(this.parseBlock(next.indent));
        }
        continue;
      }
      const colon = findMappingColon(rest);
      if (colon >= 0 && !rest.startsWith("{") && !rest.startsWith("[")) {
        // Inline mapping item: "- key: value" with optional further keys at indent + 2.
        const key = parseYamlKey(rest.slice(0, colon).trim(), line.lineNumber);
        const valueText = rest.slice(colon + 1).trim();
        const object: Record<string, unknown> = {};
        if (valueText.length > 0) {
          object[key] = parseInlineValue(valueText, line.lineNumber, this);
        } else {
          const next = this.lines[this.index];
          if (next && next.indent > indent + 2) object[key] = this.parseBlock(next.indent);
          else if (next && next.indent === indent + 2 && (next.content.startsWith("- ") || next.content === "-")) object[key] = this.parseSequence(next.indent);
          else object[key] = null;
        }
        // Remaining keys of this mapping are indented to align after "- ".
        while (this.index < this.lines.length) {
          const nextLine = this.lines[this.index]!;
          if (nextLine.indent !== indent + 2) break;
          const nextColon = findMappingColon(nextLine.content);
          if (nextColon < 0) break;
          this.index += 1;
          const nestedKey = parseYamlKey(nextLine.content.slice(0, nextColon).trim(), nextLine.lineNumber);
          const nestedValueText = nextLine.content.slice(nextColon + 1).trim();
          if (nestedValueText.length > 0) {
            object[nestedKey] = parseInlineValue(nestedValueText, nextLine.lineNumber, this);
          } else {
            const following = this.lines[this.index];
            if (following && following.indent > nextLine.indent) object[nestedKey] = this.parseBlock(following.indent);
            else object[nestedKey] = null;
          }
        }
        out.push(object);
        continue;
      }
      out.push(parseInlineValue(rest, line.lineNumber, this));
    }
    return out;
  }

  private parseMapping(indent: number): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    while (this.index < this.lines.length) {
      const line = this.lines[this.index]!;
      if (line.indent < indent) break;
      if (line.indent > indent) throw new Error(`Line ${line.lineNumber}: unexpected indentation in a mapping.`);
      const colon = findMappingColon(line.content);
      if (colon < 0) break;
      const key = parseYamlKey(line.content.slice(0, colon).trim(), line.lineNumber);
      const rest = line.content.slice(colon + 1).trim();
      this.index += 1;
      if (rest.length === 0) {
        const next = this.lines[this.index];
        if (next && next.indent > indent) {
          out[key] = this.parseBlock(next.indent);
        } else if (next && next.indent === indent && (next.content === "-" || next.content.startsWith("- "))) {
          // YAML allows a sequence at the same indentation as its mapping key.
          out[key] = this.parseSequence(next.indent);
        } else {
          out[key] = null;
        }
      } else {
        out[key] = parseInlineValue(rest, line.lineNumber, this);
      }
    }
    return out;
  }

  /** Read a block scalar (| or >) starting at the current line index, or a multi-line flow list. */
  peekLines(): YamlLine[] {
    return this.lines;
  }

  currentIndex(): number {
    return this.index;
  }

  advance(): void {
    this.index += 1;
  }
}

/** Find the ": " (or trailing ":") that separates a mapping key from its value, ignoring quoted strings and flow collections. */
function findMappingColon(content: string): number {
  let inSingle = false;
  let inDouble = false;
  let depth = 0;
  for (let index = 0; index < content.length; index += 1) {
    const character = content[index]!;
    if (character === "'" && !inDouble) {
      if (inSingle && content[index + 1] === "'") {
        index += 1;
        continue;
      }
      inSingle = !inSingle;
      continue;
    }
    if (character === '"' && !inSingle) {
      if (inDouble && content[index - 1] === "\\") continue;
      inDouble = !inDouble;
      continue;
    }
    if (inSingle || inDouble) continue;
    if (character === "[" || character === "{") depth += 1;
    else if (character === "]" || character === "}") depth -= 1;
    else if (character === ":" && depth === 0) {
      const next = content[index + 1];
      if (next === undefined || next === " " || next === "\t") return index;
    }
  }
  return -1;
}

function parseYamlKey(raw: string, lineNumber: number): string {
  if (raw.length === 0) throw new Error(`Line ${lineNumber}: a mapping key is empty.`);
  if (raw.startsWith('"') || raw.startsWith("'")) return String(parseYamlScalar(raw, lineNumber));
  return raw;
}

function parseInlineValue(text: string, lineNumber: number, parser?: YamlParser): unknown {
  // Block scalar markers | or > (optionally with chomping indicators) consume following lines.
  if (/^[|>][+-]?$/.test(text) && parser) {
    return readBlockScalar(text, parser, lineNumber);
  }
  if (text.startsWith("[") || text.startsWith("{")) return parseFlow(text, lineNumber);
  return parseYamlScalar(text, lineNumber);
}

function readBlockScalar(marker: string, parser: YamlParser, lineNumber: number): string {
  const folded = marker.startsWith(">");
  const stripTrailingNewline = marker.endsWith("-");
  const lines = parser.peekLines();
  const start = parser.currentIndex();
  const baseIndent = start > 0 ? lines[start - 1]!.indent : 0;
  const collected: string[] = [];
  let blockIndent: number | null = null;
  let index = start;
  while (index < lines.length) {
    const line = lines[index]!;
    if (line.indent <= baseIndent) break;
    if (blockIndent === null) blockIndent = line.indent;
    collected.push(" ".repeat(Math.max(0, line.indent - blockIndent)) + line.content);
    index += 1;
  }
  if (index === start && parser.currentIndex() === start) {
    // Nothing more indented follows; treat as empty scalar.
    throw new Error(`Line ${lineNumber}: the block scalar "${marker}" has no indented content after it.`);
  }
  for (let consumed = start; consumed < index; consumed += 1) parser.advance();
  const joined = folded ? collected.join(" ").replace(/ ?\n ?/g, " ") : collected.join("\n");
  return stripTrailingNewline ? joined : `${joined}\n`;
}

function splitFlowItems(inner: string, lineNumber: number): string[] {
  const items: string[] = [];
  let current = "";
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  for (let index = 0; index < inner.length; index += 1) {
    const character = inner[index]!;
    if (character === "'" && !inDouble) {
      if (inSingle && inner[index + 1] === "'") {
        current += "''";
        index += 1;
        continue;
      }
      inSingle = !inSingle;
      current += character;
      continue;
    }
    if (character === '"' && !inSingle) {
      if (inDouble && inner[index - 1] === "\\") {
        current += character;
        continue;
      }
      inDouble = !inDouble;
      current += character;
      continue;
    }
    if (!inSingle && !inDouble) {
      if (character === "[" || character === "{") depth += 1;
      else if (character === "]" || character === "}") depth -= 1;
      else if (character === "," && depth === 0) {
        items.push(current);
        current = "";
        continue;
      }
    }
    current += character;
  }
  if (inSingle || inDouble) throw new Error(`Line ${lineNumber}: a quoted string is never closed.`);
  if (depth !== 0) throw new Error(`Line ${lineNumber}: flow brackets [ ] / { } aren't balanced.`);
  if (current.trim().length > 0 || items.length > 0) items.push(current);
  return items.map((item) => item.trim()).filter((item, index, all) => !(item.length === 0 && index === all.length - 1));
}

function parseFlow(text: string, lineNumber: number): unknown {
  const trimmed = text.trim();
  if (trimmed.startsWith("[")) {
    if (!trimmed.endsWith("]")) throw new Error(`Line ${lineNumber}: a flow list must end with ].`);
    const inner = trimmed.slice(1, -1).trim();
    if (inner.length === 0) return [];
    return splitFlowItems(inner, lineNumber).map((item) => (item.startsWith("[") || item.startsWith("{") ? parseFlow(item, lineNumber) : parseYamlScalar(item, lineNumber)));
  }
  if (trimmed.startsWith("{")) {
    if (!trimmed.endsWith("}")) throw new Error(`Line ${lineNumber}: a flow mapping must end with }.`);
    const inner = trimmed.slice(1, -1).trim();
    const out: Record<string, unknown> = {};
    if (inner.length === 0) return out;
    for (const item of splitFlowItems(inner, lineNumber)) {
      const colon = findMappingColon(`${item} `);
      if (colon < 0) throw new Error(`Line ${lineNumber}: "${item}" in a flow mapping needs a ": value".`);
      const key = parseYamlKey(item.slice(0, colon).trim(), lineNumber);
      const valueText = item.slice(colon + 1).trim();
      out[key] = valueText.length === 0 ? null : valueText.startsWith("[") || valueText.startsWith("{") ? parseFlow(valueText, lineNumber) : parseYamlScalar(valueText, lineNumber);
    }
    return out;
  }
  return parseYamlScalar(trimmed, lineNumber);
}

function parseYamlScalar(raw: string, lineNumber: number): unknown {
  const text = raw.trim();
  if (text.length === 0) return null;
  if (text.startsWith('"')) {
    if (!text.endsWith('"') || text.length < 2) throw new Error(`Line ${lineNumber}: a double-quoted string is never closed.`);
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`Line ${lineNumber}: the double-quoted string has an invalid escape sequence.`);
    }
  }
  if (text.startsWith("'")) {
    if (!text.endsWith("'") || text.length < 2) throw new Error(`Line ${lineNumber}: a single-quoted string is never closed.`);
    return text.slice(1, -1).replace(/''/g, "'");
  }
  if (text === "null" || text === "Null" || text === "NULL" || text === "~") return null;
  if (text === "true" || text === "True" || text === "TRUE") return true;
  if (text === "false" || text === "False" || text === "FALSE") return false;
  if (/^[-+]?\d+$/.test(text)) {
    const value = Number(text);
    return Number.isSafeInteger(value) ? value : text;
  }
  if (/^[-+]?(\d+\.\d*|\.\d+)(e[-+]?\d+)?$/i.test(text) || /^[-+]?\d+(e[-+]?\d+)$/i.test(text)) {
    const value = Number(text);
    return Number.isFinite(value) ? value : text;
  }
  if (/^0x[0-9a-f]+$/i.test(text)) return Number.parseInt(text.slice(2), 16);
  if (/^0o[0-7]+$/i.test(text)) return Number.parseInt(text.slice(2), 8);
  return text;
}

/** Parse a practical subset of YAML into a JSON-compatible value. */
export function parseYaml(text: string): unknown {
  const lines = toYamlLines(text);
  return new YamlParser(lines).parse();
}

/* ------------------------------------------------------------------ */
/* JSON ↔ XML                                                          */
/* ------------------------------------------------------------------ */

function escapeXmlText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeXmlAttribute(value: string): string {
  return escapeXmlText(value).replace(/"/g, "&quot;");
}

function validXmlName(name: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(name);
}

export interface XmlOptions {
  /** Root element name; defaults to "root". */
  rootName?: string;
  /** Prefix used for JSON keys that can't be XML element names (default "_"). */
  prefix?: string;
}

function xmlName(raw: string, prefix: string): string {
  if (validXmlName(raw)) return raw;
  const cleaned = `${prefix}${raw}`.replace(/[^A-Za-z0-9_.-]/g, "_");
  return validXmlName(cleaned) ? cleaned : `${prefix}_${cleaned}`;
}

function emitXmlNode(name: string, value: unknown, indent: number, prefix: string, lines: string[]): void {
  const pad = " ".repeat(indent);
  if (value === null || value === undefined) {
    lines.push(`${pad}<${name}/>`);
    return;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      lines.push(`${pad}<${name}/>`);
      return;
    }
    lines.push(`${pad}<${name}>`);
    for (const item of value) emitXmlNode("item", item, indent + 2, prefix, lines);
    lines.push(`${pad}</${name}>`);
    return;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) {
      lines.push(`${pad}<${name}/>`);
      return;
    }
    lines.push(`${pad}<${name}>`);
    for (const [key, item] of entries) {
      if (key.startsWith("@")) {
        // Attribute marker: handled by the parent when possible; otherwise emit as an element to stay lossless.
        emitXmlNode(xmlName(key.slice(1), prefix), item, indent + 2, prefix, lines);
      } else if (key === "#text") {
        lines.push(`${pad}  ${escapeXmlText(String(item ?? ""))}`);
      } else {
        emitXmlNode(xmlName(key, prefix), item, indent + 2, prefix, lines);
      }
    }
    lines.push(`${pad}</${name}>`);
    return;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    lines.push(`${pad}<${name}>${escapeXmlText(String(value))}</${name}>`);
    return;
  }
  lines.push(`${pad}<${name}>${escapeXmlText(String(value))}</${name}>`);
}

/**
 * Convert a JSON-compatible value to an XML string. Object keys starting with
 * "@" become attributes, "#text" becomes text content, and arrays repeat the
 * parent element's child as <item> elements.
 */
export function jsonToXml(value: unknown, options: XmlOptions = {}): string {
  const rootName = xmlName(options.rootName ?? "root", "_");
  const prefix = options.prefix ?? "_";
  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];
  // Special-case the root so it can carry attributes and text directly.
  if (isPlainObject(value)) {
    const attrs: string[] = [];
    const children: Array<[string, unknown]> = [];
    let text: string | null = null;
    for (const [key, item] of Object.entries(value)) {
      if (key.startsWith("@") && item !== null && typeof item !== "object") attrs.push(` ${xmlName(key.slice(1), "_")}="${escapeXmlAttribute(String(item))}"`);
      else if (key === "#text" && item !== null && typeof item !== "object") text = String(item);
      else children.push([key, item]);
    }
    const attrText = attrs.join("");
    if (children.length === 0) {
      lines.push(text !== null ? `<${rootName}${attrText}>${escapeXmlText(text)}</${rootName}>` : `<${rootName}${attrText}/>`);
    } else {
      lines.push(`<${rootName}${attrText}>`);
      if (text !== null) lines.push(`  ${escapeXmlText(text)}`);
      for (const [key, item] of children) emitXmlNode(xmlName(key, prefix), item, 2, prefix, lines);
      lines.push(`</${rootName}>`);
    }
  } else if (Array.isArray(value)) {
    lines.push(`<${rootName}>`);
    for (const item of value) emitXmlNode("item", item, 2, prefix, lines);
    lines.push(`</${rootName}>`);
  } else {
    lines.push(`<${rootName}>${escapeXmlText(value === null || value === undefined ? "" : String(value))}</${rootName}>`);
  }
  return `${lines.join("\n")}\n`;
}

function decodeXmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (whole: string, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return whole;
      return String.fromCodePoint(code);
    }
    const map: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
    return map[body.toLowerCase()] ?? whole;
  });
}

interface XmlNode {
  name: string;
  attributes: Record<string, string>;
  children: XmlNode[];
  text: string;
}

function parseXmlDocument(text: string): XmlNode {
  const source = text.replace(/^\uFEFF/, "").replace(/<\?xml[\s\S]*?\?>/g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_m, inner: string) => escapeXmlText(inner));
  let index = 0;
  const length = source.length;
  const stack: XmlNode[] = [];
  let root: XmlNode | null = null;
  const fail = (message: string): never => {
    const line = source.slice(0, index).split("\n").length;
    throw new Error(`Line ${line}: ${message}`);
  };
  while (index < length) {
    const lt = source.indexOf("<", index);
    if (lt < 0) {
      const tail = source.slice(index).trim();
      if (tail.length > 0 && stack.length > 0) stack[stack.length - 1]!.text += decodeXmlEntities(tail);
      break;
    }
    const textChunk = source.slice(index, lt);
    if (stack.length > 0 && textChunk.trim().length > 0) stack[stack.length - 1]!.text += decodeXmlEntities(textChunk.trim());
    index = lt;
    if (source.startsWith("</", index)) {
      const close = source.indexOf(">", index + 2);
      if (close < 0) fail("closing tag is never finished with >.");
      const name = source.slice(index + 2, close).trim();
      const node = stack.pop();
      if (!node) fail(`unexpected closing tag </${name}> with no open tag.`);
      if (node!.name !== name) fail(`closing tag </${name}> doesn't match the open <${node!.name}>.`);
      index = close + 1;
      continue;
    }
    if (source.startsWith("<!", index)) {
      const end = source.indexOf(">", index);
      if (end < 0) fail("declaration is never finished with >.");
      index = end + 1;
      continue;
    }
    // Find the closing ">" while skipping quoted attribute values (a ">" inside quotes is legal XML).
    let gt = index + 1;
    let quote: string | null = null;
    while (gt < length) {
      const character = source[gt]!;
      if (quote) {
        if (character === quote) quote = null;
      } else if (character === '"' || character === "'") {
        quote = character;
      } else if (character === ">") {
        break;
      }
      gt += 1;
    }
    if (gt >= length) fail("an opening tag is never finished with >.");
    let inner = source.slice(index + 1, gt);
    const selfClosing = inner.endsWith("/");
    if (selfClosing) inner = inner.slice(0, -1);
    const nameMatch = /^\s*([A-Za-z_][\w:.-]*)/.exec(inner);
    if (!nameMatch) fail("a tag name is missing after <.");
    const name = nameMatch![1]!;
    const attributes: Record<string, string> = {};
    const attributeSource = inner.slice(nameMatch![0].length);
    const attributeRegex = /([A-Za-z_][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
    let consumed = 0;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attributeRegex.exec(attributeSource)) !== null) {
      attributes[attrMatch[1]!] = decodeXmlEntities(attrMatch[3] ?? attrMatch[4] ?? "");
      consumed = attrMatch.index + attrMatch[0].length;
    }
    if (attributeSource.slice(consumed).trim().length > 0) fail(`malformed attribute in <${name}>.`);
    const node: XmlNode = { name, attributes, children: [], text: "" };
    if (stack.length > 0) stack[stack.length - 1]!.children.push(node);
    else if (root) fail("XML can only have one root element.");
    else root = node;
    if (!selfClosing) stack.push(node);
    index = gt + 1;
  }
  if (stack.length > 0) fail(`the tag <${stack[stack.length - 1]!.name}> is never closed.`);
  if (!root) fail("no XML elements were found.");
  return root!;
}

function xmlNodeToJson(node: XmlNode, preserveOrderArray: boolean): unknown {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node.attributes)) result[`@${key}`] = value;
  const text = node.text.trim();
  if (node.children.length === 0) {
    if (Object.keys(result).length === 0) return text.length > 0 ? text : null;
    if (text.length > 0) result["#text"] = text;
    return result;
  }
  if (text.length > 0) result["#text"] = text;
  const groups = new Map<string, XmlNode[]>();
  for (const child of node.children) {
    const list = groups.get(child.name) ?? [];
    list.push(child);
    groups.set(child.name, list);
  }
  for (const [key, nodes] of groups) {
    if (nodes.length === 1) result[key] = xmlNodeToJson(nodes[0]!, preserveOrderArray);
    else result[key] = nodes.map((entry) => xmlNodeToJson(entry, preserveOrderArray));
  }
  void preserveOrderArray;
  return result;
}

/** Parse an XML document into a JSON-compatible value. Attributes use the "@name" prefix and mixed text uses "#text". */
export function xmlToJson(text: string): unknown {
  const root = parseXmlDocument(text);
  const converted = xmlNodeToJson(root, false);
  return { [root.name]: converted };
}

/* ------------------------------------------------------------------ */
/* CSV → JSON / XML                                                 */
/* ------------------------------------------------------------------ */

export interface CsvConvertOptions {
  delimiter?: "," | ";" | "\t";
  header?: boolean;
}

function splitCsvRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let index = 0;
  const source = text.replace(/^\uFEFF/, "");
  while (index < source.length) {
    const character = source[index]!;
    if (inQuotes) {
      if (character === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        index += 1;
        continue;
      }
      field += character;
      index += 1;
      continue;
    }
    if (character === '"' && field.length === 0) {
      inQuotes = true;
      index += 1;
      continue;
    }
    if (character === delimiter) {
      row.push(field);
      field = "";
      index += 1;
      continue;
    }
    if (character === "\r" || character === "\n") {
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      index += 1;
      continue;
    }
    field += character;
    index += 1;
  }
  if (inQuotes) throw new Error("A quoted CSV field is never closed.");
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function csvCoerce(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed.length === 0) return "";
  if (/^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(trimmed) && Number.isFinite(Number(trimmed))) return Number(trimmed);
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (trimmed === "null") return null;
  return text;
}

/** Convert CSV text into an array of objects (header row required) or arrays (header: false). */
export function csvToJson(text: string, options: CsvConvertOptions = {}): unknown {
  const rows = splitCsvRows(text, options.delimiter ?? ",");
  if (rows.length === 0) return [];
  const useHeader = options.header ?? true;
  if (!useHeader) return rows.map((row) => row.map((cell) => csvCoerce(cell)));
  const headers = rows[0]!.map((header, index) => header.trim() || `Column ${index + 1}`);
  return rows.slice(1).map((row) => {
    const object: Record<string, unknown> = {};
    headers.forEach((header, index) => {
      object[header] = csvCoerce(row[index] ?? "");
    });
    return object;
  });
}

/** Convert CSV text to an XML document: a <rows> root holding one <row> per record with a column-named element per cell. */
export function csvToXml(text: string, options: CsvConvertOptions = {}): string {
  const rows = splitCsvRows(text, options.delimiter ?? ",");
  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];
  if (rows.length === 0) {
    lines.push("<rows/>");
    return `${lines.join("\n")}\n`;
  }
  const useHeader = options.header ?? true;
  const headers = useHeader ? rows[0]!.map((header, index) => header.trim() || `Column ${index + 1}`) : rows[0]!.map((_, index) => `Column ${index + 1}`);
  const dataRows = useHeader ? rows.slice(1) : rows;
  if (dataRows.length === 0) {
    lines.push("<rows/>");
    return `${lines.join("\n")}\n`;
  }
  lines.push("<rows>");
  for (const row of dataRows) {
    lines.push("  <row>");
    headers.forEach((header, index) => {
      const cell = csvCoerce(row[index] ?? "");
      const cellName = xmlName(header, "_");
      lines.push(`    <${cellName}>${escapeXmlText(cell === null ? "" : String(cell))}</${cellName}>`);
    });
    lines.push("  </row>");
  }
  lines.push("</rows>");
  return `${lines.join("\n")}\n`;
}

/** Convert a JSON array of objects (or arrays) into CSV text with header and quoting. */
export function jsonToCsv(value: unknown, delimiter = ","): string {
  if (!Array.isArray(value)) throw new Error("CSV export needs a JSON array of objects or arrays.");
  if (value.length === 0) return "";
  const quote = (cell: unknown): string => {
    const text = cell === null || cell === undefined ? "" : typeof cell === "object" ? JSON.stringify(cell) : String(cell);
    return /["\n\r]/.test(text) || text.includes(delimiter) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  if (value.every((item) => Array.isArray(item))) {
    return `${(value as unknown[][]).map((row) => row.map(quote).join(delimiter)).join("\r\n")}\r\n`;
  }
  if (!value.every((item) => isPlainObject(item))) throw new Error("CSV export needs every item to be an object or an array.");
  const headers: string[] = [];
  for (const item of value as Array<Record<string, unknown>>) {
    for (const key of Object.keys(item)) if (!headers.includes(key)) headers.push(key);
  }
  const lines = [headers.map(quote).join(delimiter)];
  for (const item of value as Array<Record<string, unknown>>) {
    lines.push(headers.map((header) => quote(item[header])).join(delimiter));
  }
  return `${lines.join("\r\n")}\r\n`;
}

/* ------------------------------------------------------------------ */
/* JSON → SQL INSERT statements                                        */
/* ------------------------------------------------------------------ */

/** Turn a JSON array of objects into SQL INSERT statements. */
export function jsonToSql(value: unknown, tableName = "items"): string {
  if (!Array.isArray(value) || value.length === 0) throw new Error("SQL export needs a non-empty JSON array of objects.");
  if (!value.every((item) => isPlainObject(item))) throw new Error("SQL export needs every array item to be a JSON object.");
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(tableName)) throw new Error("Table name must start with a letter or underscore and use only letters, digits and underscores.");
  const headers: string[] = [];
  for (const item of value as Array<Record<string, unknown>>) {
    for (const key of Object.keys(item)) if (!headers.includes(key)) headers.push(key);
  }
  const sqlValue = (item: unknown): string => {
    if (item === null || item === undefined) return "NULL";
    if (typeof item === "number") return Number.isFinite(item) ? String(item) : "NULL";
    if (typeof item === "boolean") return item ? "TRUE" : "FALSE";
    if (typeof item === "object") return `'${JSON.stringify(item).replace(/'/g, "''")}'`;
    return `'${String(item).replace(/'/g, "''")}'`;
  };
  const columnList = headers.map((header) => `"${header.replace(/"/g, '""')}"`).join(", ");
  const lines = (value as Array<Record<string, unknown>>).map((item) => {
    const values = headers.map((header) => sqlValue(item[header])).join(", ");
    return `INSERT INTO "${tableName}" (${columnList}) VALUES (${values});`;
  });
  return `${lines.join("\n")}\n`;
}

/** Split CSV rows into chunks by row count, returning each chunk as CSV text. */
export function splitCsvByRows(text: string, rowsPerChunk: number, delimiter = ","): string[] {
  const rows = splitCsvRows(text, delimiter);
  if (rows.length === 0) return [];
  if (!Number.isInteger(rowsPerChunk) || rowsPerChunk < 1) throw new Error("Rows per file must be a whole number of at least 1.");
  const quote = (cell: string): string => (/["\n\r]/.test(cell) || cell.includes(delimiter) ? `"${cell.replace(/"/g, '""')}"` : cell);
  const header = rows[0]!;
  const chunks: string[] = [];
  for (let index = 1; index < rows.length; index += rowsPerChunk) {
    const body = rows.slice(index, index + rowsPerChunk);
    chunks.push(`${[header, ...body].map((row) => row.map(quote).join(delimiter)).join("\r\n")}\r\n`);
  }
  return chunks;
}
