/**
 * Regex testing helpers: compile a JS-flavoured pattern with flags, collect
 * matches with capture groups (bounded so a runaway pattern can't freeze the
 * tab forever), highlight segments and apply a replacement preview.
 * Pure string/RegExp logic, no DOM.
 */

export const REGEX_MAX_INPUT = 100_000;
export const REGEX_MAX_MATCHES = 500;

export interface RegexFlags {
  global: boolean;
  ignoreCase: boolean;
  multiline: boolean;
  dotAll: boolean;
  unicode: boolean;
}

export const DEFAULT_FLAGS: RegexFlags = {
  global: true,
  ignoreCase: false,
  multiline: false,
  dotAll: false,
  unicode: false,
};

export function flagString(flags: RegexFlags): string {
  return `${flags.global ? "g" : ""}${flags.ignoreCase ? "i" : ""}${flags.multiline ? "m" : ""}${flags.dotAll ? "s" : ""}${flags.unicode ? "u" : ""}`;
}

export interface CompiledRegex {
  regex: RegExp | null;
  error: string | null;
}

/** Compile a pattern; returns a friendly error instead of throwing. */
export function compileRegex(pattern: string, flags: RegexFlags): CompiledRegex {
  if (pattern.length === 0) return { regex: null, error: null };
  try {
    return { regex: new RegExp(pattern, flagString(flags)), error: null };
  } catch (caught) {
    return { regex: null, error: caught instanceof Error ? caught.message : "Invalid regular expression." };
  }
}

export interface RegexMatch {
  /** Zero-based index in the input text. */
  index: number;
  /** Matched text. */
  value: string;
  /** Capture groups, `undefined` for groups that didn't participate. */
  groups: Array<string | undefined>;
}

export interface MatchOutcome {
  matches: RegexMatch[];
  error: string | null;
  /** True when the match cap was hit. */
  truncated: boolean;
  elapsedMs: number;
}

/** Collect matches. Zero-length matches advance by one code unit to avoid infinite loops. */
export function findMatches(pattern: string, flags: RegexFlags, text: string, limit = REGEX_MAX_MATCHES): MatchOutcome {
  const started = typeof performance !== "undefined" ? performance.now() : Date.now();
  const { regex, error } = compileRegex(pattern, flags);
  if (error || !regex) return { matches: [], error, truncated: false, elapsedMs: 0 };
  const safeLimit = Math.max(1, Math.min(REGEX_MAX_MATCHES, Math.floor(limit)));
  const input = text.length > REGEX_MAX_INPUT ? text.slice(0, REGEX_MAX_INPUT) : text;
  // Matching and highlighting always need global iteration for multiple hits.
  const flagsForScan = flagString({ ...flags, global: true });
  let scan: RegExp;
  try {
    scan = new RegExp(regex.source, flagsForScan);
  } catch {
    scan = new RegExp(regex.source, flagsForScan.includes("u") ? flagsForScan : `${flagsForScan}u`);
  }
  const matches: RegexMatch[] = [];
  let truncated = false;
  if (scan.source === "(?:)" || regex.source.length === 0) {
    return { matches, error: null, truncated: false, elapsedMs: 0 };
  }
  let guard = 0;
  const maxSteps = Math.max(1000, input.length * 4);
  while (guard < maxSteps) {
    guard += 1;
    const found = scan.exec(input);
    if (!found) break;
    matches.push({ index: found.index, value: found[0], groups: found.slice(1) });
    if (found[0].length === 0) {
      const next = scan.lastIndex + 1;
      // Advancing past the end terminates the loop and avoids a stuck zero-length match.
      if (next > input.length) break;
      scan.lastIndex = next;
    }
    if (matches.length >= safeLimit) {
      // Check whether another match exists beyond the cap.
      if (scan.exec(input)) truncated = true;
      break;
    }
  }
  const ended = typeof performance !== "undefined" ? performance.now() : Date.now();
  return { matches, error: null, truncated, elapsedMs: Math.max(0, ended - started) };
}

export interface HighlightSegment {
  text: string;
  matchIndex: number | null;
}

/** Split text into plain and matched segments (matches sorted, non-overlapping). */
export function highlightSegments(text: string, matches: ReadonlyArray<Pick<RegexMatch, "index" | "value">>): HighlightSegment[] {
  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index]!;
    if (match.index < cursor) continue;
    if (match.index > cursor) segments.push({ text: text.slice(cursor, match.index), matchIndex: null });
    if (match.value.length > 0) {
      segments.push({ text: match.value, matchIndex: index });
    }
    cursor = match.index + match.value.length;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), matchIndex: null });
  return segments;
}

