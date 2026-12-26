# All For One — your local toolbox

**Heavy files, light work.** All For One is a private, offline-first local toolbox with **51 tools** for photos, PDFs, spreadsheets, text and everyday developer chores. Every tool runs inside your browser tab — drop a file, pick a tool, save the result. Nothing is uploaded, nothing is queued on a server, and there is no account.

[![CI](https://github.com/Abdullah-Shah-G/pulp/actions/workflows/ci.yml/badge.svg)](https://github.com/Abdullah-Shah-G/pulp/actions/workflows/ci.yml)
[![Deploy PWA](https://github.com/Abdullah-Shah-G/pulp/actions/workflows/pages.yml/badge.svg)](https://github.com/Abdullah-Shah-G/pulp/actions/workflows/pages.yml)
[![Live app](https://img.shields.io/badge/app-live-ff5a36)](https://abdullah-shah-g.github.io/pulp/)

**[Open All For One →](https://abdullah-shah-g.github.io/pulp/)** — installable as an app, works offline after first use, no account.

**Privacy promise:** every tool reads, processes and writes files in memory in this browser tab; nothing leaves your device. All For One has no backend, no analytics of its own and no remote fonts, and the tool code loads no third-party scripts. The production build ships a strict Content-Security-Policy that blocks any network connection except its own files. The public site is supported by Google AdSense advertising when enabled, which loads Google's ad script and cookies; see [PRIVACY.md](PRIVACY.md) for that disclosure, opt-outs and consent, and [LAUNCH-TODO.md](LAUNCH-TODO.md) for the launch-readiness checklist (ads are not enabled in this build).

![All For One's home page: "Heavy files, light work." above the searchable tool catalog](docs/screenshots/home.png)

Run it locally with **Node 22+**:

```bash
npm install
npm run dev        # http://localhost:5173 — service worker is skipped in dev
```

## What's inside

51 single-purpose tools across five shelves. Each page carries one clear job, a locally generated sample input so you can try it in one click, its own size/page limits in plain words, and a "runs on your device" note.

| Shelf | Tools |
| --- | --- |
| **Image studio** (15) | **Image press** (shrink JPEG/PNG/WebP to a quality or target KB), **Crop & rotate** (ratios, straighten, flip, 90° turns), **Photo editor** (brightness, contrast, saturation, warmth, grayscale/sepia/invert and more with live preview), **Image converter** (batch to JPEG/PNG/WebP), **SVG to PNG** (up to 4096 px, transparent or solid background), **Image to SVG** (median-cut palette trace to closed vector paths, 2–24 colours), **Social card maker** (exact social/OG presets with focal crop, letterbox and title text), **Meme maker** (six locally drawn templates, draggable impact text, 4096 px cap), **EXIF & metadata** (read camera, exposure, date and GPS metadata; strip metadata losslessly from JPEG/PNG/WebP), **Passport photo sheet** (EU/UK, US, China visa, Canada/Brazil and custom mm sizes, drag/zoom crop with a visual face guide, 300 dpi 4×6/A4 sheets with cut guides), **GIF maker** (up to 24 frames, local GIF89a encoder, delay, loop flag, 320/480/720 px, matte colour), **Extract animation frames** (GIF, animated WebP and APNG into a ZIP of PNGs plus `frames.json`), **Favicon generator** (16–512 px PNGs, `favicon.ico`, manifest snippet, ZIP), **Image collage** (up to 12 photos into a grid, row or column with gap, padding, background and cover/contain fit), **Image watermark** (text stamp with position, opacity, rotation, size, colour or tiled pattern, exported at full resolution). |
| **PDF workshop** (15) | **Merge PDF** (reorder, multi-file), **Split & extract PDF** (page ranges or one file per page in a ZIP), **Organize PDF pages** (thumbnail grid with rotate, reorder and remove), **Images to PDF** (page size, margins, orientation), **PDF to images** (JPG/PNG at 96/150/220/300 DPI), **PDF to text** (copy or `.txt` page by page), **Watermark PDF** (text, angle, opacity, position, tiled or corner), **PDF page numbers** (format, position, start, margin), **PDF metadata editor** (title, author, subject, keywords, creator, producer, language, dates), **Crop, rotate & resize PDF pages** (percent crop presets, lossless 90° rotation, fit/stretch to A4, Letter, Legal, A3 or A5), **Extract images from PDF** (JPEG copied byte-for-byte, Flate bitmaps decoded to PNG, ZIP + manifest), **Compare two PDFs** (word-by-word diff with side-by-side page thumbnails and a text report), **Compress PDF** (rasterise pages to JPEG or re-encode Flate images; honest no-download verdict when it isn't smaller), **Sign PDF** (draw, type or upload a signature and flatten it onto chosen pages — visual signature only), **Fill PDF forms** (AcroForm text boxes, checkboxes, dropdowns, radios and lists, optional flatten). |
| **Documents & sheets** (5) | **Excel & CSV to PDF** (XLSX/CSV print sheet → Save as PDF via the browser print dialog), **PDF to Excel** (rebuild tables from text-based PDFs into XLSX — clearly labelled beta), **Spreadsheet converter** (XLSX/CSV ↔ CSV/JSON/XLSX, sheet by sheet, delimiter and header options), **CSV viewer & cleaner** (paged table preview, sort, filter, find & replace, trim, dedupe, drop columns, export CSV/TSV/XLSX), **ZIP toolkit** (create a ZIP from files, or list an existing ZIP and extract selected files — all with bundled `fflate`). |
| **Text & code** (8) | **Text toolkit** (case, word/character counts, slug, sort/dedupe lines, lorem ipsum), **JSON formatter** (validate, pretty-print, minify with error positions), **Base64 & URL encoder** (UTF-8 text, files up to 25 MB, image previews and Base64 → image download), **Hash & checksum** (MD5, SHA-1, SHA-256/384/512 for text or files up to 100 MB), **UUID & ULID generator** (UUID v4, time-ordered UUID v7 and ULID in batches of up to 100, copy or `.txt`), **JWT decoder** (decode header/payload/expiry and verify HS256/HS384/HS512 locally), **Text diff** (line-by-line side-by-side and unified diff, copy or `.patch` download), **Regex tester** (live JS regex with highlighting, capture groups, flags, replace preview and presets). |
| **Everyday** (8) | **QR code generator** (text, link or Wi-Fi payload; PNG 256/512/1024 and SVG; colour presets + contrast check), **Password generator** (Web Crypto, entropy meter), **Unit converter**, **Timestamp converter**, **Colour converter** (HEX/RGB/HSL/OKLCH, WCAG contrast, image eyedropper and palette, CSS gradient), **Number bases, Roman numerals & aspect ratio**, **Calculators** (percentage, VAT, stacked discounts, loan/EMI, compound interest, salary, tip split), **Cron expression explainer** (5/6-field cron to plain English and next runs). |

| PDF to Excel — rebuilt table | Organize PDF | QR code |
| --- | --- | --- |
| ![PDF to Excel showing the sample report's Item/Region/Units/Revenue table as clean rows](docs/screenshots/pdf-to-excel.png) | ![Organize PDF pages with four page thumbnails and rotate/remove controls](docs/screenshots/organize-pdf.png) | ![QR code generator with a rendered link preview and PNG/SVG download buttons](docs/screenshots/qr-code.png) |

| Image press | Catalog | On a phone |
| --- | --- | --- |
| ![The press console with one pressed sample photo showing the saved size](docs/screenshots/image-press.png) | ![Image collage with four sample photos arranged in a 2×2 grid](docs/screenshots/image-collage.png) | <img src="docs/screenshots/mobile.png" alt="All For One's home page on a 390 px phone screen" width="260" /> |

**New in v2.2.0 — 19 more on-device tools:**

| | | |
| --- | --- | --- |
| ![GIF maker with four sample frames and animation settings](docs/screenshots/gif-maker.png) | ![Passport photo sheet with the sample portrait and face guide](docs/screenshots/passport-photo.png) | ![Compare two PDFs with a changed page and side-by-side thumbnails](docs/screenshots/compare-pdf.png) |
| ![Compress PDF with sample scan and two honest modes](docs/screenshots/compress-pdf.png) | ![Sign PDF with a typed signature placed on the preview](docs/screenshots/sign-pdf.png) | ![Fill PDF forms with the sample form fields](docs/screenshots/fill-pdf-form.png) |
| ![CSV viewer and cleaner with the messy sample table](docs/screenshots/csv-viewer.png) | ![Cron expression explainer with plain-English sentence and next runs](docs/screenshots/cron-explainer.png) | ![Regex tester with highlighted email matches](docs/screenshots/regex-tester.png) |
| ![Calculators showing the loan/EMI calculator](docs/screenshots/calculators.png) | ![Meme maker with the sample photo and impact text](docs/screenshots/meme-maker.png) | ![Social card maker with the sample photo and title](docs/screenshots/social-card.png) |
| ![EXIF and metadata panel for the tagged sample photo](docs/screenshots/exif-meta.png) | ![Image to SVG trace preview](docs/screenshots/image-trace.png) | ![Extract animation frames result with thumbnails](docs/screenshots/frame-extract.png) |
| ![Number bases converter showing decimal, binary, octal and hex](docs/screenshots/base-converter.png) | | |

The searchable catalog shows all 51 tools with category chips, search and recent tools:

![The searchable tool catalog with category chips](docs/screenshots/catalog.png)

Every screenshot is captured from the 51-tool `v2.2.0` production build (see `docs/screenshots/`).

## A production website, not just an app

- **Real pages for people and crawlers.** About, Contact & support, Privacy, Terms of use and Accessibility live at their own routes (`/about`, `/contact`, `/privacy`, `/terms`, `/accessibility`) with footer links on every page and a visible "Last updated 25 December 2026" date.
- **Pre-rendered per-route metadata.** `scripts/build-seo.mjs` runs after `vite build` and writes a static `index.html` for every tool (`/tools/<slug>/`) and every information page with its own title, description and canonical URL. A crawler that doesn't run JavaScript still gets the right metadata and a `200` from GitHub Pages; the same single app bundle boots from those files when a visitor arrives. The client keeps title, description, canonical and robots in sync on SPA navigation (`src/lib/meta.ts`). Unknown routes resolve to `noindex, follow`.
- **Shared content source.** Page slugs, titles, navigation labels, descriptions and the "last updated" date live in `src/content/pages.json` and are shared by the router, the footer, the metadata resolver and the post-build SEO script.
- **Crawler files.** `sitemap.xml` (57 URLs: home, 51 tools, 5 information pages) and `robots.txt` pointing at it are generated into `dist/`.
- **Structured data under a strict CSP.** The home page carries a static `WebApplication` JSON-LD block; instead of loosening the policy with `'unsafe-inline'`, the build hashes that exact block and allows only its SHA-256 hash in `script-src`. No other inline script is allowed.
- **Social sharing cards.** `index.html` carries Open Graph and Twitter Card metadata (`og:type`, `og:site_name`, `og:title`, `og:description`, `og:url`, `og:image` 1200×630, `twitter:card=summary_large_image`), and `public/og-image.png` (161 KB) is generated from the brand tokens by `npm run og` (`scripts/build-og.mjs`, local headless Chrome). `scripts/verify-build.mjs` checks the tags and that the image is present in the build.
- **Branding is all All For One.** Page title, manifest name/short name, header wordmark ("All For One" + "local toolbox" descriptor), footer, service worker caches, download prefixes (`allforone-…`), press output suffix (`-allforone`) and local storage keys all use the new name, while the site keeps its existing URL and repo history (`/pulp/`, `Abdullah-Shah-G/pulp`). The logo mark (`public/icons/icon.svg`, mirrored by `src/components/LogoMark.tsx`) is a single master drawn in the site's ink/paper/orange/mint tokens; `npm run icons` rasterises the PNG icons, `favicon.svg`, `favicon.ico` (16/32/48) and apple-touch icon from it, and `index.html` links `favicon.svg`, `favicon.ico` and `apple-touch-icon.png`.

## On-device, lazy, and tidy

**Runs on your device.** Every tool is plain browser code: Canvas and `OffscreenCanvas` for images, `pdf-lib` + `pdf.js` for PDFs, `read-excel-file`/`write-excel-file` for XLSX, `fflate` for ZIPs, `qrcode` for QR codes, Web Crypto for passwords and hashes. The PDF worker is served from the same origin; there is no CDN, no WASM, no OCR model and no AI service.

**Loads only when you open it.** The home page is a light shell: 23 precached files (~739 KB) including the app shell, fonts and icons, with a CI budget of 1.5 MB. Each of the 51 tools is a separate `React.lazy` route chunk fetched the first time you open it; heavy engines (the 1.24 MB `pdf.js` worker, `pdf-lib`, `qrcode`, XLSX I/O, `fflate`) live inside those lazy chunks and are fetched only when a tool needs them. The service worker runtime-caches each chunk/engine the first time it is fetched, so visited tools keep working offline; an unvisited tool opened offline shows a plain "not on this device yet" panel with a retry link instead of a broken screen.

**Returning home closes the tool.** Every tool runs its asynchronous work through a small run registry (`src/lib/toolRuntime.ts`). Batch queues, PDF loads, thumbnail renders, page rasters, sample generators and export steps register a cancellable run with the tool slug; pdf.js loading tasks and render tasks register cleanup that destroys the worker task, and the image press queue clears queued/running items. When you navigate back to the home page (or to another tool), the route cleanup cancels that tool's active runs, awaits its cleanup, and the home page shows a dismissible notice — *"Stopped N running task(s) in … when you returned home. Active tool work was cancelled and cleaned up."* If the work had already finished, no notice appears. Tools also clean up object URLs, uncancelled runs and timers on unmount. No stray downloads or background jobs survive a trip home.

## Install it as an app

All For One is a PWA: installable, standalone, and offline-capable.

- **Chrome / Edge (desktop, Android):** click **Install** in the header when the browser offers its install prompt, or use the install icon in the address bar / **Menu → Install page as app**.
- **iPhone / iPad (Safari):** **Share → Add to Home Screen**.
- **Firefox desktop:** no install prompt yet — All For One still works offline in a tab.

When All For One already runs as an installed app the Install button hides itself. If the browser hasn't offered an install prompt, the button opens these instructions instead.

## Offline and PWA details

- **Manifest** (`public/manifest.webmanifest`): standalone display, ink splash colour `#0c100f`, name and short name "All For One", relative `id` / `start_url` / `scope` and icon paths so the same build works at `/` and under `/pulp/`, icons at 192 px and 512 px plus a 512 px maskable icon (full-bleed charcoal tile, artwork inside the 80% safe zone), a 180 px apple-touch-icon, an SVG favicon and a multi-frame `favicon.ico`. All raster assets are generated once by `npm run icons` and committed; `npm run og` regenerates the social card.
- **Service worker** (`scripts/sw.template.js`, emitted to `dist/sw.js` by `scripts/build-sw.mjs` after `build-seo.mjs`): two versioned caches. The **shell cache** (`allforone-<version>-<hash>`) precaches only the eager shell — `index.html`, the entry bundle, CSS, bundled fonts, icons and manifest — and never contains lazy chunks, workers or engines. The **runtime cache** (`allforone-runtime-<version>-<hash>`) stores lazy tool chunks, engines and the PDF worker the first time they're fetched, cache-first, so they work offline afterwards. Both names include the build hash; on activate, stale `allforone-*` caches and legacy `pulp-*` caches from earlier versions are deleted.
- **Fetch strategy:** same-origin GETs only. Navigations are network-first with a cached `index.html` fallback, so deep links and offline reloads boot the app. Hashed assets and lazy chunks are cache-first. Nothing outside the scope of `sw.js` is touched. Route HTML pages (`/about/index.html`, etc.) stay out of the precache so a new deploy can never be shadowed by an old cached page.
- **Updates:** when a new worker takes over a page that was already controlled, a toast offers **Reload**. Every build produces new cache names.
- **Registration:** only in production builds (`src/lib/pwa.ts`), with `scope` set to the Vite base. Dev never registers a worker, so HMR is never cached.
- **CSP:** injected into `index.html` at build time only (`vite.config.ts`): `default-src 'self'; script-src 'self' 'sha256-<JSON-LD hash>'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; worker-src 'self' blob:; connect-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`. The SHA-256 hash allows only the static `WebApplication` JSON-LD block on the home page; no other inline script is permitted. Fonts are bundled through Fontsource. No `'wasm-unsafe-eval'` is needed because no tool uses WASM.
- **Deploy:** GitHub Pages workflow builds with `VITE_BASE=/pulp/`, copies `index.html` to `404.html` for client-side routing on a static host, and uploads `dist/`.

## How a photo is pressed

`src/lib/engine.ts` decodes with `createImageBitmap` (so EXIF orientation is applied; an `<img>` fallback covers browsers without it), paints onto an `OffscreenCanvas` (falling back to `<canvas>`) with high-quality smoothing, and encodes with `convertToBlob` / `toBlob`. JPEG output is painted over white because JPEG has no alpha; WebP and PNG keep transparency. After encoding, All For One checks the returned MIME type — if a browser silently falls back to PNG when asked for WebP, the photo shows an error telling you to pick JPEG or PNG. The target-size search lives in `src/lib/compress.ts` and is unit-tested with a fake encoder.

## Tests and checks

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # ESLint 10 flat config (includes React Compiler + hooks rules)
npm test            # 60 Vitest files / 651 tests, no browser or network needed
npm run build       # typecheck, Vite production build, SEO route pages + sitemap, then generate dist/sw.js
npm run verify      # CSP, manifest + icons, SEO pages + sitemap + robots, shell precache closure/budget, runtime cache
npm run preview     # serve the production build (service worker active)
```

`npm run verify` checks that the manifest parses and names the brand, icon PNGs match their declared sizes, `favicon.ico`/`favicon.svg`/apple-touch icons exist and are linked, the Open Graph/Twitter card metadata and `og-image.png` are present, the CSP matches the expected policy and its `script-src` SHA-256 hash matches the JSON-LD block, the home title/description/canonical are exact, all 51 tool routes and 5 information routes have pre-rendered HTML with their own title/description/canonical, `sitemap.xml` (57 URLs) and `robots.txt` are present, the shell cache (`allforone-<version>-<hash>`) holds only eager shell files (no route pages, no lazy tool chunks, no PDF worker, no `.wasm`) under the 1.5 MB budget, every eager script/style/font is precached, the runtime cache name is present, and the service worker still cleans up legacy `pulp-*` caches. Pass the expected base after a subpath build: with `dist/404.html` copied from `index.html`, run `npm run verify -- /pulp/`.

The unit tests cover the pure logic in `src/lib/`: image dimension fitting and compression search, crop/rotate/editor geometry, EXIF orientation and metadata parsing/stripping, ICO packing, SVG sizing, collage layout planning, image-watermark placement, social-card and meme layout/composition, image tracing, passport photo presets/crop/sheet layout, GIF LZW encoding/decoding, animation container parsing (APNG compositing, animated WebP frame repackaging), PDF page ranges and operations, PDF text line/table reconstruction, PDF form reading/filling/validation, PDF metadata edit, crop/rotate/resize geometry, embedded image extraction (BMP output), text comparison and compression helpers, XLSX/CSV/JSON conversion, CSV cleaning/querying, text utilities, JSON formatting, encodings, hash helpers, password entropy, UUID v4/v7 and ULID generation/validation, JWT base64url decoding and HMAC verification, line-diff stats/patch building, regex matching/replacement helpers, number-base/Roman/aspect helpers, calculators, cron parsing/next-run maths, QR payload building, unit/timestamp/colour conversions (OKLCH, palettes, gradients), recent-tool storage (including legacy `pulp.*` migration), tool-run cancellation and closure summaries, site metadata resolution (`src/lib/meta.ts` / `site.ts`) and ZIP naming/archiving.

The production build has also been driven end to end in headless Chrome against the production `dist/` on every release: the v2.1.1 run had 200 checks covering all 32 then-shipped tool flows plus lifecycle checks (cancelling a running render by returning home, finished work showing no notice, idle tool) with zero console or CSP errors; the v2.2.0 work adds per-tool headless Chrome checks for each of the 14 new or extended tools (image trace, social card, meme, EXIF, colour sampler/gradient, Base64 image, passport photo, GIF maker, frame extraction including GIF/APNG/animated WebP fixtures, PDF metadata, crop/rotate/resize pages, extract PDF images, compare PDFs, compress PDF, sign PDF, fill forms, CSV viewer, regex tester, bases/Roman/aspect, calculators and cron), each asserting downloaded artifact contents and zero console/CSP errors. Downloaded artifacts were inspected independently (page counts and page order for merge/split/organize, PDF page sizes and embedded images, watermark text per page, page-number labels, rendered PNG dimensions, extracted text, XLSX cell values for the sample table, ZIP entries/extracted files, downloaded UUID/ULID lists, decoded JWT payloads, unified diff patches, full-resolution watermarked images and collage dimensions). A separate `/pulp/` subpath run verified: the shell cache holds exactly the eager 22 files, the runtime cache starts empty, the first load fetches no tool chunk or worker, QR and PDF-to-images load on click and populate the runtime cache with their chunks/pdf.js worker, and with the server actually shut down the home page, a visited QR tool and a visited PDF renderer all work offline while an unvisited tool shows the friendly fallback. A production-site run verified the pre-rendered metadata for tool and information pages, runtime metadata updates on SPA navigation, 320/390 px phone layouts, the skip link, the footer links on all five pages and zero CSP violations from the JSON-LD under the hashed policy.

## Project structure

```text
pulp/
├─ index.html                 # title/description/canonical/JSON-LD, %BASE_URL% links, <!--csp--> placeholder
├─ public/
│  ├─ manifest.webmanifest
│  └─ icons/                  # svg + committed PNGs (192, 512, maskable, apple-touch, favicon)
├─ scripts/
│  ├─ build-icons.mjs         # rasterise icon.svg → PNGs, favicon.svg, favicon.ico (headless Chrome)
│  ├─ build-og.mjs            # render the 1200×630 social card public/og-image.png
│  ├─ build-seo.mjs           # postbuild: per-route HTML pages, sitemap.xml, robots.txt
│  ├─ sw.template.js          # service worker: shell precache + runtime cache + legacy cleanup
│  ├─ build-sw.mjs            # postbuild: split eager shell / lazy files, hash, write dist/sw.js
│  └─ verify-build.mjs        # CSP/JSON-LD hash, manifest, icons, SEO pages, sitemap, precache checks
├─ src/
│  ├─ App.tsx                 # layout, routes (/, /tools/:slug, info pages) + document metadata sync
│  ├─ content/pages.json      # info page slugs, titles, labels, descriptions, updated date
│  ├─ routes/                 # Home, ToolRoute (lazy + cancel), InfoPage (legal/trust pages)
│  ├─ tools/                  # registry.ts + one folder per tool (51 tools)
│  ├─ components/             # Header, Footer, ToolFrame, ToolDrop, Notice, CompareDialog, Console, …
│  ├─ hooks/usePressBench.ts  # press queue, settings, object URLs, ZIP downloads
│  └─ lib/                    # engine, compress, pdf*, pdfText, sheets, sheetIO, hash, qrPayloads,
│                             # passwords, units, timestamp, color, toolRuntime, recent, sample*, site, meta, …
├─ test/                      # Vitest suites for the pure lib modules
├─ docs/screenshots/
├─ PRIVACY.md · TOOLS-TODO.md
└─ .github/workflows/         # ci.yml (Node 22 + 24), pages.yml (Pages deploy)
```

## Caveats (honest limits)

- **Spreadsheets are `.xlsx` and `.csv` only.** SheetJS was evaluated and rejected (stale npm release, remote code loading); All For One uses `read-excel-file` + `write-excel-file`, so `.xls`, `.ods` and `.numbers` aren't supported. Formulas and cell styles are not carried; values only.
- **Excel/CSV → PDF prints through the browser.** All For One renders a print-only sheet and opens the print dialog — pick "Save as PDF". Charts, cell colours, conditional formatting and headers/footers are not carried. Rows are capped (1,500 rows × 30 columns in the preview/sheet) to protect phone tabs.
- **PDF → Excel is a careful beta.** It reconstructs tables from text positions in text-based PDFs only — no OCR, no scanned pages. Neatly aligned tables come out clean; merged cells, multi-line cells and decorative layouts are approximate. Numbers stay as text unless cleaned up in Excel. Check the preview and the exported sheet before relying on it.
- **Watermark and page-number text uses PDF standard fonts (WinAnsi/Latin).** Characters outside that set are dropped with a warning rather than silently mangled.
- **Organize PDF removes pages from the new copy, not from the original file.** It is not redaction — pdf-lib may leave orphaned objects in the saved file.
- **PDF caps:** most PDF tools accept up to 150 MB (PDF to images 120 MB / 80 pages; Organize 120 MB / 100 pages). Big jobs are processed one page at a time to keep memory in check.
- **Images:** JPEG, PNG and WebP for the press and SVG source; the converter and Images-to-PDF accept JPEG/PNG/WebP/GIF(first frame)/BMP/AVIF up to 60 MB each, 60 images max. HEIC isn't supported. Canvas re-encoding strips EXIF/XMP/IPC metadata (orientation is applied first). A small flat PNG re-encoded as JPEG can grow — All For One shows the amber `+N%` stamp.
- **New in v2.1.1 — limits worth knowing:** Image collage holds up to 12 images and caps the longest side at 6,000 px (very wide rows or columns are scaled down). Image watermark exports at full input resolution (no file-size cap beyond the browser's canvas limit, roughly 100 MP). UUID/ULID batches are 1–100 per click; UUID v7 and ULID are time-ordered, not secret. JWT decoding never sends a token anywhere and signature verification covers HMAC (HS256/HS384/HS512) only — RS/ES/PS tokens decode but are not verified, and secrets stay in tab memory. Text diff works line by line on inputs up to 2,000 lines. ZIP toolkit reads/writes uncompressed and deflated archives only (no encrypted ZIPs, ZIP64, RAR or 7z).
- **New in v2.2.0 — limits worth knowing:** **Image to SVG** traces a quantised palette on a grid of at most 256 px (flat shapes, not photo-realistic curves; 2–24 colours). **Social card maker** caps output at 2× the preset size; **Meme maker** allows six local templates and draggable text at up to 4096 px. **EXIF & metadata** reads JPEG/PNG/WebP metadata; stripping is lossless for JPEG/PNG/WebP (ICC profiles kept) and re-encodes other formats after the metadata panel is shown. **Passport photo sheet** uses common 2026 sizes and a visual head/shoulder guide only — no face detection, no legal guarantee; print at 100%. **GIF maker** caps 24 frames (30 MB / 40 MP each) with one shared 256-colour palette and no dithering; delays snap to 10 ms. **Extract animation frames** handles GIF, 8-bit non-interlaced APNG and animated WebP (repackaged ANMF frames decoded by the browser), extracts up to 60 frames into PNGs + `frames.json`, caps 40 MB / 16 MP canvas / 150 MP total; masks are noted but not applied. **PDF metadata editor** reads/writes the Info dictionary and `/Lang`; XMP streams aren't rewritten and re-saving invalidates existing digital signatures. **Crop, rotate & resize PDF pages** bakes crops into the page box (not redaction) and doesn't move annotations/forms. **Extract images from PDF** copies plain JPEG streams and decodes 8-bit Flate/unfiltered gray/RGB bitmaps; CMYK, 16-bit, indexed, JPX/CCITT are listed as skipped; masks aren't applied; 200-image cap. **Compare two PDFs** compares extracted text word by word (80 pages / 12,000 words per page), ignores formatting and reports scanned/curve-text PDFs as identical. **Compress PDF** rasterises pages (text becomes an image at 72–200 dpi JPEG) or re-encodes 8-bit Flate images as JPEG (already-JPEG images kept); if the output isn't smaller it says so and offers no download; 40 MP per rasterised page. **Sign PDF** places a visual, flattened signature (draw/type/upload) on up to 100 pages — not a certificate-based digital signature; annotations/forms aren't moved. **Fill PDF forms** covers AcroForm text, checkboxes, dropdowns, radios and option lists; XFA-only forms, signature fields and buttons aren't supported; unknown options are refused rather than written. **CSV viewer & cleaner** processes up to 100,000 rows (30 MB) and shows 50 per preview page; **Regex tester** caps 500 matches / 100,000 characters and warns about nested quantifiers but can't interrupt JavaScript's regex engine; **Number bases** use exact BigInt whole numbers (fractions rejected with a note), **Roman numerals** cover 1–3,999,999 with overlines above 3,999 in canonical form only, **aspect ratios** scale from either side.
- **Not in this release:** OCR, HEIC decoding, media/audio/video tools, PDF password protection/unlock (`qpdf-wasm`), PDF ↔ Word conversion, XFA-only forms, barcode generation/scanning and on-device AI models. See [TOOLS-TODO.md](TOOLS-TODO.md) for the researched roadmap and what was deferred.
- **Output support depends on the browser's encoders.** If a browser can't encode the format you picked, the affected cards show an error rather than silently writing a different format.
- **Everything stays in memory.** Large batches are limited by the tab's memory; reloading clears open files. That's the trade-off for never uploading anything.
- **Service workers need HTTPS or localhost.** Opening `dist/index.html` from the filesystem won't register the worker; use `npm run preview` or the deployed site.

## Privacy

Read [PRIVACY.md](PRIVACY.md) for what is processed (in memory, on-device), what is stored (`allforone.settings.v1`, `allforone.recent.v1`, the shell + runtime caches) and how to verify that no file data leaves the tab.

## License

[MIT](LICENSE)
