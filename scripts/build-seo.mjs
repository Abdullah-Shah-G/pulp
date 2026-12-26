// Emit static HTML entry points and crawler files for every public route.
//
// Each tool and information page gets a real directory index.html carrying its
// own title, description and canonical URL, so a direct visit or crawler sees
// the right metadata before the single-page app boots (and GitHub Pages answers
// with 200 rather than a 404 fallback). The same app bundle powers every page.
//
// The home shell and every route page also carry a small semantic fallback
// inside #root (heading, description, links) so a crawler or reader without
// JavaScript still gets the page's subject and a way around. React replaces it
// on boot. llms.txt gives AI answer engines the same map in plain Markdown.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP_NAME = "All For One";
const APP_DESCRIPTION =
  "All For One is a local toolbox for images, PDFs, documents, text and everyday files. Everything runs in your browser: nothing is uploaded, and it works offline.";
const SITE_ORIGIN = "https://abdullah-shah-g.github.io";
const SITE_BASE = "/pulp/";
const SITE_URL = `${SITE_ORIGIN}${SITE_BASE}`;
const REPO_URL = "https://github.com/Abdullah-Shah-G/pulp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");

const baseHtml = await readFile(path.join(dist, "index.html"), "utf8");
const registry = await readFile(path.join(root, "src", "tools", "registry.ts"), "utf8");
const pagesData = JSON.parse(await readFile(path.join(root, "src", "content", "pages.json"), "utf8"));

const CATEGORY_LABELS = {
  image: "Image studio",
  pdf: "PDF workshop",
  docs: "Documents & sheets",
  dev: "Text & code",
  everyday: "Everyday",
};

const toolPattern =
  /\{\s*slug:\s*"([^"]+)",\s*title:\s*"([^"]+)",\s*tagline:\s*"([^"]+)",\s*category:\s*"([^"]+)",/g;
const tools = [...registry.matchAll(toolPattern)].map((match) => ({
  slug: match[1],
  title: match[2],
  tagline: match[3],
  category: match[4],
}));
if (tools.length !== 62) {
  throw new Error(`Expected 62 tools in src/tools/registry.ts, parsed ${tools.length}.`);
}
for (const tool of tools) {
  if (!(tool.category in CATEGORY_LABELS)) {
    throw new Error(`Unknown category "${tool.category}" for tool "${tool.slug}".`);
  }
}

const escapeHtml = (value) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const escapeAttr = (value) => escapeHtml(value).replaceAll('"', "&quot;");

/** Rewrite the per-route text metadata fields and prove each replacement landed. */
function renderRoutePage(meta) {
  const title = escapeHtml(meta.title);
  const description = escapeAttr(meta.description);
  const canonical = escapeAttr(meta.canonical);
  let html = baseHtml;

  html = html.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${title}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/>/,
    () => `<meta name="description" content="${description}" />`,
  );
  html = html.replace(
    /<link rel="canonical" href="[^"]*" \/>/,
    () => `<link rel="canonical" href="${canonical}" />`,
  );

  // Open Graph / Twitter cards follow the route; the preview image stays the
  // same site-wide 1200x630 card.
  const social = [
    [`<meta property="og:title" content="${title}" />`, /<meta property="og:title" content="[^"]*" \/>/],
    [`<meta property="og:description" content="${description}" />`, /<meta property="og:description" content="[^"]*" \/>/],
    [`<meta property="og:url" content="${canonical}" />`, /<meta property="og:url" content="[^"]*" \/>/],
    [`<meta name="twitter:title" content="${title}" />`, /<meta name="twitter:title" content="[^"]*" \/>/],
    [`<meta name="twitter:description" content="${description}" />`, /<meta name="twitter:description" content="[^"]*" \/>/],
  ];
  for (const [tag, pattern] of social) {
    html = html.replace(pattern, () => tag);
    if (!html.includes(tag)) throw new Error(`Social metadata replacement failed for ${meta.canonical}: ${tag}`);
  }

  if (
    !html.includes(`<title>${title}</title>`) ||
    !html.includes(`content="${description}" />`) ||
    !html.includes(`rel="canonical" href="${canonical}" />`)
  ) {
    throw new Error(`Metadata replacement failed for ${meta.canonical}.`);
  }
  return html;
}

