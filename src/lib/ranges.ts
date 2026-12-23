/**
 * Parse a human page-range expression such as "1-3, 5, 8-", "even", "odd",
 * "all" or "last" into 1-based page numbers. Order is preserved and duplicates
 * are allowed (asking for "2, 2" duplicates page 2). Throws an Error with a
 * sentence that can be shown directly to the user.
 */
export function parseRangeList(input: string, pageCount: number): number[] {
  if (!Number.isInteger(pageCount) || pageCount < 1) {
    throw new Error("This PDF has no pages to select.");
  }
  const trimmed = input.trim();
  if (trimmed === "") {
    throw new Error("Enter a page range such as 1-3, 5 — or type “all”.");
  }

  const allPages = () => Array.from({ length: pageCount }, (_, index) => index + 1);
  const tokens = trimmed
    .toLowerCase()
    .split(/[,\s]+/)
    .filter(Boolean);
  const pages: number[] = [];

  for (const token of tokens) {
    if (token === "all") {
      pages.push(...allPages());
      continue;
    }
    if (token === "even") {
      for (let page = 2; page <= pageCount; page += 2) pages.push(page);
      continue;
    }
    if (token === "odd") {
      for (let page = 1; page <= pageCount; page += 2) pages.push(page);
      continue;
    }
    if (token === "last") {
      pages.push(pageCount);
      continue;
    }

    const single = /^(\d+)$/.exec(token);
    if (single) {
      const page = Number(single[1]);
      assertInRange(page, pageCount);
      pages.push(page);
      continue;
    }

    // "3-", "-4" or "2-6"
    const range = /^(\d*)-(\d*)$/.exec(token);
    if (range && (range[1] !== "" || range[2] !== "")) {
      const start = range[1] === "" ? 1 : Number(range[1]);
      const end = range[2] === "" ? pageCount : Number(range[2]);
      assertInRange(start, pageCount, token);
      assertInRange(end, pageCount, token);
      if (start > end) {
        throw new Error(`“${token}” runs backwards — write ${end}-${start} instead.`);
      }
      for (let page = start; page <= end; page += 1) pages.push(page);
      continue;
    }

    throw new Error(`“${token}” isn't a page number or range like 1-3.`);
  }

  if (pages.length === 0) {
    throw new Error("That range didn't select any pages.");
  }
  return pages;
}

function assertInRange(page: number, pageCount: number, token?: string): void {
  if (!Number.isInteger(page) || page < 1 || page > pageCount) {
    const label = token ? `“${token}”` : `Page ${page}`;
    throw new Error(
      `${label} is outside this document, which has ${pageCount} ${pageCount === 1 ? "page" : "pages"} (1-${pageCount}).`,
    );
  }
}

/**
 * Split a multi-line (or semicolon-separated) list of range specs into groups.
 * Each group becomes its own PDF when splitting. Blank lines are ignored.
 */
export function splitRangeGroups(input: string): string[] {
  return input
    .split(/[\n;]+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/** Compact a sorted-ish list of page numbers into "1-3, 5, 8-9" for summaries. */
export function formatPageList(pages: number[]): string {
  if (pages.length === 0) return "";
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const parts: string[] = [];
  let start = sorted[0]!;
  let previous = start;
  const flush = () => {
    parts.push(start === previous ? `${start}` : `${start}-${previous}`);
  };
  for (let index = 1; index < sorted.length; index += 1) {
    const page = sorted[index]!;
    if (page === previous + 1) {
      previous = page;
    } else {
      flush();
      start = page;
      previous = page;
    }
  }
  flush();
  return parts.join(", ");
}
