# Pulp — your local toolbox

**Heavy files, light work.** Pulp is a private, offline-first toolbox with **26 tools** for photos, PDFs, spreadsheets, text and everyday developer chores. Every tool runs inside your browser tab — drop a file, pick a tool, save the result. Nothing is uploaded, nothing is queued on a server, and there is no account.

[![CI](https://github.com/Abdullah-Shah-G/pulp/actions/workflows/ci.yml/badge.svg)](https://github.com/Abdullah-Shah-G/pulp/actions/workflows/ci.yml)
[![Deploy PWA](https://github.com/Abdullah-Shah-G/pulp/actions/workflows/pages.yml/badge.svg)](https://github.com/Abdullah-Shah-G/pulp/actions/workflows/pages.yml)
[![Live app](https://img.shields.io/badge/app-live-ff5a36)](https://abdullah-shah-g.github.io/pulp/)

**[Open Pulp →](https://abdullah-shah-g.github.io/pulp/)** — installable as an app, works offline after first use, no account.

**Privacy promise:** every tool reads, processes and writes files in memory in this browser tab; nothing leaves your device. Pulp has no backend, no analytics, no remote fonts and no third-party scripts, and the production build ships a strict Content-Security-Policy that blocks any network connection except its own files. Details: [PRIVACY.md](PRIVACY.md).

![Pulp's home page: "Heavy files, light work." above the searchable tool catalog](docs/screenshots/home.png)

Run it locally with **Node 22+**:

```bash
npm install
npm run dev        # http://localhost:5173 — service worker is skipped in dev
```

## What's inside

26 single-purpose tools across five shelves. Each page carries one clear job, a locally generated sample input so you can try it in one click, its own size/page limits in plain words, and a "runs on your device" note.

| Shelf | Tools |
| --- | --- |
| **Image studio** (6) | **Image press** (shrink JPEG/PNG/WebP to a quality or target KB), **Crop & rotate** (ratios, straighten, flip, 90° turns), **Photo editor** (brightness, contrast, saturation, warmth, grayscale/sepia/invert and more with live preview), **Image converter** (batch to JPEG/PNG/WebP), **SVG to PNG** (up to 4096 px, transparent or solid background), **Favicon generator** (16–512 px PNGs, `favicon.ico`, manifest snippet, ZIP). |
| **PDF workshop** (8) | **Merge PDF** (reorder, multi-file), **Split & extract PDF** (page ranges or one file per page in a ZIP), **Organize PDF pages** (thumbnail grid with rotate, reorder and remove), **Images to PDF** (page size, margins, orientation), **PDF to images** (JPG/PNG at 72/150/300 DPI), **PDF to text** (copy or `.txt` page by page), **Watermark PDF** (text, angle, opacity, position, tiled or corner), **PDF page numbers** (format, position, start, margin). |
| **Documents & sheets** (3) | **Excel & CSV to PDF** (XLSX/CSV print sheet → Save as PDF via the browser print dialog), **PDF to Excel** (rebuild tables from text-based PDFs into XLSX — clearly labelled beta), **Spreadsheet converter** (XLSX/CSV ↔ CSV/JSON/XLSX, sheet by sheet, delimiter and header options). |
| **Text & code** (4) | **Text toolkit** (case, word/character counts, slug, sort/dedupe lines, lorem ipsum), **JSON formatter** (validate, pretty-print, minify with error positions), **Base64 & URL encoder** (UTF-8 text or files up to 25 MB), **Hash & checksum** (MD5, SHA-1, SHA-256/384/512 for text or files up to 100 MB). |
| **Everyday** (5) | **QR code generator** (text, link or Wi-Fi payload; PNG 256/512/1024 and SVG; colour presets + contrast check), **Password generator** (Web Crypto, entropy meter), **Unit converter**, **Timestamp converter**, **Colour converter** (HEX/RGB/HSL + WCAG contrast). |

| PDF to Excel — rebuilt table | Organize PDF | QR code |
| --- | --- | --- |
| ![PDF to Excel showing the sample report's Item/Region/Units/Revenue table as clean rows](docs/screenshots/pdf-to-excel.png) | ![Organize PDF pages with four page thumbnails and rotate/remove controls](docs/screenshots/organize-pdf.png) | ![QR code generator with a rendered link preview and PNG/SVG download buttons](docs/screenshots/qr-code.png) |

| Image press | Catalog | On a phone |
| --- | --- | --- |
| ![The press console with one pressed sample photo showing 72% saved](docs/screenshots/image-press.png) | ![The searchable tool catalog with category chips](docs/screenshots/catalog.png) | <img src="docs/screenshots/mobile.png" alt="Pulp's home page on a 390 px phone screen" width="260" /> |

## On-device, lazy, and tidy

**Runs on your device.** Every tool is plain browser code: Canvas and `OffscreenCanvas` for images, `pdf-lib` + `pdf.js` for PDFs, `read-excel-file`/`write-excel-file` for XLSX, `fflate` for ZIPs, `qrcode` for QR codes, Web Crypto for passwords and hashes. The PDF worker is served from the same origin; there is no CDN, no WASM, no OCR model and no AI service.

**Loads only when you open it.** The home page is a light shell: 22 precached files (~582 KB) including the app shell, fonts and icons, with a CI budget of 1.5 MB. Each of the 26 tools is a separate `React.lazy` route chunk fetched the first time you open it; heavy engines (the 1.27 MB `pdf.js` worker, `pdf-lib`, `qrcode`, XLSX I/O) live inside those lazy chunks and are fetched only when a tool needs them. The service worker runtime-caches each chunk/engine the first time it is fetched, so visited tools keep working offline; an unvisited tool opened offline shows a plain "not on this device yet" panel with a retry link instead of a broken screen.

**Returning home closes the tool.** Every tool runs its asynchronous work through a small run registry (`src/lib/toolRuntime.ts`). Batch queues, PDF loads, thumbnail renders, page rasters, sample generators and export steps register a cancellable run with the tool slug; pdf.js loading tasks and render tasks register cleanup that destroys the worker task, and the image press queue clears queued/running items. When you navigate back to the home page (or to another tool), the route cleanup cancels that tool's active runs, awaits its cleanup, and the home page shows a dismissible notice — *"Stopped N running task(s) in … when you returned home. Active tool work was cancelled and cleaned up."* If the work had already finished, no notice appears. Tools also clean up object URLs, uncancelled runs and timers on unmount. No stray downloads or background jobs survive a trip home.

## Install it as an app

Pulp is a PWA: installable, standalone, and offline-capable.

- **Chrome / Edge (desktop, Android):** click **Install** in the header when the browser offers its install prompt, or use the install icon in the address bar / **Menu → Install page as app**.
- **iPhone / iPad (Safari):** **Share → Add to Home Screen**.
- **Firefox desktop:** no install prompt yet — Pulp still works offline in a tab.

When Pulp already runs as an installed app the Install button hides itself. If the browser hasn't offered an install prompt, the button opens these instructions instead.

## Offline and PWA details

- **Manifest** (`public/manifest.webmanifest`): standalone display, ink splash colour `#0c100f`, relative `id` / `start_url` / `scope` and icon paths so the same build works at `/` and under `/pulp/`, icons at 192 px and 512 px plus a 512 px maskable icon, a 180 px apple-touch-icon and an SVG favicon. PNGs are generated once by `npm run icons` and committed.
- **Service worker** (`scripts/sw.template.js`, emitted to `dist/sw.js` by `scripts/build-sw.mjs` after `vite build`): two versioned caches. The **shell cache** (`pulp-<version>-<hash>`) precaches only the eager shell — `index.html`, the entry bundle, CSS, bundled fonts, icons and manifest — and never contains lazy chunks, workers or engines. The **runtime cache** (`pulp-runtime-<version>-<hash>`) stores lazy tool chunks, engines and the PDF worker the first time they're fetched, cache-first, so they work offline afterwards. Both names include the build hash; old `pulp-*` and `pulp-runtime-*` caches are deleted on activate.
- **Fetch strategy:** same-origin GETs only. Navigations are network-first with a cached `index.html` fallback, so deep links and offline reloads boot the app. Hashed assets and lazy chunks are cache-first. Nothing outside the scope of `sw.js` is touched.
- **Updates:** when a new worker takes over a page that was already controlled, a toast offers **Reload**. Every build produces new cache names.
- **Registration:** only in production builds (`src/lib/pwa.ts`), with `scope` set to the Vite base. Dev never registers a worker, so HMR is never cached.
- **CSP:** injected into `index.html` at build time only (`vite.config.ts`): `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; worker-src 'self' blob:; connect-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`. Fonts are bundled through Fontsource; no inline scripts exist. No `'wasm-unsafe-eval'` is needed because no tool uses WASM.
- **Deploy:** GitHub Pages workflow builds with `VITE_BASE=/pulp/`, copies `index.html` to `404.html` for deep links on a static host, and uploads `dist/`.

## How a photo is pressed

`src/lib/engine.ts` decodes with `createImageBitmap` (so EXIF orientation is applied; an `<img>` fallback covers browsers without it), paints onto an `OffscreenCanvas` (falling back to `<canvas>`) with high-quality smoothing, and encodes with `convertToBlob` / `toBlob`. JPEG output is painted over white because JPEG has no alpha; WebP and PNG keep transparency. After encoding, Pulp checks the returned MIME type — if a browser silently falls back to PNG when asked for WebP, the photo shows an error telling you to pick JPEG or PNG. The target-size search lives in `src/lib/compress.ts` and is unit-tested with a fake encoder.

## Tests and checks

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # ESLint 10 flat config (includes React Compiler + hooks rules)
npm test            # 32 Vitest files / 331 tests, no browser or network needed
npm run build       # typecheck, Vite production build, then generate dist/sw.js
npm run verify      # CSP, manifest + icons, shell precache closure/budget, runtime cache
npm run preview     # serve the production build (service worker active)
```

`npm run verify` checks that the manifest parses, icon PNGs match their declared sizes, the CSP matches the expected policy, the shell cache holds only eager shell files (no lazy tool chunks, no PDF worker, no `.wasm`) under the 1.5 MB budget, every eager script/style/font is precached, and the runtime cache name is present. Pass the expected base after a subpath build: with `dist/404.html` copied from `index.html`, run `npm run verify -- /pulp/`.

The unit tests cover the pure logic in `src/lib/`: image dimension fitting and compression search, crop/rotate/editor geometry, EXIF orientation parsing, ICO packing, SVG sizing, PDF page ranges and operations, PDF text line/table reconstruction, XLSX/CSV/JSON conversion, text utilities, JSON formatting, encodings, hash helpers, password entropy, QR payload building, unit/timestamp/colour conversions, recent-tool storage, tool-run cancellation and closure summaries, and ZIP naming/archiving.

The production build has also been driven end to end in headless Chrome: all 26 tool flows plus lifecycle checks (cancelling a running render by returning home, finished work showing no notice, idle tool), with zero console or CSP errors, and downloaded artifacts were inspected independently (page counts and page order for merge/split/organize, PDF page sizes and embedded images, watermark text per page, page-number labels, rendered PNG dimensions, extracted text, XLSX cell values for the sample table). A separate `/pulp/` subpath run verified: the shell cache holds exactly the eager 22 files, the runtime cache starts empty, the first load fetches no tool chunk or worker, QR and PDF-to-images load on click and populate the runtime cache with their chunks/pdf.js worker, and with the server actually shut down the home page, a visited QR tool and a visited PDF renderer all work offline while an unvisited tool shows the friendly fallback.

## Project structure

```text
pulp/
├─ index.html                 # meta, %BASE_URL% links, <!--csp--> placeholder
├─ public/
│  ├─ manifest.webmanifest
│  └─ icons/                  # svg + committed PNGs (192, 512, maskable, apple-touch, favicon)
├─ scripts/
│  ├─ build-icons.mjs         # rasterise public/icons/icon.svg in headless Chrome
│  ├─ sw.template.js          # service worker: shell precache + runtime cache
│  ├─ build-sw.mjs            # postbuild: split eager shell / lazy files, hash, write dist/sw.js
│  └─ verify-build.mjs        # CSP, manifest, icons, precache closure/budget checks
├─ src/
│  ├─ App.tsx                 # layout + routes (/ and /tools/:slug)
│  ├─ routes/                 # Home (hero, search, catalog, recent, closure notice), ToolRoute (lazy + cancel)
│  ├─ tools/                  # registry.ts + one folder per tool (26 tools)
│  ├─ components/             # Header, Footer, ToolFrame, ToolDrop, Notice, CompareDialog, Console, …
│  ├─ hooks/usePressBench.ts  # press queue, settings, object URLs, ZIP downloads
│  └─ lib/                    # engine, compress, pdf*, pdfText, sheets, sheetIO, hash, qrPayloads,
│                             # passwords, units, timestamp, color, toolRuntime, recent, sample*, …
├─ test/                      # Vitest suites for the pure lib modules
├─ docs/screenshots/
├─ PRIVACY.md · TOOLS-TODO.md
└─ .github/workflows/         # ci.yml (Node 22 + 24), pages.yml (Pages deploy)
```

## Caveats (honest limits)

- **Spreadsheets are `.xlsx` and `.csv` only.** SheetJS was evaluated and rejected (stale npm release, remote code loading); Pulp uses `read-excel-file` + `write-excel-file`, so `.xls`, `.ods` and `.numbers` aren't supported. Formulas and cell styles are not carried; values only.
- **Excel/CSV → PDF prints through the browser.** Pulp renders a print-only sheet and opens the print dialog — pick "Save as PDF". Charts, cell colours, conditional formatting and headers/footers are not carried. Rows are capped (1,500 rows × 30 columns in the preview/sheet) to protect phone tabs.
- **PDF → Excel is a careful beta.** It reconstructs tables from text positions in text-based PDFs only — no OCR, no scanned pages. Neatly aligned tables come out clean; merged cells, multi-line cells and decorative layouts are approximate. Numbers stay as text unless cleaned up in Excel. Check the preview and the exported sheet before relying on it.
- **Watermark and page-number text uses PDF standard fonts (WinAnsi/Latin).** Characters outside that set are dropped with a warning rather than silently mangled.
- **Organize PDF removes pages from the new copy, not from the original file.** It is not redaction — pdf-lib may leave orphaned objects in the saved file.
- **PDF caps:** most PDF tools accept up to 150 MB (PDF to images 120 MB / 80 pages; Organize 120 MB / 100 pages). Big jobs are processed one page at a time to keep memory in check.
- **Images:** JPEG, PNG and WebP for the press and SVG source; the converter and Images-to-PDF accept JPEG/PNG/WebP/GIF(first frame)/BMP/AVIF up to 60 MB each, 60 images max. HEIC isn't supported. Canvas re-encoding strips EXIF/XMP/IPC metadata (orientation is applied first). A small flat PNG re-encoded as JPEG can grow — Pulp shows the amber `+N%` stamp.
- **Not in this release:** OCR, HEIC decoding, media/audio/video tools, compression of existing PDFs, form filling, signing and on-device AI. See [TOOLS-TODO.md](TOOLS-TODO.md) for the researched roadmap and what was deferred.
- **Output support depends on the browser's encoders.** If a browser can't encode the format you picked, the affected cards show an error rather than silently writing a different format.
- **Everything stays in memory.** Large batches are limited by the tab's memory; reloading clears open files. That's the trade-off for never uploading anything.
- **Service workers need HTTPS or localhost.** Opening `dist/index.html` from the filesystem won't register the worker; use `npm run preview` or the deployed site.

## Privacy

Read [PRIVACY.md](PRIVACY.md) for what is processed (in memory, on-device), what is stored (`pulp.settings.v1`, `pulp.recent.v1`, the shell + runtime caches) and how to verify that no file data leaves the tab.

## License

[MIT](LICENSE)
