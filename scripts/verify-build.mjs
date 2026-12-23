// Post-build guard: check that dist/ is actually a working, installable PWA.
// Usage: node scripts/verify-build.mjs [expectedBase]   (e.g. / or /pulp/)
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

// --- index.html ---------------------------------------------------------
const indexPath = path.join(dist, "index.html");
const indexHtml = await readFile(indexPath, "utf8");
const cspMatch = indexHtml.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/);
const csp = cspMatch?.[1] ?? "";
for (const directive of [
  "default-src 'self'",
  "script-src 'self'",
  "connect-src 'self'",
  "font-src 'self'",
  "img-src 'self' blob: data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
]) {
  check(`CSP contains ${directive}`, csp.split(";").map((part) => part.trim()).includes(directive));
}
check("no inline <script> in index.html", !/<script\b(?![^>]*\bsrc=)[^>]*>/i.test(indexHtml));
const leftover = indexHtml.match(/%(BASE_URL|MODE|DEV|PROD|SSR)%/);
check("no unreplaced Vite placeholders", !leftover, leftover?.[0] ?? "");
for (const [label, href] of [
  ["manifest link", `${base}manifest.webmanifest`],
  ["favicon link", `${base}icons/favicon.svg`],
  ["apple-touch-icon link", `${base}icons/apple-touch-icon.png`],
]) {
  check(`index.html ${label} uses base ${base}`, indexHtml.includes(`href="${href}"`), href);
}
const scriptSrc = indexHtml.match(/<script type="module"[^>]*\bsrc="([^"]+)"/)?.[1] ?? "";
check(`entry script lives under ${base}assets/`, scriptSrc.startsWith(`${base}assets/`) && scriptSrc.endsWith(".js"), scriptSrc);
check("entry script file exists", await exists(distFile(scriptSrc.slice(scriptSrc.indexOf("/assets/") + 1))), scriptSrc);
check("index.html title mentions Pulp", /<title>[^<]*Pulp[^<]*<\/title>/.test(indexHtml));
check("index.html description mentions the local toolbox", /<meta\s+name="description"\s+content="[^"]*local toolbox/i.test(indexHtml));

// --- manifest + icons ---------------------------------------------------
const manifestPath = path.join(dist, "manifest.webmanifest");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
check("manifest name / short_name", manifest.name === "Pulp — local toolbox" && manifest.short_name === "Pulp", manifest.name);
check("manifest description matches the toolbox", /local toolbox/i.test(manifest.description ?? ""), manifest.description ?? "");
check("manifest display is standalone", manifest.display === "standalone");
check("manifest theme + background colour", manifest.theme_color === "#0c100f" && manifest.background_color === "#0c100f");
check("manifest start_url is relative", manifest.start_url === "./", manifest.start_url);
check("manifest scope is relative", manifest.scope === "./", manifest.scope);
check("manifest id is set", manifest.id === "./", manifest.id);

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
for (const file of ["icons/icon.svg", "icons/favicon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png"]) {
  check(`dist/${file} exists`, await exists(path.join(dist, file)));
}

// --- service worker -----------------------------------------------------
const swPath = path.join(dist, "sw.js");
const sw = await readFile(swPath, "utf8");
check("sw.js has no unreplaced placeholders", !/__[A-Z_]+__/.test(sw));
const cacheName = sw.match(/const CACHE_NAME = "([^"]+)"/)?.[1] ?? "";
const runtimeCacheName = sw.match(/const RUNTIME_CACHE = "([^"]+)"/)?.[1] ?? "";
const versionPattern = pkg.version.replaceAll(".", "\\.");
const namePattern = new RegExp(`^pulp-${versionPattern}-[0-9a-f]{10}$`);
const runtimePattern = new RegExp(`^pulp-runtime-${versionPattern}-[0-9a-f]{10}$`);
check("shell cache name carries version + content hash", namePattern.test(cacheName), cacheName);
check("runtime cache name carries version + content hash", runtimePattern.test(runtimeCacheName), runtimeCacheName);
check(
  "shell and runtime caches are separate but share one build id",
  cacheName !== runtimeCacheName && cacheName.replace(/^pulp-/, "") === runtimeCacheName.replace(/^pulp-runtime-/, ""),
);
check("sw.js defines the shell URLs", sw.includes("const INDEX_URL") && sw.includes("const ASSETS_URL"));
check("sw.js has a runtime cache for lazy chunks", sw.includes("handleAsset") && sw.includes("RUNTIME_CACHE"));
check("sw.js cleans up caches from older builds", sw.includes("caches.delete"));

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
const shellText = [indexHtml, await readFile(path.join(dist, "manifest.webmanifest"), "utf8"), sw].join("\n");
check("shell and manifest reference no external URLs", !/https?:\/\//i.test(shellText));

const assetNames = await readdir(path.join(dist, "assets"));
check(
  "no WASM, models or language data are shipped",
  !assetNames.some((name) => /\.(?:wasm|onnx|tflite|bin)$/i.test(name)) && !assetNames.some((name) => /traineddata/i.test(name)),
);

const registry = await readFile(path.join(root, "src", "tools", "registry.ts"), "utf8");
const registrySlugs = [...registry.matchAll(/\bslug:\s*"([^"]+)"/g)].map((match) => match[1]);
const lazyLoaders = [...registry.matchAll(/load:\s*\(\)\s*=>\s*import\("\.\/([^"]+)"\)/g)].map((match) => match[1]);
check(
  "registry lists 26 unique tools, each with a lazy loader",
  registrySlugs.length === 26 && new Set(registrySlugs).size === 26 && lazyLoaders.length === 26,
  `${registrySlugs.length} slugs, ${lazyLoaders.length} loaders`,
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
    `cache ${cacheName} · runtime ${runtimeCacheName}`,
);
