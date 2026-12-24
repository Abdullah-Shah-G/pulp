// Generate dist/sw.js after `vite build`.
//
// All For One Tool's shell (index.html, the entry bundle, the stylesheet, fonts
// is small enough to precache up front, so the home screen and every tool's
// UI open offline. Heavy engines (PDF.js, pdf-lib, the QR encoder, the XLSX
// reader/writer, per-tool chunks) are lazy-loaded: the worker caches them at
// runtime the first time a tool asks for them. Both cache names carry the app
// version and a content hash of the whole build, so a deploy can never mix
// old and new chunks. Stale caches in the new namespace and any legacy pulp-*
// cache from before the rebrand are removed on activate.
import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SHELL_BUDGET_BYTES = 1.5 * 1024 * 1024;
const STATIC_IMPORT = /\b(?:import|export)\s*(?:[\w*{}\s,$]+?\sfrom\s*)?["'](\.\/[^"']+\.js)["']/g;
const CSS_URL = /url\(\s*(?:"([^"]+)"|'([^']+)'|([^)'"\s]+))\s*\)/g;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));

async function walk(dir, prefix = "") {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await walk(path.join(dir, entry.name), relative)));
    } else if (entry.isFile() && relative !== "sw.js" && !relative.endsWith(".map")) {
      files.push(relative);
    }
  }
  return files;
}

/** "/pulp/assets/index-abc.js" → "/pulp/" (or "/" for a root build). */
// The production base stays /pulp/ — only the brand changed.
function detectBase(entrySrc) {
  const marker = "/assets/";
  const at = entrySrc.indexOf(marker);
  if (at < 0) throw new Error(`Couldn't work out the deploy base from entry script "${entrySrc}".`);
  return entrySrc.slice(0, at + 1);
}

/** Turn a URL from index.html, the manifest or CSS into a dist-relative path. */
function toDistPath(rawUrl, base) {
  const clean = rawUrl.split(/[?#]/)[0];
  if (clean.length === 0) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(clean) || clean.startsWith("//") || clean.startsWith("data:")) return null;
  let relative = clean;
  if (relative.startsWith(base)) relative = relative.slice(base.length);
  else if (relative.startsWith("./")) relative = relative.slice(2);
  return relative.replace(/^\/+/, "");
}

function resolveFromCss(rawUrl, cssFile, base) {
  const clean = rawUrl.split(/[?#]/)[0];
  if (clean.length === 0 || clean.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(clean)) return null;
  if (clean.startsWith("/")) return toDistPath(clean, base);
  return path.posix.normalize(path.posix.join(path.posix.dirname(cssFile), clean));
}

const files = (await walk(dist)).sort();
const fileSet = new Set(files);
if (!fileSet.has("index.html")) {
  throw new Error("dist/index.html is missing — run `vite build` before building the service worker.");
}

const contents = new Map();
for (const file of files) contents.set(file, await readFile(path.join(dist, file)));

const indexHtml = contents.get("index.html").toString("utf8");
const entrySrc = /<script\b[^>]*\btype="module"[^>]*\bsrc="([^"]+)"/.exec(indexHtml)?.[1];
if (!entrySrc) throw new Error("dist/index.html has no module entry script.");
const base = detectBase(entrySrc);

// ---- Work out the eager shell ------------------------------------------
// Anything index.html loads directly, plus everything those files reference
// statically (imports between entry chunks, fonts referenced from CSS), plus
// the icons named in the web app manifest.
const shell = new Set(["index.html"]);
const queue = [];

function addShell(file) {
  if (!file || !fileSet.has(file) || shell.has(file)) return;
  shell.add(file);
  queue.push(file);
}

addShell(toDistPath(entrySrc, base));
for (const match of indexHtml.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
  addShell(toDistPath(match[1], base));
}

if (fileSet.has("manifest.webmanifest")) {
  const manifest = JSON.parse(contents.get("manifest.webmanifest").toString("utf8"));
  for (const icon of [...(manifest.icons ?? []), ...(manifest.screenshots ?? [])]) {
    if (typeof icon?.src === "string") addShell(toDistPath(icon.src, base));
  }
}

const processed = new Set();
while (queue.length > 0) {
  const file = queue.shift();
  if (processed.has(file)) continue;
  processed.add(file);
  const text = contents.get(file).toString("utf8");
  if (file.endsWith(".js")) {
    // Static imports/exports only: `import("./x.js")` is a lazy chunk.
    for (const match of text.matchAll(STATIC_IMPORT)) {
      addShell(path.posix.normalize(path.posix.join(path.posix.dirname(file), match[1])));
    }
  } else if (file.endsWith(".css")) {
    for (const match of text.matchAll(CSS_URL)) {
      const raw = match[1] ?? match[2] ?? match[3];
      if (!raw) continue;
      addShell(resolveFromCss(raw, file, base));
    }
  }
}

const precache = [...shell].sort().map((file) => `./${file}`);
let shellBytes = 0;
for (const file of shell) shellBytes += contents.get(file).byteLength;
if (shellBytes > SHELL_BUDGET_BYTES) {
  throw new Error(
    `The eager shell is ${(shellBytes / 1024).toFixed(0)} KB — over the ${(SHELL_BUDGET_BYTES / 1024).toFixed(0)} KB precache budget. ` +
      "Move something behind a dynamic import or raise the budget in scripts/build-sw.mjs, scripts/verify-build.mjs and the docs.",
  );
}
const tooHeavy = [...shell].filter((file) => file.endsWith(".wasm"));
if (tooHeavy.length > 0) throw new Error(`WASM belongs in the runtime cache, not the shell: ${tooHeavy.join(", ")}`);

// ---- Cache names -------------------------------------------------------
// The build id covers every emitted file, so changing any lazy chunk also
// rotates the runtime cache and old chunks are cleaned up on activate.
const hash = createHash("sha256");
hash.update(pkg.version);
hash.update("\n");
for (const file of files) {
  hash.update(file);
  hash.update("\n");
  hash.update(contents.get(file));
  hash.update("\n");
}
const buildId = hash.digest("hex").slice(0, 10);
const cacheName = `allforone-${pkg.version}-${buildId}`;
const runtimeCacheName = `allforone-runtime-${pkg.version}-${buildId}`;

const template = await readFile(path.join(root, "scripts", "sw.template.js"), "utf8");
for (const placeholder of ["__CACHE_NAME__", "__RUNTIME_CACHE__", "__PRECACHE__"]) {
  if (!template.includes(placeholder)) throw new Error(`sw.template.js is missing ${placeholder}.`);
}
const source = template
  .replaceAll("__CACHE_NAME__", cacheName)
  .replaceAll("__RUNTIME_CACHE__", runtimeCacheName)
  .replaceAll("__PRECACHE__", JSON.stringify(precache, null, 2));

await writeFile(path.join(dist, "sw.js"), source);
const lazyCount = files.length - shell.size;
console.log(
  `sw.js written · shell cache ${cacheName} · runtime cache ${runtimeCacheName} · ` +
    `${precache.length} shell files (${(shellBytes / 1024).toFixed(0)} KB), ${lazyCount} lazy files cached on first use`,
);
