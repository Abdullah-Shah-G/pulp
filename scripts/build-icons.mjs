// Rasterize the master SVG icon into the PNG sizes the manifest and iOS need.
// Run once with `npm run icons`; the PNGs are committed so CI never needs Chrome.
import { execFile } from "node:child_process";
import { access, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const iconsDir = path.join(root, "public", "icons");
const master = path.join(iconsDir, "icon.svg");

const outputs = [
  { file: "icon-512.png", size: 512 },
  { file: "icon-192.png", size: 192 },
  { file: "icon-maskable-512.png", size: 512 },
  { file: "apple-touch-icon.png", size: 180 },
];

async function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      // try the next one
    }
  }
  throw new Error("Chrome was not found. Set CHROME_PATH to a Chrome or Chromium executable.");
}

const chrome = await findChrome();
await mkdir(iconsDir, { recursive: true });
const url = `file:///${master.replace(/\\/g, "/")}`;

for (const output of outputs) {
  const target = path.join(iconsDir, output.file);
  await run(
    chrome,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      `--window-size=${output.size},${output.size}`,
      `--screenshot=${target}`,
      url,
    ],
    { windowsHide: true },
  );
  const info = await stat(target);
  console.log(`${output.file}  ${output.size}x${output.size}  ${info.size} bytes`);
}
