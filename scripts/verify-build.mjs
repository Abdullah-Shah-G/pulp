// Post-build guard: check that dist/ is a working, installable PWA and a
// crawlable public website for All For One.
// Usage: node scripts/verify-build.mjs [expectedBase]   (e.g. / or /pulp/)
import { createHash } from "node:crypto";
import { access, readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
let base = process.argv[2] || "/";
if (!base.startsWith("/")) base = `/${base}`;
if (!base.endsWith("/")) base = `${base}/`;

const SHELL_BUDGET_BYTES = 1.5 * 1024 * 1024;
const APP_NAME = "All For One";
const HOME_TITLE = "All For One — local toolbox";
const SITE_URL = "https://abdullah-shah-g.github.io/pulp/";

const failures = [];
function check(label, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures.push(label);
}

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

function distFile(relative) {
  return path.join(dist, ...relative.split("/"));
}

function pngDimensions(bytes) {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 24 || signature.some((value, index) => bytes[index] !== value)) return null;
  if (bytes.readUInt32BE(12) !== 0x49484452) return null; // "IHDR"
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

const escapeHtml = (value) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const escapeAttr = (value) => escapeHtml(value).replaceAll('"', "&quot;");

// Metadata that legitimately names the public production URL (canonical link,
// JSON-LD block and the Open Graph / Twitter card tags). Everything else in
// the shell, worker and manifest must stay same-origin.
function stripMetadata(html) {
  return html
    .replace(/<link rel="canonical" href="[^"]*" \/>/, "")
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, "")
    .replace(/<meta\s+property="og:[^"]*"\s+content="[^"]*"\s*\/>/g, "")
    .replace(/<meta\s+name="twitter:[^"]*"\s+content="[^"]*"\s*\/>/g, "");
}

const SHARE_IMAGE_URL = `${SITE_URL}og-image.png`;
const SHARE_IMAGE_ALT = HOME_TITLE;
const metaTag = (attr, key, value) => `<meta ${attr}="${key}" content="${escapeAttr(value)}" />`;
const sharedSocialTags = [
  metaTag("property", "og:type", "website"),
  metaTag("property", "og:site_name", APP_NAME),
  metaTag("property", "og:locale", "en_GB"),
  metaTag("property", "og:image", SHARE_IMAGE_URL),
  metaTag("property", "og:image:type", "image/png"),
  metaTag("property", "og:image:width", "1200"),
  metaTag("property", "og:image:height", "630"),
  metaTag("property", "og:image:alt", SHARE_IMAGE_ALT),
  metaTag("name", "twitter:card", "summary_large_image"),
  metaTag("name", "twitter:image", SHARE_IMAGE_URL),
  metaTag("name", "twitter:image:alt", SHARE_IMAGE_ALT),
];

// --- index.html ---------------------------------------------------------
const indexPath = path.join(dist, "index.html");
const indexHtml = await readFile(indexPath, "utf8");
const cspMatch = indexHtml.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/);
const csp = cspMatch?.[1] ?? "";
const cspDirectives = csp.split(";").map((part) => part.trim());
for (const directive of [
  "default-src 'self'",
  "connect-src 'self'",
  "font-src 'self'",
  "img-src 'self' blob: data:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
]) {
  check(`CSP contains ${directive}`, cspDirectives.includes(directive));
}
const scriptDirective = cspDirectives.find((part) => part.startsWith("script-src ")) ?? "";
const scriptTokens = scriptDirective.split(/\s+/).slice(1);
const cspHash = scriptTokens.find((token) => token.startsWith("'sha256-"));
check("CSP script-src allows only same-origin scripts and one hash", scriptTokens.includes("'self'") && Boolean(cspHash), scriptDirective);
check(
  "CSP script-src never allows unsafe-inline, unsafe-eval or wasm",
  !scriptTokens.some((token) => ["'unsafe-inline'", "'unsafe-eval'", "'wasm-unsafe-eval'"].includes(token)),
);
const styleDirective = cspDirectives.find((part) => part.startsWith("style-src ")) ?? "";
check("CSP style-src is same-origin with inline styles", styleDirective === "style-src 'self' 'unsafe-inline'", styleDirective);