export interface ReplaceOutcome {
  result: string;
  count: number;
  error: string | null;
}

/** Preview `text.replace(regex, replacement)` using the global flag. */
export function replaceMatches(pattern: string, flags: RegexFlags, text: string, replacement: string): ReplaceOutcome {
  const { regex, error } = compileRegex(pattern, { ...flags, global: true });
  if (error || !regex) return { result: text, count: 0, error };
  let count = 0;
  try {
    const result = text.replace(regex, (...args: unknown[]) => {
      count += 1;
      // The last argument is the full input; substitute $&, $1..$99, $$ manually via replacement token expansion.
      return expandReplacement(replacement, args);
    });
    return { result, count, error: null };
  } catch (caught) {
    return { result: text, count: 0, error: caught instanceof Error ? caught.message : "Replacement failed." };
  }
}

function expandReplacement(replacement: string, args: unknown[]): string {
  // args: match, p1..pn, offset(number), string, [groups]
  let groupCount = 0;
  while (groupCount + 1 < args.length && typeof args[1 + groupCount] !== "number") groupCount += 1;
  const groups = args.slice(1, 1 + groupCount);
  const whole = String(args[0] ?? "");
  return replacement.replace(/\$(\$|&|\d{1,2})/g, (_all, token: string) => {
    if (token === "$") return "$";
    if (token === "&") return whole;
    const number = Number(token);
    if (number === 0) return whole;
    const captured = groups[number - 1];
    return captured === undefined ? "" : String(captured);
  });
}

/** Heuristic warning for patterns that commonly cause catastrophic backtracking. */
export function backtrackingHint(pattern: string): string | null {
  // Nested quantifiers such as (a+)+, (.*)*, ([a-z]+)+ or repeated alternations with quantifiers.
  if (/\([^()]*[+*][^()]*\)[+*{]/.test(pattern)) {
    return "This pattern contains a nested quantifier like (a+)+ — it can hang on long non-matching input. Make the inner part more specific or anchor the pattern.";
  }
  if (/\([^()]*\|[^()]*\)[+*]/.test(pattern)) {
    return "A repeated alternation like (a|b)+ can be slow on long failing input; consider simplifying it.";
  }
  return null;
}

export interface RegexPreset {
  id: string;
  label: string;
  pattern: string;
  flags: Partial<RegexFlags>;
  sample: string;
}

export const REGEX_PRESETS: RegexPreset[] = [
  {
    id: "email",
    label: "Email address",
    pattern: "[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}",
    flags: {},
    sample: "Write to hello@allforone.dev or support@example.co.uk — not a@b.",
  },
  {
    id: "url",
    label: "HTTP(S) URL",
    pattern: "https?:\\/\\/[^\\s<>\"']+",
    flags: {},
    sample: "Docs at https://abdullah-shah-g.github.io/pulp/ and http://example.com/path?x=1#top",
  },
  {
    id: "date",
    label: "ISO date (YYYY-MM-DD)",
    pattern: "\\b(\\d{4})-(\\d{2})-(\\d{2})\\b",
    flags: {},
    sample: "Released 2026-12-25; previous tags were 2025-01-09 and 2024-11-30.",
  },
  {
    id: "ipv4",
    label: "IPv4 address",
    pattern: "\\b(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)(?:\\.(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)){3}\\b",
    flags: {},
    sample: "Gateway 192.168.1.1, DNS 8.8.8.8 and a bad one 999.1.2.3.",
  },
  {
    id: "color",
    label: "Hex colour",
    pattern: "#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\\b",
    flags: {},
    sample: "Ink #0c100f, paper #f4f1e6, orange #ff5a36, short #6ec and #xyz.",
  },
  {
    id: "duplicate-words",
    label: "Repeated word",
    pattern: "\\b(\\w+)\\s+\\1\\b",
    flags: { ignoreCase: true },
    sample: "This is is a test of the the repeated word finder.",
  },
  {
    id: "phone",
    label: "UK phone (loose)",
    pattern: "(?:\\+44\\s?|0)(?:\\d\\s?){9,10}",
    flags: {},
    sample: "Call 020 7946 0958 or +44 7700 900123, not 12345.",
  },
];

export function presetFlags(preset: RegexPreset): RegexFlags {
  return { ...DEFAULT_FLAGS, ...preset.flags };
}