/**
 * Semantic fallback rendered inside #root until React boots. It reuses CSS
 * classes already present in the app stylesheet (Tailwind only emits classes it
 * sees in src/, so new utility classes must not be invented here) and uses only
 * relative links so it works at both / and /pulp/.
 */
function fallbackMarkup({ title, description, detail, primaryHref, primaryLabel, secondaryHref, secondaryLabel, eyebrow }) {
  return (
    `<article class="mx-auto max-w-[1400px] px-5 pb-8 pt-10 md:px-8 md:pt-14">` +
    `<div class="max-w-3xl">` +
    `<p class="eyebrow flex items-center gap-3"><span aria-hidden="true" class="h-px w-8 bg-flame"></span>${escapeHtml(eyebrow)}</p>` +
    `<h1 class="mt-5 font-display text-[clamp(2.4rem,5vw,4rem)] font-extrabold leading-[0.95] tracking-[-0.045em] text-paper">${escapeHtml(title)}</h1>` +
    `<div class="info-prose panel mt-8 p-5 sm:p-8">` +
    `<p>${escapeHtml(description)}</p>` +
    (detail ? `<p>${escapeHtml(detail)}</p>` : "") +
    `<div class="mt-7 flex flex-wrap gap-3">` +
    `<a class="btn btn-primary" href="${primaryHref}">${escapeHtml(primaryLabel)}</a>` +
    `<a class="btn btn-secondary" href="${secondaryHref}">${escapeHtml(secondaryLabel)}</a>` +
    `</div>` +
    `<noscript><p>All For One runs entirely in your browser tab. Enable JavaScript to use the tools; no files are uploaded.</p></noscript>` +
    `</div></div></article>`
  );
}

function injectFallback(html, markup) {
  const placeholder = '<div id="root"></div>';
  if (!html.includes(placeholder)) {
    throw new Error("dist/index.html is missing the empty #root container for the static fallback.");
  }
  return html.replace(placeholder, () => `<div id="root">${markup}</div>`);
}

async function writeRoute(relativeDir, html) {
  const dir = path.join(dist, ...relativeDir.split("/"));
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "index.html"), html);
}

const routeEntries = [];

for (const tool of tools) {
  const canonical = `${SITE_URL}tools/${tool.slug}/`;
  const meta = {
    title: `${tool.title} — ${APP_NAME}`,
    description: `${tool.tagline} Runs entirely in your browser — no uploads, no account.`,
    canonical,
  };
  const fallback = fallbackMarkup({
    title: tool.title,
    description: tool.tagline,
    detail:
      "Runs entirely in your browser — no uploads, no account. Enable JavaScript to open this tool; your files are processed on this device and never leave this tab.",
    primaryHref: "../../",
    primaryLabel: `Browse all ${tools.length} tools`,
    secondaryHref: "../../privacy/",
    secondaryLabel: "Privacy",
    eyebrow: `${APP_NAME} · ${CATEGORY_LABELS[tool.category]}`,
  });
  const html = injectFallback(renderRoutePage(meta), fallback);
  await writeRoute(`tools/${tool.slug}`, html);
  routeEntries.push({ loc: canonical, lastmod: null });
}

for (const page of pagesData.pages) {
  const canonical = `${SITE_URL}${page.slug}/`;
  const meta = {
    title: `${page.title} — ${APP_NAME}`,
    description: page.description,
    canonical,
  };
  const secondary =
    page.slug === "privacy"
      ? { href: "../terms/", label: "Terms of use" }
      : { href: "../privacy/", label: "Privacy" };
  const fallback = fallbackMarkup({
    title: page.title,
    description: page.description,
    detail:
      "All For One is a free, on-device toolbox for images, PDFs, documents, text and everyday files. The full information page is rendered by the app; enable JavaScript to read it in place.",
    primaryHref: "../",
    primaryLabel: `Browse all ${tools.length} tools`,
    secondaryHref: secondary.href,
    secondaryLabel: secondary.label,
    eyebrow: `${APP_NAME} · information`,
  });
  await writeRoute(page.slug, injectFallback(renderRoutePage(meta), fallback));
  routeEntries.push({ loc: canonical, lastmod: pagesData.updated });
}