const jsonLdMatch = indexHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
const jsonLd = jsonLdMatch?.[1] ?? "";
let jsonLdData = null;
try {
  jsonLdData = jsonLd ? JSON.parse(jsonLd) : null;
} catch {
  // Reported below.
}
check("index.html has a parseable JSON-LD block", Boolean(jsonLdData));
const expectedHash = `'sha256-${createHash("sha256").update(jsonLd, "utf8").digest("base64")}'`;
check("CSP hash matches the JSON-LD block", Boolean(cspHash) && cspHash === expectedHash, expectedHash);
check(
  "JSON-LD describes the WebApplication",
  jsonLdData?.["@type"] === "WebApplication" &&
    jsonLdData?.name === APP_NAME &&
    jsonLdData?.url === SITE_URL &&
    jsonLdData?.inLanguage === "en" &&
    jsonLdData?.softwareVersion === pkg.version &&
    Array.isArray(jsonLdData?.featureList) &&
    jsonLdData.featureList.length === 62,
  `${jsonLdData?.["@type"] ?? "missing"} v${jsonLdData?.softwareVersion ?? "?"} / ${jsonLdData?.featureList?.length ?? 0} features`,
);
check(
  "only the JSON-LD script is inline (no other inline <script>)",
  !/<script\b(?![^>]*\bsrc=)(?![^>]*type="application\/ld\+json")[^>]*>/i.test(indexHtml),
);
const leftover = indexHtml.match(/%(BASE_URL|MODE|DEV|PROD|SSR)%/);
check("no unreplaced Vite placeholders", !leftover, leftover?.[0] ?? "");
for (const [label, href] of [
  ["manifest link", `${base}manifest.webmanifest`],
  ["favicon link", `${base}icons/favicon.svg`],
  ["favicon ICO link", `${base}icons/favicon.ico`],
  ["apple-touch-icon link", `${base}icons/apple-touch-icon.png`],
]) {
  check(`index.html ${label} uses base ${base}`, indexHtml.includes(`href="${href}"`), href);
}
const scriptSrc = indexHtml.match(/<script type="module"[^>]*\bsrc="([^"]+)"/)?.[1] ?? "";
check(`entry script lives under ${base}assets/`, scriptSrc.startsWith(`${base}assets/`) && scriptSrc.endsWith(".js"), scriptSrc);
check("entry script file exists", await exists(distFile(scriptSrc.slice(scriptSrc.indexOf("/assets/") + 1))), scriptSrc);
check("index.html has the exact brand title", indexHtml.includes(`<title>${HOME_TITLE}</title>`));
check("index.html description mentions the local toolbox", /<meta\s+name="description"\s+content="[^"]*local toolbox/i.test(indexHtml));
check("index.html declares index, follow", indexHtml.includes('<meta name="robots" content="index, follow" />'));
check("index.html apple title is the brand", indexHtml.includes(`<meta name="apple-mobile-web-app-title" content="${APP_NAME}" />`));
const canonicalLink = `<link rel="canonical" href="${SITE_URL}" />`;
check("index.html canonical points at the production home page", indexHtml.includes(canonicalLink), SITE_URL);
check("index.html no longer uses the old brand name", !/\bPulp\b/.test(indexHtml));
check("index.html declares the referrer policy", indexHtml.includes('<meta name="referrer" content="strict-origin-when-cross-origin" />'));
check(
  "index.html ships a no-JS fallback heading and links inside #root",
  indexHtml.includes('<div id="root"><article') &&
    indexHtml.includes('<h1 class="mt-5 font-display text-[clamp(2.4rem,5vw,4rem)] font-extrabold leading-[0.95] tracking-[-0.045em] text-paper">All For One</h1>') &&
    indexHtml.includes('href="./privacy/"') &&
    indexHtml.includes('href="./about/"'),
);

