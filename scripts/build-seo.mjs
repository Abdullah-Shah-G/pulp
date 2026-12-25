// Emit static HTML entry points and crawler files for every public route.
//
// Each tool and information page gets a real directory index.html carrying its
// own title, description and canonical URL, so a direct visit or crawler sees
// the right metadata before the single-page app boots (and GitHub Pages answers
// with 200 rather than a 404 fallback). The same app bundle powers every page.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP_NAME = "All For One";
const SITE_ORIGIN = "https://abdullah-shah-g.github.io";
const SITE_BASE = "/pulp/";
const SITE_URL = `${SITE_ORIGIN}${SITE_BASE}`;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");

const indexHtml = await readFile(path.join(dist, "index.html"), "utf8");
const registry = await readFile(path.join(root, "src", "tools", "registry.ts"), "utf8");
const pagesData = JSON.parse(await readFile(path.join(root, "src", "content", "pages.json"), "utf8"));

const toolPattern =
  /\{\s*slug:\s*"([^"]+)",\s*title:\s*"([^"]+)",\s*tagline:\s*"([^"]+)",\s*category:\s*"[^"]+",/g;
const tools = [...registry.matchAll(toolPattern)].map((match) => ({
  slug: match[1],
  title: match[2],
  tagline: match[3],
}));
if (tools.length !== 38) {
  throw new Error(`Expected 38 tools in src/tools/registry.ts, parsed ${tools.length}.`);
}

const escapeHtml = (value) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const escapeAttr = (value) => escapeHtml(value).replaceAll('"', "&quot;");

/** Rewrite the per-route text metadata fields and prove each replacement landed. */
function renderRoutePage(meta) {
  const title = escapeHtml(meta.title);
  const description = escapeAttr(meta.description);
  const canonical = escapeAttr(meta.canonical);
  let html = indexHtml;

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
  const html = renderRoutePage(meta);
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
  await writeRoute(page.slug, renderRoutePage(meta));
  routeEntries.push({ loc: canonical, lastmod: pagesData.updated });
}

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

console.log(
  `seo files written: ${tools.length} tool pages, ${pagesData.pages.length} info pages, sitemap (${routeEntries.length + 1} URLs), robots.txt`,
);
