import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(path.join(rootDir, "package.json"), "utf8")) as { version: string };

const base = process.env.VITE_BASE || "/";

const JSON_LD_PATTERN = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/;

function cspHashFor(html: string): string | null {
  const match = JSON_LD_PATTERN.exec(html);
  if (!match?.[1]) return null;
  return `'sha256-${createHash("sha256").update(match[1], "utf8").digest("base64")}'`;
}

// All For One makes no network requests at runtime, so production ships a
// strict CSP. It is injected at build time only, leaving Vite's dev HMR
// connection alone. The single inline <script> is the static JSON-LD data
// block, allowed by its content hash rather than 'unsafe-inline'.
function cspPlugin(): Plugin {
  return {
    name: "allforone-csp",
    apply: "build",
    transformIndexHtml(html) {
      // Stamp the package version into the JSON-LD before hashing it so the
      // structured-data version and the visible footer version can never drift.
      const versionedHtml = html.replaceAll("__APP_VERSION__", pkg.version);
      const jsonLdHash = cspHashFor(versionedHtml);
      if (!jsonLdHash) throw new Error("index.html is missing the JSON-LD data block for the CSP hash.");
      const policy = [
        "default-src 'self'",
        `script-src 'self' ${jsonLdHash}`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' blob: data:",
        "font-src 'self'",
        "worker-src 'self' blob:",
        "connect-src 'self'",
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join("; ");
      return versionedHtml.replace("<!--csp-->", `<meta http-equiv="Content-Security-Policy" content="${policy}" />`);
    },
  };
}

export default defineConfig({
  base,
  plugins: [react(), tailwindcss(), cspPlugin()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    target: "es2022",
  },
});