// Social sharing card metadata on the home shell (per-route pages are checked below).
const homeDescription = indexHtml.match(/<meta\s+name="description"\s+content="([^"]*)"/)?.[1] ?? "";
const expectedHomeSocial = [
  ...sharedSocialTags,
  metaTag("property", "og:title", HOME_TITLE),
  metaTag("property", "og:description", homeDescription),
  metaTag("property", "og:url", SITE_URL),
  metaTag("name", "twitter:title", HOME_TITLE),
  metaTag("name", "twitter:description", homeDescription),
];
const missingHomeSocial = expectedHomeSocial.filter((tag) => !indexHtml.includes(tag));
check(
  "index.html carries the full Open Graph + Twitter card metadata",
  homeDescription.length > 0 && missingHomeSocial.length === 0,
  missingHomeSocial.join(" "),
);
const ogImagePath = distFile("og-image.png");
const ogImageBytes = await readFile(ogImagePath).catch(() => null);
const ogDims = ogImageBytes ? pngDimensions(ogImageBytes) : null;
check(
  "dist/og-image.png is a 1200x630 PNG share card under 1 MB",
  Boolean(ogDims && ogDims.width === 1200 && ogDims.height === 630 && ogImageBytes.length <= 1024 * 1024),
  ogDims && ogImageBytes ? `${ogDims.width}x${ogDims.height}, ${(ogImageBytes.length / 1024).toFixed(0)} KB` : "missing",
);

// --- manifest + icons ---------------------------------------------------
const manifestPath = path.join(dist, "manifest.webmanifest");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
check(
  "manifest name / short_name",
  manifest.name === `${APP_NAME} — local toolbox` && manifest.short_name === APP_NAME,
  `${manifest.name} / ${manifest.short_name}`,
);
check("manifest description matches the toolbox", /local toolbox/i.test(manifest.description ?? ""), manifest.description ?? "");
check("manifest is English and left-to-right", manifest.lang === "en" && manifest.dir === "ltr");
check("manifest display is standalone", manifest.display === "standalone");
check("manifest theme + background colour", manifest.theme_color === "#0c100f" && manifest.background_color === "#0c100f");
check("manifest start_url is relative", manifest.start_url === "./", manifest.start_url);
check("manifest scope is relative", manifest.scope === "./", manifest.scope);
check("manifest id is set", manifest.id === "./", manifest.id);
check("manifest no longer uses the old brand name", !/\bPulp\b/.test(JSON.stringify(manifest)));

const icons = manifest.icons ?? [];
const findIcon = (size, purpose) =>
  icons.find((icon) => icon.sizes === size && (icon.purpose ?? "any") === purpose);