// Write the home shell back with its own fallback so it, and the 404.html copy
// the Pages workflow makes, also carry readable content before the app boots.
const homeFallback = fallbackMarkup({
  title: APP_NAME,
  description: APP_DESCRIPTION,
  detail: `${tools.length} tools for images, PDFs, documents, text and everyday files. Every tool runs on your device: no uploads, no account, and it works offline after the first visit.`,
  primaryHref: "./privacy/",
  primaryLabel: "Read the privacy note",
  secondaryHref: "./about/",
  secondaryLabel: "About All For One",
  eyebrow: "All For One · local toolbox",
});
await writeFile(path.join(dist, "index.html"), injectFallback(baseHtml, homeFallback));

const sitemapEntries = [{ loc: SITE_URL, lastmod: null }, ...routeEntries]
  .map(({ loc, lastmod }) => {
    const parts = [`    <loc>${escapeHtml(loc)}</loc>`];
    if (lastmod) parts.push(`    <lastmod>${escapeHtml(lastmod)}</lastmod>`);
    return `  <url>\n${parts.join("\n")}\n  </url>`;
  })
  .join("\n");

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapEntries}
</urlset>
`;
await writeFile(path.join(dist, "sitemap.xml"), sitemap);

const robots = `User-agent: *
Allow: /

Sitemap: ${SITE_URL}sitemap.xml
`;
await writeFile(path.join(dist, "robots.txt"), robots);

// llms.txt: a plain-Markdown map for AI answer engines and chat crawlers that
// read a site's public pages without executing JavaScript. Google Search does
// not use llms.txt, so this complements (never replaces) the HTML + sitemap.
const toolSections = Object.entries(CATEGORY_LABELS).map(([id, label]) => {
  const lines = tools
    .filter((tool) => tool.category === id)
    .map((tool) => `- [${tool.title}](${SITE_URL}tools/${tool.slug}/): ${tool.tagline}`);
  return `### ${label} (${lines.length})\n\n${lines.join("\n")}`;
});
const infoLines = [
  `- [Home](${SITE_URL}): All For One local toolbox — ${tools.length} on-device tools`,
  ...pagesData.pages.map((page) => `- [${page.title}](${SITE_URL}${page.slug}/): ${page.description}`),
];
const llms = `# ${APP_NAME}

> ${APP_DESCRIPTION}

All For One is a free, open-source, client-only toolbox with ${tools.length} tools across five categories. Every tool runs in the browser tab: no All For One server, no account, no analytics, no upload. The public site is supported by advertising served by Google AdSense and its partners; the [Privacy page](${SITE_URL}privacy/) explains the cookies, third-party vendors and opt-outs that involves. The toolbox bundles its fonts and ships no CDN, no WASM and no remote models.

## Tools

${toolSections.join("\n\n")}

## Information

${infoLines.join("\n")}

## Optional

- [Source code](${REPO_URL}): MIT-licensed source on GitHub
- [Issue tracker](${REPO_URL}/issues): bug reports and tool requests
- [Privacy](${SITE_URL}privacy/): what stays on your device and how Google ads use cookies
- [Terms of use](${SITE_URL}terms/): plain-language terms
- [Accessibility](${SITE_URL}accessibility/): accessibility status and known limits
`;
if (llms.includes("undefined") || llms.includes("[object")) {
  throw new Error("llms.txt generation produced invalid values.");
}
await writeFile(path.join(dist, "llms.txt"), llms);

console.log(
  `seo files written: ${tools.length} tool pages, ${pagesData.pages.length} info pages, sitemap (${routeEntries.length + 1} URLs), robots.txt, llms.txt, static fallback HTML`,
);
