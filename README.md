# Pulp — image press

**Heavy photos, light files.** Pulp shrinks JPEG, PNG and WebP photos on your device — drop a pile in, pick a quality or a target size, compare before/after, and save the pressed files one by one or as a ZIP.

[![CI](https://github.com/Abdullah-Shah-G/pulp/actions/workflows/ci.yml/badge.svg)](https://github.com/Abdullah-Shah-G/pulp/actions/workflows/ci.yml)
[![Deploy PWA](https://github.com/Abdullah-Shah-G/pulp/actions/workflows/pages.yml/badge.svg)](https://github.com/Abdullah-Shah-G/pulp/actions/workflows/pages.yml)
[![Live app](https://img.shields.io/badge/app-live-ff5a36)](https://abdullah-shah-g.github.io/pulp/)

**[Open Pulp →](https://abdullah-shah-g.github.io/pulp/)** — installable as an app, works offline, no account.

**Privacy promise:** your photos are decoded, resized and re-encoded inside this browser tab and never leave your device. Pulp has no backend, no analytics, no remote fonts and no third-party scripts, and the production build ships a strict Content-Security-Policy that blocks any network connection except its own files. Details: [PRIVACY.md](PRIVACY.md).

![Pulp's press console above a tray of three pressed photos](docs/screenshots/tray.png)

Run it locally with **Node 22+**:

```bash
npm install
npm run dev        # http://localhost:5173 — service worker is skipped in dev
```

## What it does

- **Batch by drop, picker or paste.** Drop photos anywhere on the page, choose files, paste with Ctrl/⌘ V, or press **Press a sample photo** — Pulp draws a 3000 × 2250 dusk landscape locally so you can try the press without digging up a file. Two photos encode at a time so the page stays responsive.
- **Output format:** Keep each photo's format, or force JPEG, WebP or PNG. Changing a setting re-presses the whole tray after a short debounce.
- **Longest edge:** original, 2560, 1920, 1280 or 800 px. Pulp never upscales, and it halves big images in steps before the final draw so downscales stay smooth.
- **Two press modes:**
  - **Quality** — one encode at the chosen slider value (JPEG/WebP 10–100; PNG is lossless and ignores quality).
  - **Target size** — enter 10–10,000 KB (or tap 100 KB / 300 KB / 500 KB / 1 MB). For JPEG/WebP, Pulp tries up to six binary-search steps per size between quality 25 and 92 and keeps the highest quality that fits. If even quality 25 is too large, it shrinks the dimensions by the area ratio and tries again — up to three rounds. PNG can't trade quality, so it only shrinks dimensions. If the target still can't be met, the card says so instead of pretending.
- **Honest results.** Every result card shows the new size, the original size, the change and a squeeze bar. If a file got bigger (common when turning a tiny PNG into JPEG), the stamp turns amber and shows `+N%` — nothing is hidden.
- **Before/after compare.** A dialog with a draggable split divider (plus a keyboard-accessible range slider) over both images, pixel dimensions, MIME types, bytes saved and how many encode passes the target search used.
- **Save one, or save them all.** One ready photo saves directly as `<name>-pulp.<ext>`. Two or more come down as `pulp-N-photos.zip` — a store-only ZIP (already-compressed images aren't deflated again) with duplicate names numbered `a (2).jpg`.
- **Sensible rejections.** Unsupported files (anything that isn't JPEG, PNG or WebP) and files over 60 MB are listed in a dismissible notice instead of failing silently.
- **Remembers your settings.** Format, edge, mode, quality and target KB live in `localStorage` under `pulp.settings.v1`. Photos never do.

| Before / after compare | On a phone |
| --- | --- |
| ![The compare dialog showing original 473 KB on the left and pressed 118 KB on the right](docs/screenshots/compare.png) | <img src="docs/screenshots/mobile.png" alt="Pulp on a 390px phone screen with a pressed photo card" width="300" /> |

## Install it as an app

Pulp is a PWA: installable, standalone, and offline-capable.

- **Chrome / Edge (desktop, Android):** click **Install** in the header when the browser offers its install prompt, or use the install icon in the address bar / **Menu → Install page as app**.
- **iPhone / iPad (Safari):** **Share → Add to Home Screen**.
- **Firefox desktop:** no install prompt yet — Pulp still works offline in a tab.

When Pulp already runs as an installed app the Install button hides itself. If the browser hasn't offered an install prompt, the button opens these instructions instead.

## Offline and PWA details

- **Manifest** (`public/manifest.webmanifest`): standalone display, ink splash colour `#0c100f`, relative `id` / `start_url` / `scope` and icon paths so the same build works at `/` and under `/pulp/`, icons at 192 px and 512 px plus a 512 px maskable icon, a 180 px apple-touch-icon and an SVG favicon. PNGs are generated once by `npm run icons` (`scripts/build-icons.mjs`, headless Chrome) and committed, so CI needs no browser.
- **Service worker** (`scripts/sw.template.js`, emitted to `dist/sw.js` by `scripts/build-sw.mjs` after `vite build`): precaches every static file in `dist/` (except `sw.js` and source maps) with `cache: "reload"`, under a cache named `pulp-<version>-<hash>` where the hash covers the version, file list and contents. On `install` it takes over immediately (`skipWaiting`); on `activate` it deletes older `pulp-*` caches and claims clients.
- **Fetch strategy:** same-origin GETs only. Navigations go network-first with a cached `index.html` fallback, so deep links and offline reloads boot the app. Everything else is cache-first from the precache (assets are content-hashed). Nothing outside the scope of `sw.js` is touched.
- **Updates:** when a new worker takes over a page that was already controlled, a toast offers **Reload**. There is no silent stale cache: every build produces a new cache name.
- **Registration:** only in production builds (`src/lib/pwa.ts`), with `scope` set to the Vite base. Dev never registers a worker, so HMR is never cached.
- **CSP:** injected into `index.html` at build time only (`vite.config.ts`): `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; worker-src 'self' blob:; connect-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`. Fonts are bundled through Fontsource; no inline scripts exist.
- **Deploy:** GitHub Pages workflow builds with `VITE_BASE=/pulp/`, copies `index.html` to `404.html` for deep links on a static host, and uploads `dist/`.

### How a photo is pressed

`src/lib/engine.ts` decodes with `createImageBitmap` (so EXIF orientation is applied; an `<img>` fallback covers browsers without it), paints onto an `OffscreenCanvas` (falling back to `<canvas>`) with high-quality smoothing, and encodes with `convertToBlob` / `toBlob`. JPEG output is painted over white because JPEG has no alpha; WebP and PNG keep transparency. After encoding, Pulp checks the returned MIME type — if a browser silently falls back to PNG when asked for WebP, the photo shows an error telling you to pick JPEG or PNG. The target-size search lives in `src/lib/compress.ts` and is unit-tested with a fake encoder.

## Tests and checks

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # ESLint 10 flat config
npm test            # 50 Vitest tests, no browser or network needed
npm run build       # typecheck, Vite production build, then generate dist/sw.js
npm run preview     # serve the production build (service worker active)
```

The unit tests cover dimension fitting, byte/percent formatting, MIME + filename rules, settings sanitising, the target-size search (lossy, lossless, overshoot fallback), the two-at-a-time task queue (ordering, cancellation, error isolation) and ZIP building (unique names, real archive round-trip through `fflate`).

The PWA was verified in headless Chrome against the production build served under `/pulp/`: manifest parses with no errors and all icons decode at their declared sizes, Chrome reports no installability errors, the worker registers with `/pulp/` scope and controls the page after one reload, every precache URL stays under `/pulp/`, and with the server shut down (a genuine offline test) a reload, a deep-link navigation and a sample press all still work with fonts loaded.

## Project structure

```text
pulp/
├─ index.html                 # meta, %BASE_URL% links, <!--csp--> placeholder
├─ public/
│  ├─ manifest.webmanifest
│  └─ icons/                  # svg + committed PNGs (192, 512, maskable, apple-touch, favicon)
├─ scripts/
│  ├─ build-icons.mjs         # rasterise public/icons/icon.svg in headless Chrome
│  ├─ sw.template.js          # service worker source with __CACHE_NAME__ / __PRECACHE__
│  └─ build-sw.mjs            # postbuild: walk dist/, hash, write dist/sw.js
├─ src/
│  ├─ App.tsx                 # layout, drag/drop overlay, paste, compare dialog, update toast
│  ├─ hooks/usePressBench.ts  # items, settings, task queue, object URLs, ZIP downloads
│  ├─ components/             # Header, Console, ResultCard, CompareDialog, EmptyState, …
│  └─ lib/                    # engine, compress, decode, fit, naming, queue, zip, sample, pwa, storage
├─ test/                      # Vitest suites for the pure lib modules
├─ docs/screenshots/
├─ PRIVACY.md
└─ .github/workflows/         # ci.yml (Node 22 + 24), pages.yml (Pages deploy)
```

## Caveats

- **Inputs:** JPEG, PNG and WebP only, up to 60 MB each. HEIC/HEIF (iPhone camera default), GIF, AVIF and RAW aren't accepted — convert those first.
- **Output support depends on the browser's encoder.** Recent Chrome, Edge, Firefox and Safari encode JPEG, PNG and WebP; if a browser can't encode the format you picked, the affected cards show an error rather than silently writing a different format.
- **Everything stays in memory.** A batch of very large photos is limited by the tab's memory; reloading the page clears the tray. That's the trade-off for never uploading anything.
- **Metadata is dropped.** Canvas re-encoding removes EXIF/XMP/IPC — including GPS coordinates — after applying orientation to the pixels.
- **PNG + Quality mode doesn't shrink pixels.** PNG is lossless, so quality is ignored; switch to JPEG, WebP, or target-size mode (which reduces PNG dimensions) to make PNGs smaller.
- **Some files grow.** A small flat PNG re-encoded as JPEG, or a screenshot forced to WebP, can get bigger. Pulp shows the amber `+N%` stamp; try **Keep** or another format.
- **`beforeinstallprompt` is Chromium-only.** The Install button falls back to a how-to popover on browsers without the prompt; iOS installs from the Share sheet.
- **Service workers need HTTPS or localhost.** Opening `dist/index.html` from the filesystem won't register the worker; use `npm run preview` or the deployed site.

## Privacy

Read [PRIVACY.md](PRIVACY.md) for what is processed (in memory, on-device), what is stored (`pulp.settings.v1` and the app-shell cache) and how to verify that no photo data leaves the tab.

## License

[MIT](LICENSE)