for (const [size, purpose] of [
  ["192x192", "any"],
  ["512x512", "any"],
  ["512x512", "maskable"],
]) {
  const icon = findIcon(size, purpose);
  check(`manifest has a ${size} ${purpose} icon`, Boolean(icon), icon?.src ?? "missing");
  if (!icon) continue;
  check(`icon src is relative (${icon.src})`, !icon.src.startsWith("/"));
  const bytes = await readFile(distFile(icon.src)).catch(() => null);
  const dims = bytes ? pngDimensions(bytes) : null;
  const [width, height] = size.split("x").map(Number);
  check(
    `icon ${icon.src} is a ${size} PNG`,
    Boolean(dims && dims.width === width && dims.height === height),
    dims ? `${dims.width}x${dims.height}, ${bytes.length} bytes` : "not a readable PNG",
  );
}
const appleIcon = await readFile(path.join(dist, "icons", "apple-touch-icon.png")).catch(() => null);
const appleDims = appleIcon ? pngDimensions(appleIcon) : null;
check("apple-touch-icon is 180x180", Boolean(appleDims && appleDims.width === 180 && appleDims.height === 180));
for (const file of ["icons/icon.svg", "icons/favicon.svg", "icons/favicon.ico", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png"]) {
  check(`dist/${file} exists`, await exists(path.join(dist, file)));
}

// --- public route pages, sitemap and robots.txt -------------------------
const registry = await readFile(path.join(root, "src", "tools", "registry.ts"), "utf8");
const registrySlugs = [...registry.matchAll(/\bslug:\s*"([^"]+)"/g)].map((match) => match[1]);
const registryTools = [
  ...registry.matchAll(
    /\{\s*slug:\s*"([^"]+)",\s*title:\s*"([^"]+)",\s*tagline:\s*"([^"]+)",\s*category:\s*"[^"]+",/g,
  ),
].map((match) => ({ slug: match[1], title: match[2], tagline: match[3] }));
const lazyLoaders = [...registry.matchAll(/load:\s*\(\)\s*=>\s*import\("\.\/([^"]+)"\)/g)].map((match) => match[1]);
check(
  "registry lists 62 unique tools, each with a lazy loader",
  registrySlugs.length === 62 && new Set(registrySlugs).size === 62 && lazyLoaders.length === 62,
  `${registrySlugs.length} slugs, ${lazyLoaders.length} loaders`,
);
check("registry tool metadata parsed for SEO pages", registryTools.length === 62, `${registryTools.length} entries`);

const pagesData = JSON.parse(await readFile(path.join(root, "src", "content", "pages.json"), "utf8"));
const infoPages = pagesData.pages ?? [];
check(
  "pages.json lists the five information pages with a review date",
  infoPages.length === 5 && /^\d{4}-\d{2}-\d{2}$/.test(pagesData.updated ?? ""),
  `${infoPages.length} pages, updated ${pagesData.updated}`,
);

async function verifyRoutePage(relativeDir, expected, lastmod = null) {
  const file = distFile(`${relativeDir}/index.html`);
  if (!(await exists(file))) {
    check(`route page ${relativeDir}/index.html exists`, false);
    return;
  }
  const html = await readFile(file, "utf8");
  const titleTag = `<title>${escapeHtml(expected.title)}</title>`;
  const descriptionTag = `<meta name="description" content="${escapeAttr(expected.description)}" />`;
  const canonicalTag = `<link rel="canonical" href="${escapeAttr(expected.canonical)}" />`;
  const robotsTag = '<meta name="robots" content="index, follow" />';
  const expectedSocial = [
    ...sharedSocialTags,
    metaTag("property", "og:title", expected.title),
    metaTag("property", "og:description", expected.description),
    metaTag("property", "og:url", expected.canonical),
    metaTag("name", "twitter:title", expected.title),
    metaTag("name", "twitter:description", expected.description),
  ];
  const fallbackHeading = `<h1 class="mt-5 font-display text-[clamp(2.4rem,5vw,4rem)] font-extrabold leading-[0.95] tracking-[-0.045em] text-paper">${escapeHtml(expected.heading)}</h1>`;
  const fallbackCopy = `<p>${escapeHtml(expected.fallbackCopy)}</p>`;
  const ok =
    html.includes(titleTag) &&
    html.includes(descriptionTag) &&
    html.includes(canonicalTag) &&
    html.includes(robotsTag) &&
    expectedSocial.every((tag) => html.includes(tag)) &&
    html.includes(scriptSrc) &&
    html.includes(`href="${base}manifest.webmanifest"`) &&
    html.includes('<div id="root"><article') &&
    html.includes(fallbackHeading) &&
    html.includes(fallbackCopy) &&
    !/\bPulp\b/.test(html) &&
    !/https?:\/\//i.test(stripMetadata(html)) &&
    (lastmod === null || html.length > 0);
  check(
    `route page ${relativeDir}/ has title, description, canonical, robots, share cards and fallback HTML`,
    ok,
    expected.canonical,
  );
}

const expectedUrls = [SITE_URL];
for (const tool of registryTools) {
  const canonical = `${SITE_URL}tools/${tool.slug}/`;
  expectedUrls.push(canonical);
  await verifyRoutePage(`tools/${tool.slug}`, {
    title: `${tool.title} — ${APP_NAME}`,
    description: `${tool.tagline} Runs entirely in your browser — no uploads, no account.`,
    canonical,
    heading: tool.title,
    fallbackCopy: tool.tagline,
  });
}
for (const page of infoPages) {
  expectedUrls.push(`${SITE_URL}${page.slug}/`);
  await verifyRoutePage(
    page.slug,
    {
      title: `${page.title} — ${APP_NAME}`,
      description: page.description,
      canonical: `${SITE_URL}${page.slug}/`,
      heading: page.title,
      fallbackCopy: page.description,
    },
    pagesData.updated,
  );
}

const sitemapPath = path.join(dist, "sitemap.xml");
const sitemap = (await exists(sitemapPath)) ? await readFile(sitemapPath, "utf8") : "";
const sitemapLocs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
check(
  "sitemap.xml lists every public URL once",
  sitemap.startsWith('<?xml version="1.0" encoding="UTF-8"?>') &&
    sitemapLocs.length === 68 &&
    new Set(sitemapLocs).size === 68 &&
    expectedUrls.every((url) => sitemapLocs.includes(url)),
  `${sitemapLocs.length} URLs`,
);
check(
  "sitemap.xml dates the information pages",
  infoPages.every((page) =>
    sitemap.includes(`<loc>${SITE_URL}${page.slug}/</loc>\n    <lastmod>${pagesData.updated}</lastmod>`),
  ),
  pagesData.updated,
);

const robotsPath = path.join(dist, "robots.txt");
const robots = (await exists(robotsPath)) ? await readFile(robotsPath, "utf8") : "";
check(
  "robots.txt allows crawling and points to the sitemap",
  robots.includes("User-agent: *") && robots.includes("Allow: /") && robots.includes(`Sitemap: ${SITE_URL}sitemap.xml`),
);

// llms.txt: plain-Markdown site map for AI answer engines.
const llmsPath = path.join(dist, "llms.txt");
const llms = (await exists(llmsPath)) ? await readFile(llmsPath, "utf8") : "";
const missingLlmsLinks = expectedUrls.filter((url) => !llms.includes(`](${url})`));
check(
  "llms.txt is a Markdown site summary linking every public page",
  llms.startsWith(`# ${APP_NAME}\n\n> `) &&
    llms.includes("## Tools") &&
    llms.includes("### Image studio") &&
    llms.includes("## Information") &&
    llms.includes("## Optional") &&
    !llms.includes("%") &&
    !/\bPulp\b/.test(llms) &&
    missingLlmsLinks.length === 0,
  `${(llms.match(/^- \[/gm) ?? []).length} links; missing: ${missingLlmsLinks.join(", ") || "none"}`,
);

// --- service worker -----------------------------------------------------
const swPath = path.join(dist, "sw.js");
const sw = await readFile(swPath, "utf8");
check("sw.js has no unreplaced placeholders", !/__[A-Z_]+__/.test(sw));
const cacheName = sw.match(/const CACHE_NAME = "([^"]+)"/)?.[1] ?? "";
const runtimeCacheName = sw.match(/const RUNTIME_CACHE = "([^"]+)"/)?.[1] ?? "";
const versionPattern = pkg.version.replaceAll(".", "\\.");
const namePattern = new RegExp(`^allforone-${versionPattern}-[0-9a-f]{10}$`);
const runtimePattern = new RegExp(`^allforone-runtime-${versionPattern}-[0-9a-f]{10}$`);
check("shell cache name carries version + content hash", namePattern.test(cacheName), cacheName);
check("runtime cache name carries version + content hash", runtimePattern.test(runtimeCacheName), runtimeCacheName);
check(
  "shell and runtime caches are separate but share one build id",
  cacheName !== runtimeCacheName && cacheName.replace(/^allforone-/, "") === runtimeCacheName.replace(/^allforone-runtime-/, ""),
);
check("sw.js defines the shell URLs", sw.includes("const INDEX_URL") && sw.includes("const ASSETS_URL"));
check("sw.js has a runtime cache for lazy chunks", sw.includes("handleAsset") && sw.includes("RUNTIME_CACHE"));
check("sw.js cleans up caches from older builds", sw.includes("caches.delete"));
check(
  "sw.js also removes legacy pre-rebrand pulp-* caches",
  sw.includes('key.startsWith("allforone-")') && sw.includes('key.startsWith("pulp-")'),
);

