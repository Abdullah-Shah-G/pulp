// Generate dist/sw.js after `vite build`: precache every static file in dist
// with a cache name derived from the app version and the actual file contents,
// so the worker can never drift from the hashed Vite assets.
import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

const files = (await walk(dist)).sort();
if (!files.includes("index.html")) {
  throw new Error("dist/index.html is missing — run `vite build` before building the service worker.");
}

const indexHtml = await readFile(path.join(dist, "index.html"));
const hash = createHash("sha256");
hash.update(pkg.version);
hash.update("\n");
hash.update(files.join("\n"));
hash.update("\n");
hash.update(indexHtml);
for (const file of files) {
  if (file === "index.html") continue;
  hash.update(file);
  hash.update(await readFile(path.join(dist, file)));
}
const buildId = hash.digest("hex").slice(0, 10);
const cacheName = `pulp-${pkg.version}-${buildId}`;
const precache = files.map((file) => `./${file}`);

const template = await readFile(path.join(root, "scripts", "sw.template.js"), "utf8");
const source = template
  .replaceAll("__CACHE_NAME__", cacheName)
  .replaceAll("__PRECACHE__", JSON.stringify(precache, null, 2));

await writeFile(path.join(dist, "sw.js"), source);
console.log(`sw.js written · cache ${cacheName} · ${precache.length} precached files`);
