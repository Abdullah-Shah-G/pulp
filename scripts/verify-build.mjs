// Post-build guard: check that dist/ is actually a working, installable PWA.
// Usage: node scripts/verify-build.mjs [expectedBase]   (e.g. / or /pulp/)
import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
let base = process.argv[2] || "/";
if (!base.startsWith("/")) base = `/${base}`;
if (!base.endsWith("/")) base = `${base}/`;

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
check("entry script file exists", await exists(path.join(dist, scriptSrc.slice(base.length))), scriptSrc);
check("index.html title mentions Pulp", /<title>[^<]*Pulp[^<]*<\/title>/.test(indexHtml));

// --- manifest + icons ---------------------------------------------------
const manifestPath = path.join(dist, "manifest.webmanifest");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
check("manifest name / short_name", manifest.name === "Pulp — image press" && manifest.short_name === "Pulp");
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
  const bytes = await readFile(path.join(dist, icon.src)).catch(() => null);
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
check("sw.js has no unreplaced placeholders", !sw.includes("__CACHE_NAME__") && !sw.includes("__PRECACHE__"));
const cacheName = sw.match(/const CACHE_NAME = "([^"]+)"/)?.[1] ?? "";
check(
  "cache name carries version + content hash",
  new RegExp(`^pulp-${pkg.version.replaceAll(".", "\\.")}-[0-9a-f]{10}$`).test(cacheName),
  cacheName,
);
check("sw.js defines VERSION placeholder-free constants", sw.includes("const INDEX_URL"));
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
const precacheDirs = new Set(precache.map((entry) => entry.replace(/^\.\//, "").split("/")[0]));
check("precache includes assets/ and icons/", precacheDirs.has("assets") && precacheDirs.has("icons"));
const missing = [];
for (const entry of precache) {
  const file = entry.replace(/^\.\//, "");
  if (!(await exists(path.join(dist, file)))) missing.push(file);
}
check("every precached file exists in dist/", missing.length === 0, missing.join(", "));

// --- optional Pages fallback -------------------------------------------
if (await exists(path.join(dist, "404.html"))) {
  const fallback = await readFile(path.join(dist, "404.html"), "utf8");
  check("404.html is a copy of index.html", fallback === indexHtml);
}

if (failures.length > 0) {
  console.error(`\nBuild verification failed (${failures.length}): ${failures.join("; ")}`);
  process.exit(1);
}
console.log(`\nBuild verified for base ${base} · ${precache.length} precached files · cache ${cacheName}`);
