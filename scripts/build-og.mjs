// Render the 1200x630 social sharing card (Open Graph / Twitter) from a local
// HTML template using the app's own fonts and palette. Run once with
// `npm run og`; the PNG is committed so CI and the build never need Chrome.
import { execFile } from "node:child_process";
import { access, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outFile = path.join(root, "public", "og-image.png");
const WIDTH = 1200;
const HEIGHT = 630;

const Bricolage = pathToFileURL(
  path.join(root, "node_modules", "@fontsource-variable", "bricolage-grotesque", "files", "bricolage-grotesque-latin-wght-normal.woff2"),
).href;
const Instrument = pathToFileURL(
  path.join(root, "node_modules", "@fontsource-variable", "instrument-sans", "files", "instrument-sans-latin-wght-normal.woff2"),
).href;
const DmMono = pathToFileURL(
  path.join(root, "node_modules", "@fontsource", "dm-mono", "files", "dm-mono-latin-400-normal.woff2"),
).href;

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

const mark = (size, framed = false) => `
  <svg width="${size}" height="${size}" viewBox="0 0 512 512" aria-hidden="true">
    ${framed ? '<rect x="4" y="4" width="504" height="504" rx="112" fill="#121816" stroke="#2c3833" stroke-width="8" />' : ""}
    <g${framed ? ' transform="translate(256 256) scale(0.86) translate(-256 -256)"' : ""}>
      <path d="M256 76 407 160 407 337 256 421 105 337 105 160Z" fill="#0c100f" stroke="#0c100f" stroke-width="76" stroke-linejoin="round"/>
      <path d="M88 196L108 180C100 205 96 220 96 236C96 250 102 272 120 282C148 292 170 310 178 338C183 360 192 383 208 400C184 388 152 364 128 352C92 334 70 310 70 276V258C70 232 78 210 88 196Z" fill="#ff5a36"/>
      <path d="M424 196L404 180C412 205 416 220 416 236C416 250 410 272 392 282C364 292 342 310 334 338C329 360 320 383 304 400C328 388 360 364 384 352C420 334 442 310 442 276V258C442 232 434 210 424 196Z" fill="#6ee7c8"/>
      <g transform="translate(256 158)">
        <rect x="-61" y="-86" width="122" height="172" rx="22" fill="#17201e" stroke="#44514d" stroke-width="4"/>
        <circle cx="-14" cy="-57" r="9" fill="#f4f1e6"/>
        <path d="M-46 -14L-27 -37Q-23 -42 -19 -37L-10 -27L7 -52Q11 -57 15 -52L45 -14Q48 -9 42 -9H-42Q-47 -9 -46 -14Z" fill="#f4f1e6"/>
      </g>
      <g transform="translate(162 190) rotate(-14)">
        <rect x="-49" y="-69" width="98" height="138" rx="20" fill="#17201e" stroke="#44514d" stroke-width="4"/>
        <rect x="-27" y="-36" width="54" height="62" rx="12" fill="#f4f1e6"/>
        <g transform="translate(0 -4)" fill="none" stroke="#17201e" stroke-width="4.6" stroke-linejoin="round">
          <path d="M0 0C-9 -6 -10 -18 -3 -22C3 -25 8 -21 8 -15C8 -8 4 -3 0 0Z"/>
          <path d="M0 0C-9 -6 -10 -18 -3 -22C3 -25 8 -21 8 -15C8 -8 4 -3 0 0Z" transform="rotate(120)"/>
          <path d="M0 0C-9 -6 -10 -18 -3 -22C3 -25 8 -21 8 -15C8 -8 4 -3 0 0Z" transform="rotate(240)"/>
        </g>
      </g>
      <g transform="translate(350 190) rotate(14)">
        <rect x="-49" y="-69" width="98" height="138" rx="20" fill="#17201e" stroke="#44514d" stroke-width="4"/>
        <rect x="-27" y="-36" width="54" height="64" rx="12" fill="#f4f1e6"/>
        <g fill="#17201e">
          <rect x="-22" y="-28" width="20" height="13" rx="2.5"/><rect x="2" y="-28" width="20" height="13" rx="2.5"/>
          <rect x="-22" y="-11" width="20" height="13" rx="2.5"/><rect x="2" y="-11" width="20" height="13" rx="2.5"/>
          <rect x="-22" y="6" width="20" height="13" rx="2.5"/><rect x="2" y="6" width="20" height="13" rx="2.5"/>
        </g>
      </g>
      <g transform="translate(256 222)">
        <rect x="-51" y="-62" width="102" height="144" rx="21" fill="#17201e" stroke="#44514d" stroke-width="4"/>
        <g transform="translate(0 -10) rotate(-4) scale(2.9) translate(-12 -12)">
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" fill="#f4f1e6" stroke="#f4f1e6" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>
        </g>
      </g>
      <g transform="translate(160 248) rotate(-7)">
        <rect x="-46" y="-57" width="92" height="114" rx="19" fill="#17201e" stroke="#44514d" stroke-width="4"/>
        <g transform="translate(0 -16)" fill="none" stroke="#f4f1e6" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M-12 -16L-26 -4L-12 8"/><path d="M12 -16L26 -4L12 8"/><path d="M5 -22L-5 14"/>
        </g>
      </g>
      <g transform="translate(352 248) rotate(7)">
        <rect x="-46" y="-57" width="92" height="114" rx="19" fill="#17201e" stroke="#44514d" stroke-width="4"/>
        <g transform="translate(0 -16)">
          <path d="M-21 -28H21V-12H14V-20H6V4H13V11H-13V4H-6V-20H-14V-12H-21Z" fill="#f4f1e6" stroke="#f4f1e6" stroke-width="2" stroke-linejoin="round"/>
        </g>
      </g>
      <path d="M104 243Q104 230 117 230C150 230 162 267 256 267C350 267 362 230 395 230Q408 230 408 243V264Q408 276 397 283L279 364Q256 381 233 364L115 283Q104 276 104 264Z" fill="#f4f1e6"/>
      <circle cx="256" cy="316" r="26" fill="#0c100f"/>
      <circle cx="256" cy="316" r="17.5" fill="#6ee7c8"/>
    </g>
  </svg>`;

const tiles = [
  { className: "tile tile-mark", html: `${mark(78, true)}<span class="tile-label">Local<br />toolbox</span>` },
  {
    className: "tile",
    html: `<span class="glyph glyph-image" aria-hidden="true"></span><span class="tile-name">Images</span><span class="tile-count">19 tools</span>`,
  },
  {
    className: "tile",
    html: `<span class="glyph glyph-pdf" aria-hidden="true"></span><span class="tile-name">PDF</span><span class="tile-count">17 tools</span>`,
  },
  {
    className: "tile",
    html: `<span class="glyph glyph-sheet" aria-hidden="true"></span><span class="tile-name">Docs &amp; sheets</span><span class="tile-count">6 tools</span>`,
  },
  {
    className: "tile",
    html: `<span class="glyph glyph-code" aria-hidden="true">{ }</span><span class="tile-name">Text &amp; code</span><span class="tile-count">10 tools</span>`,
  },
  {
    className: "tile",
    html: `<span class="glyph glyph-everyday" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="tile-name">Everyday</span><span class="tile-count">10 tools</span>`,
  },
];

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <style>
      @font-face { font-family: "Bricolage Grotesque"; src: url("${Bricolage}") format("woff2"); font-weight: 200 800; font-display: block; }
      @font-face { font-family: "Instrument Sans"; src: url("${Instrument}") format("woff2"); font-weight: 400 700; font-display: block; }
      @font-face { font-family: "DM Mono"; src: url("${DmMono}") format("woff2"); font-weight: 400; font-display: block; }
      * { box-sizing: border-box; }
      html, body { margin: 0; width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden; background: #0c100f; }
      body {
        color: #f4f1e6;
        font-family: "Instrument Sans", system-ui, sans-serif;
        background-color: #0c100f;
        background-image:
          radial-gradient(920px 540px at 90% -12%, rgba(255, 90, 54, 0.26), transparent 62%),
          radial-gradient(760px 520px at -8% 108%, rgba(110, 231, 200, 0.12), transparent 60%);
      }
      .card {
        position: relative;
        width: ${WIDTH}px;
        height: ${HEIGHT}px;
        padding: 48px 60px 44px;
        display: flex;
        flex-direction: column;
      }
      .card::after {
        content: "";
        position: absolute;
        inset: 22px;
        border: 1px solid rgba(244, 241, 230, 0.09);
        border-radius: 10px;
        pointer-events: none;
      }
      .corner { position: absolute; width: 22px; height: 22px; border-color: rgba(255, 90, 54, 0.75); border-style: solid; }
      .corner-tl { top: 16px; left: 16px; border-width: 2px 0 0 2px; }
      .corner-tr { top: 16px; right: 16px; border-width: 2px 2px 0 0; }
      .corner-bl { bottom: 16px; left: 16px; border-width: 0 0 2px 2px; }
      .corner-br { bottom: 16px; right: 16px; border-width: 0 2px 2px 0; }
      .top { display: flex; align-items: center; justify-content: space-between; gap: 24px; }
      .brand { display: flex; align-items: center; gap: 16px; }
      .wordmark { font-family: "Bricolage Grotesque", sans-serif; font-weight: 800; font-size: 26px; letter-spacing: -0.03em; }
      .pill {
        font-family: "DM Mono", monospace;
        font-size: 12px;
        letter-spacing: 0.16em;
        text-transform: uppercase;
        color: #cfcab8;
        border: 1px solid #2c3833;
        border-radius: 999px;
        padding: 8px 15px;
        background: rgba(12, 16, 15, 0.6);
      }
      .main { flex: 1; display: flex; align-items: center; justify-content: space-between; gap: 38px; padding: 14px 0 10px; }
      .copy { width: 606px; min-width: 0; }
      .eyebrow {
        font-family: "DM Mono", monospace;
        font-size: 12px;
        letter-spacing: 0.17em;
        text-transform: uppercase;
        color: #ff7a5c;
        display: flex;
        align-items: center;
        gap: 12px;
      }
      .eyebrow::before { content: ""; width: 34px; height: 1px; background: #ff5a36; }
      h1 {
        margin: 18px 0 0;
        font-family: "Bricolage Grotesque", sans-serif;
        font-size: 103px;
        line-height: 0.87;
        letter-spacing: -0.05em;
        font-weight: 800;
        color: #f4f1e6;
      }
      h1 .accent { color: #ff5a36; }
      .lede {
        margin: 22px 0 0;
        max-width: 560px;
        font-size: 20px;
        line-height: 1.45;
        color: #cfcab8;
      }
      .lede strong { color: #f4f1e6; font-weight: 600; }
      .grid { display: grid; grid-template-columns: repeat(3, 128px); grid-auto-rows: 136px; gap: 11px; flex: none; }
      .tile {
        border: 1px solid #2c3833;
        border-radius: 8px;
        background: linear-gradient(180deg, #161d1a, #101513);
        padding: 13px 13px 12px;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        box-shadow: 0 16px 34px -24px rgba(0, 0, 0, 0.9);
      }
      .tile-mark { background: #121816; align-items: center; justify-content: center; gap: 9px; }
      .tile-label {
        font-family: "DM Mono", monospace;
        font-size: 9.5px;
        line-height: 1.35;
        letter-spacing: 0.13em;
        text-transform: uppercase;
        color: #8f9b93;
        text-align: center;
      }
      .tile-name { font-family: "Bricolage Grotesque", sans-serif; font-weight: 700; font-size: 16px; letter-spacing: -0.02em; color: #f4f1e6; line-height: 1; }
      .tile-count { font-family: "DM Mono", monospace; font-size: 10px; letter-spacing: 0.13em; text-transform: uppercase; color: #8f9b93; }
      .glyph { display: block; margin-top: 2px; }
      .glyph-image { width: 34px; height: 27px; border-radius: 5px; border: 3px solid #ff5a36; position: relative; }
      .glyph-image::after { content: ""; position: absolute; right: 4px; bottom: 4px; width: 8px; height: 8px; border-radius: 50%; background: #f4f1e6; }
      .glyph-pdf { width: 28px; height: 34px; border-radius: 4px; background: #f4f1e6; position: relative; }
      .glyph-pdf::after { content: ""; position: absolute; left: 6px; top: 22px; width: 16px; height: 4px; border-radius: 2px; background: #ff5a36; }
      .glyph-sheet { width: 34px; height: 28px; border-radius: 4px; border: 3px solid #6ee7c8; background: repeating-linear-gradient(90deg, transparent 0 7px, rgba(110, 231, 200, 0.35) 7px 8px), repeating-linear-gradient(0deg, transparent 0 5px, rgba(110, 231, 200, 0.35) 5px 6px); }
      .glyph-code { font-family: "DM Mono", monospace; font-size: 25px; line-height: 1; color: #ff5a36; letter-spacing: 0.04em; }
      .glyph-everyday { display: grid; grid-template-columns: repeat(2, 11px); gap: 5px; }
      .glyph-everyday i { width: 11px; height: 11px; border-radius: 2px; background: #6ee7c8; }
      .glyph-everyday i:nth-child(2), .glyph-everyday i:nth-child(3) { background: #ff5a36; }
      .bottom { display: flex; align-items: center; justify-content: space-between; gap: 18px; border-top: 1px solid #202a26; padding-top: 15px; }
      .chips { display: flex; align-items: center; gap: 20px; font-family: "DM Mono", monospace; font-size: 11px; letter-spacing: 0.13em; text-transform: uppercase; color: #cfcab8; }
      .chip { display: flex; align-items: center; gap: 8px; }
      .chip::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: #6ee7c8; }
      .url { font-family: "DM Mono", monospace; font-size: 11px; letter-spacing: 0.06em; color: #8f9b93; white-space: nowrap; }
    </style>
  </head>
  <body>
    <div class="card">
      <span class="corner corner-tl"></span>
      <span class="corner corner-tr"></span>
      <span class="corner corner-bl"></span>
      <span class="corner corner-br"></span>
      <div class="top">
        <div class="brand">${mark(44)}<span class="wordmark">All For One</span></div>
        <span class="pill">Local toolbox · runs on your device</span>
      </div>
      <div class="main">
        <div class="copy">
          <p class="eyebrow">Nothing leaves this tab</p>
          <h1>Heavy files,<br /><span class="accent">light</span> work.</h1>
          <p class="lede">62 private tools for images, PDFs, spreadsheets, text and everyday files. <strong>Zero uploads, no account, offline after first use.</strong></p>
        </div>
        <div class="grid">${tiles.map((tile) => `<div class="${tile.className}">${tile.html}</div>`).join("")}</div>
      </div>
      <div class="bottom">
        <div class="chips">
          <span class="chip">62 tools</span>
          <span class="chip">Zero uploads</span>
          <span class="chip">Offline after first use</span>
        </div>
        <span class="url">abdullah-shah-g.github.io/pulp/</span>
      </div>
    </div>
  </body>
</html>`;

const chrome = await findChrome();
const tempDir = await mkdtemp(path.join(os.tmpdir(), "allforone-og-"));
try {
  const page = path.join(tempDir, "og-card.html");
  await writeFile(page, html, "utf8");
  await run(
    chrome,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--no-first-run",
      "--no-default-browser-check",
      "--allow-file-access-from-files",
      "--force-device-scale-factor=1",
      "--default-background-color=0c100f",
      `--window-size=${WIDTH},${HEIGHT}`,
      `--screenshot=${outFile}`,
      pathToFileURL(page).href,
    ],
    { windowsHide: true },
  );
  const info = await stat(outFile);
  const png = await readFile(outFile);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (width !== WIDTH || height !== HEIGHT) {
    throw new Error(`Chrome produced ${width}x${height}, expected ${WIDTH}x${HEIGHT}.`);
  }
  console.log(`og-image.png  ${width}x${height}  ${(info.size / 1024).toFixed(0)} KB`);
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