const precacheMatch = sw.match(/const PRECACHE = (\[[\s\S]*?\]);/);
let precache = [];
try {
  precache = precacheMatch ? JSON.parse(precacheMatch[1]) : [];
} catch {
  // Leave the list empty; the check below reports it.
}
check("precache list parsed", precache.length > 0, `${precache.length} files`);
check("precache paths are relative (./…)", precache.every((entry) => typeof entry === "string" && entry.startsWith("./")));
check("precache includes index.html and the manifest", precache.includes("./index.html") && precache.includes("./manifest.webmanifest"));
check("precache excludes sw.js and source maps", !precache.includes("./sw.js") && !precache.some((entry) => entry.endsWith(".map")));
check(
  "precache keeps route pages, crawler files and llms.txt out of the eager shell",
  !precache.some((entry) => /\/(?:tools|about|contact|privacy|terms|accessibility)\/index\.html$/.test(entry)) &&
    !precache.includes("./sitemap.xml") &&
    !precache.includes("./robots.txt") &&
    !precache.includes("./llms.txt"),
);

const precacheSet = new Set(precache.map((entry) => entry.replace(/^\.\//, "")));
const precacheDirs = new Set([...precacheSet].map((file) => file.split("/")[0]));
check("precache includes assets/ and icons/", precacheDirs.has("assets") && precacheDirs.has("icons"));
const missing = [];
let shellBytes = 0;
for (const file of precacheSet) {
  const full = distFile(file);
  if (!(await exists(full))) missing.push(file);
  else shellBytes += (await stat(full)).size;
}
check("every precached file exists in dist/", missing.length === 0, missing.join(", "));
check(
  "eager shell fits the 1.5 MB precache budget",
  shellBytes > 0 && shellBytes <= SHELL_BUDGET_BYTES,
  `${(shellBytes / 1024).toFixed(0)} KB across ${precacheSet.size} files`,
);

// --- eager shell closure ------------------------------------------------
// The shell is what index.html loads directly plus everything it pulls in
// statically (imports between entry chunks, fonts referenced from CSS, the
// manifest's icons). Lazy tool chunks and heavy engines must never be in it;
// the service worker caches those at runtime instead.
function detectBase(html) {
  const entry = html.match(/<script type="module"[^>]*\bsrc="([^"]+)"/)?.[1] ?? "";
  const at = entry.indexOf("/assets/");
  return at >= 0 ? entry.slice(0, at + 1) : base;
}
function pathFromUrl(rawUrl, detectedBase) {
  const clean = rawUrl.split(/[?#]/)[0];
  if (!clean || /^[a-z][a-z0-9+.-]*:/i.test(clean)) return null;
  let relative = clean;
  if (relative.startsWith(detectedBase)) relative = relative.slice(detectedBase.length);
  else if (relative.startsWith("./")) relative = relative.slice(2);
  return relative.replace(/^\/+/, "");
}

const detectedBase = detectBase(indexHtml);
const entryFile = pathFromUrl(scriptSrc, detectedBase);
const styleFiles = [...indexHtml.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"/g)]
  .map((match) => pathFromUrl(match[1], detectedBase))
  .filter(Boolean);
check("index.html links a stylesheet", styleFiles.length > 0, styleFiles.join(", "));

const eagerFiles = new Set();
const pending = [entryFile, ...styleFiles].filter(Boolean);
const staticImport = /\b(?:import|export)\s*(?:[\w*{}\s,$]+?\sfrom\s*)?["'](\.\/[^"']+\.js)["']/g;
const cssUrl = /url\(\s*(?:"([^"]+)"|'([^']+)'|([^)'"\s]+))\s*\)/g;
while (pending.length > 0) {
  const file = pending.pop();
  if (!file || eagerFiles.has(file) || !(await exists(distFile(file)))) continue;
  eagerFiles.add(file);
  const full = distFile(file);
  if (file.endsWith(".js")) {
    const text = await readFile(full, "utf8");
    for (const match of text.matchAll(staticImport)) {
      pending.push(path.posix.normalize(path.posix.join(path.posix.dirname(file), match[1])));
    }
  } else if (file.endsWith(".css")) {
    const text = await readFile(full, "utf8");
    for (const match of text.matchAll(cssUrl)) {
      const raw = match[1] ?? match[2] ?? match[3];
      if (!raw || raw.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(raw)) continue;
      pending.push(
        raw.startsWith("/")
          ? pathFromUrl(raw, detectedBase)
          : path.posix.normalize(path.posix.join(path.posix.dirname(file), raw.split(/[?#]/)[0])),
      );
    }
  }
}

const unexpectedAssets = [...precacheSet].filter((file) => file.startsWith("assets/") && !eagerFiles.has(file));
check("precache holds only eager assets (no lazy chunks or engines)", unexpectedAssets.length === 0, unexpectedAssets.join(", "));
const missingEager = [...eagerFiles].filter((file) => !precacheSet.has(file));
check("every eager script, stylesheet and font is precached", missingEager.length === 0, missingEager.join(", "));
check(
  "no PDF / QR / spreadsheet engine is precached",
  ![...precacheSet].some((file) =>
    /(^|\/)pdf\.worker|^assets\/pdfjs-|^assets\/pdf-[A-Za-z0-9_-]+\.js$|^assets\/browser-|^assets\/QrTool-/.test(file),
  ),
);
const fontFiles = [...precacheSet].filter((file) => /\.(?:woff2?|ttf|otf)$/.test(file));
check("precache includes the bundled fonts", fontFiles.length > 0, `${fontFiles.length} font files`);

// --- self-contained + toolbox shape -------------------------------------
// Canonical links and the JSON-LD block name the public production URL; the
// rest of the shell, the worker and the manifest must stay same-origin.
const shellText = [stripMetadata(indexHtml), await readFile(path.join(dist, "manifest.webmanifest"), "utf8"), sw].join("\n");
check("shell and manifest reference no external URLs beyond canonical + JSON-LD", !/https?:\/\//i.test(shellText));

const assetNames = await readdir(path.join(dist, "assets"));
check(
  "no WASM, models or language data are shipped",
  !assetNames.some((name) => /\.(?:wasm|onnx|tflite|bin)$/i.test(name)) && !assetNames.some((name) => /traineddata/i.test(name)),
);

const lazyMissing = lazyLoaders.filter((loader) => {
  const chunk = loader.split("/").pop();
  return !assetNames.some((name) => name.startsWith(`${chunk}-`) && name.endsWith(".js"));
});
check("every registry tool has its own built lazy chunk", lazyMissing.length === 0, lazyMissing.join(", "));

// --- performance budget ------------------------------------------------
const lazyAssets = assetNames.filter((name) => !eagerFiles.has(`assets/${name}`) && /\.(?:js|mjs)$/.test(name));
const sizes = await Promise.all(lazyAssets.map(async (name) => ({ name, size: (await stat(path.join(dist, "assets", name))).size })));
const largest = sizes.reduce((max, entry) => (entry.size > max.size ? entry : max), { name: "", size: 0 });
const LARGEST_LAZY_BUDGET = 2 * 1024 * 1024;
check(
  "largest lazy asset fits the 2 MB budget",
  largest.size > 0 && largest.size <= LARGEST_LAZY_BUDGET,
  `${largest.name} ${(largest.size / 1024).toFixed(0)} KB`,
);
check("lazy tools are not part of the eager shell", eagerFiles.size > 0 && lazyAssets.length > 0, `${lazyAssets.length} lazy scripts, ${eagerFiles.size} eager modules`);

// --- optional Pages fallback -------------------------------------------
if (await exists(path.join(dist, "404.html"))) {
  const fallback = await readFile(path.join(dist, "404.html"), "utf8");
  check("404.html is a copy of index.html", fallback === indexHtml);
}

if (failures.length > 0) {
  console.error(`\nBuild verification failed (${failures.length}): ${failures.join("; ")}`);
  process.exit(1);
}
console.log(
  `\nBuild verified for base ${base} · ${precache.length} shell files (${(shellBytes / 1024).toFixed(0)} KB) · ` +
    `cache ${cacheName} · runtime ${runtimeCacheName} · ${registryTools.length} tool pages + ${infoPages.length} info pages · sitemap ${sitemapLocs.length} URLs · llms.txt`,
);
