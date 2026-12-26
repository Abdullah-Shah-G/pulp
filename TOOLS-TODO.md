# All For One — browser toolbox expansion TODO

Status: `[ ]` not started · `[~]` in progress · `[x]` shipped

> **TODO capture rule:** every prompt, audit or review result that produces
> tool/feature/roadmap/deferred work must be appended here (or in
> `LAUNCH-TODO.md` for launch/security/CI/owner work) as self-contained
> checkboxes, and mirrored with a short pointer in workspace `../TODO.md`, so
> another model can continue cold when context/limits run out. Never mark
> `[x]` without verified evidence; never store secrets.

Goal: grow **All For One** from a single image press into a private, offline-first
toolbox — one place for the everyday jobs people currently bounce between
iLovePDF, Smallpdf, TinyWow, Squoosh, Photopea, random converter sites and
developer-tool sites. Every tool runs in the tab: no uploads, no accounts, no
task limits, no watermarks, no remote scripts or fonts.

Research snapshot: December 2026. Sizes and library facts come from the sources
linked under [Research](#research-landscape); re-check versions before building.

> **v2.0.0 status (December 2026): 26 tools shipped.** Image studio (6),
> PDF workshop (8), Documents & sheets (3), Text & code (4) and Everyday (5),
> all on-device, lazy-loaded on first click and cleaned up when you return home.
> Phases 4 (OCR/HEIC/scanning), 5 (media) and 8 (on-device AI) and the remaining
> catalog items are **deferred** — no WASM or model downloads shipped in this
> release, so the CSP stays without `'wasm-unsafe-eval'`. See
> [Deferred beyond v2.0.0](#deferred-beyond-v200) at the bottom.
>
> **v2.1.0 status (December 2026): production website.** Pulp was renamed to
> **All For One** (same repo/URL); the site gained static per-route
> metadata for all 26 tools + 5 information pages, sitemap.xml + robots.txt,
> a hashed JSON-LD CSP allowance, and a privacy/storage rename with legacy
> migration. Tool scope is unchanged (still 26 tools, no WASM).
>
> **v2.1.1 status (December 2026): 32 tools + brand polish.** Six on-device
> tools shipped — **Image collage**, **Image watermark**, **ZIP toolkit**,
> **UUID & ULID generator**, **JWT decoder** and **Text diff** (all lazy,
> no WASM). Also shipped: the new brand mark with regenerated PNG/ICO/SVG
> icons, Open Graph/Twitter social cards with a generated 1200×630 preview
> (`public/og-image.png`), and refreshed docs + screenshots. Still deferred:
> WASM/OCR/HEIC/scanning, media, on-device AI, the remaining PDF/document/
> image/utility catalog items, and the polish items below. See
> [Shipped in v2.1.1](#shipped-in-v211) at the bottom.
>
> **v2.3.0 status (December 2026, scope closed on local `main`): 62 tools.**
> Competitor sweep of iLovePDF, Smallpdf, TinyWow, iLoveIMG and 11zon recorded
> under [Competitor tool sweep](#competitor-tool-sweep-december-2026--for-v230-1).
> 25 of the 32 buildable gaps shipped in v2.3.0: **Barcode generator**, **Date,
> number & size formatters**, HTML-entity / hex / binary / decimal encoders
> (Entities / hex tab in Base64 & URL encoder), **Subnet, chmod & HTTP status**,
> **JSON, YAML, XML & CSV converter** (with CSV split), **PDF ↔ Word,
> Markdown, HTML, CSV & PowerPoint**, **Merge PDF and images**, **PPTX, ODP &
> EPUB to PDF**, **Image to grayscale**, **Image upscaler**, **Image splitter**
> and **Circle crop & rounded images** (circle / rounded / squircle / square,
> transparent background, border ring, shadow). 73 Vitest files / 818 tests;
> static SEO 62 tool pages, sitemap 68 URLs; shell 23 files / ~758 KB.
> **Explicitly deferred out of v2.3.0 to the post-launch backlog (not blockers):**
> border/frame (A14), pixelate (A16), flip & rotate (A17), signature resize
> (A19), Markdown editor (A29), invoice generator (A30) and word/char diff
> (A31) — overlapping or lower-demand jobs that would delay launch; see the
> marked rows below.
>
> Launch-readiness pass (privacy/ads policy, security, SEO/GEO/AEO, static
> fallback, llms.txt, JSON-LD version, README/AGENTS and screenshots sync):
> see `LAUNCH-TODO.md`.
>
> **v2.2.0 status (December 2026): 51 tools.** Fourteen new tools and two
> extended tools shipped on-device, lazy and without WASM: **Image to SVG**,
> **Social card maker**, **Meme maker**, **EXIF & metadata**, **Passport photo
> sheet**, **GIF maker**, **Extract animation frames**, **PDF metadata editor**,
> **Crop, rotate & resize PDF pages**, **Extract images from PDF**, **Compare
> two PDFs**, **Compress PDF**, **Sign PDF**, **Fill PDF forms**, **CSV viewer &
> cleaner**, **Regex tester**, **Number bases/Roman numerals/aspect ratio**,
> **Calculators**, **Cron expression explainer**, plus extended **Colour
> converter** (OKLCH, image eyedropper/palette, CSS gradient) and **Base64 &
> URL encoder** (image previews, Base64 → image). Also shipped: the
> drop-anywhere file router. 60 Vitest files / 651 tests; static SEO 51 tool
> pages, sitemap 57 URLs; shell 23 files / ~739 KB. Still deferred: WASM/OCR/
> HEIC/scanning, media, PDF protect/unlock and PDF↔Word, on-device AI, image
> upscaler, Markdown/DOCX/invoice tools, barcode generator and scanner, and the
> polish items. See [Shipped in v2.2.0](#shipped-in-v220-51-tools) at the
> bottom.

---

## Guardrails (non-negotiables)

- **Zero upload, zero backend, zero account.** Same promise as `PRIVACY.md`:
  files are read, processed and written in memory in the tab. Network is only
  ever used to fetch All For One's own static assets (code, WASM, workers, models,
  language data) from the same origin.
- **Keep the shell light.** The installed PWA must stay small. The default
  service-worker precache covers the app shell + core image tools only (budget:
  **≤ 1.5 MB uncompressed**, no `.wasm`, no models). Every other tool is a
  lazy route chunk loaded on first visit, and heavy engines (pdf.js worker,
  Tesseract, libheif, ffmpeg, ONNX models) are downloaded only when someone
  actually opens that tool. The SW runtime-caches those chunks on first fetch so
  the tool keeps working offline afterwards ("offline after first use").
- **No CDN, ever.** All libraries are bundled or self-hosted under the base
  path. Models and language data live in `public/` and are fetched from
  `'self'`, then cached (Cache Storage / IndexedDB by the library).
- **CSP stays tight.** When WASM lands, add `'wasm-unsafe-eval'` to
  `script-src` (and keep `worker-src 'self' blob:`); do **not** loosen
  `connect-src 'self'`. Extend `scripts/verify-build.mjs` to fail if a build
  references an external origin, ships a source map, or precaches a WASM/model.
- **Honest results, like All For One's amber `+N%` stamp.** If a file grew, say so. If
  a conversion is lossy, say what was lost. If a capability is heuristic or
  browser-dependent, label it (e.g. "beta", "text-based PDFs only").
- **State limits before work starts.** Per-tool size/page/megapixel caps in plain
  words; reject early to protect phone tabs. Free bitmaps/canvases/workers in
  `finally` blocks and process memory-heavy jobs sequentially (one at a time).
- **Same design language.** Darkroom contact-sheet: ink `#0c100f`, paper
  `#f4f1e6` result cards, press orange `#ff5a36`, mint `#6ee7c8`, amber
  `#ffb454`; Bricolage Grotesque / Instrument Sans / DM Mono. Tool pages reuse
  the drop zone, result cards, compare dialog and notices rather than inventing
  new chrome.

---

## Platform groundwork (do first)

- [x] **Routing + tool registry.** Add `react-router` (`BrowserRouter` with
      `basename={import.meta.env.BASE_URL}`; the Pages workflow already copies
      `index.html` → `404.html` so deep links work). Tools live at
      `/tools/<slug>` and are registered in one `tools/registry.ts`: slug, title,
      category, description, icon, keywords, input accept list, route lazy
      import, weight class, limits. The registry drives the home grid, search,
      related tools and tests.
- [x] **Home becomes a tool launcher.** Keep the image press as the featured
      hero; below it a searchable, categorised grid ("What do you need to do?")
      with recently used tools (`localStorage`, `allforone.recent.v1`, migrated from legacy `pulp.recent.v1`). Press
      `/` to focus search; show category chips (Image, PDF, Documents, Text,
      Developer, Media, QR & codes, Everyday, On-device AI). Old single-page
      press stays one click away.
- [x] **Drop-anywhere file router.** Shipped in v2.2.0: `src/lib/fileRouter.ts`
      sniffs the file kind from name/MIME, `src/components/FileRouter.tsx` opens
      a chooser of compatible tools when files are dropped or pasted on the home
      or information pages, and `src/lib/fileHandoff.ts` passes the files to the
      chosen tool's own drop zone in memory only (never stored). Tool-level drop
      zones keep handling their own drops. Suggested routes: PDF → merge, split,
      organise, images, text, Excel, watermark, page numbers; image → press,
      crop, editor, converter, collage, watermark, favicon; SVG → SVG to PNG;
      XLSX/CSV → Excel to PDF or spreadsheet converter; ZIP → ZIP toolkit;
      JSON/text/code → text, JSON, diff, hash, ZIP; unknown → hash or ZIP.
      Audio/video drops say honestly that media tools aren't built yet. No OCR,
      compress or media targets yet.
- [x] **Lazy tool framework.** `React.lazy` routes with a loading state; a shared
      `ToolFrame` (title, one-line promise, privacy chip, limits, result panel,
      "how it works" note); a shared `useToolJob` hook for queued jobs with
      progress, cancel, errors and object-URL cleanup — mirroring
      `usePressBench`.
- [x] **Service-worker split.** Rework `scripts/build-sw.mjs` to precache an
      explicit core set (app shell, fonts, index, sample; no `assets/` chunks
      over a size threshold, no `.wasm`, no models) and runtime-cache
      cache-first for hashed lazy chunks + on-demand assets (`.wasm`,
      `traineddata`, `.onnx`, worker scripts) under a versioned cache. Bump
      `CACHE_VERSION`/manifest hash so existing installs update cleanly; keep
      stale `allforone-*` and legacy `pulp-*` cleanup.
- [x] **`verify-build.mjs` additions.** Precache budget, no external URLs, no
      `.wasm`/models in precache, route count/registry consistency, CSP contains
      `'wasm-unsafe-eval'` only when WASM is present, `404.html` matches.
- [x] **Docs + release.** Update `README.md` (tool catalog, screenshots),
      `PRIVACY.md` (on-device models, per-tool storage keys, cache names),
      `AGENTS.md` (repo conventions for adding a tool), version → `2.0.0`,
      GitHub release notes. Add a "All For One is now a toolbox" section to the site.

### Conventions for every new tool

- Pure logic in `src/lib/<area>/` with Vitest unit tests (no DOM where possible).
- Tool UI in `src/tools/<slug>/`; one default export route component.
- A sample/demo input built locally (generated PDF/CSV/image) so a stranger can
  try the tool in one click, like "Press a sample photo".
- Add a `verify` / CDP e2e step (reuse the patterns in
  `Temp/opencode/pulp-check/*.mjs`) and check mobile 320/390 px, keyboard access,
  zero console errors.
- Report the tool's lazy weight + first-use download size on its page.

---

## Research landscape

What already exists and what we borrow / avoid:

| Source | What it is | Takeaway for All For One |
| --- | --- | --- |
| [IT-Tools](https://it-tools.tech/) | 80+ dev utilities, self-hosted (~29 MB image), GPL-3.0 | Dev/text/converters are tiny and high value; last release Oct 2024 — keep ours fresh. |
| [Omni-Tools](https://omnitools.app/) | 100+ file tools (image, PDF, video, audio, CSV), MIT, active v0.7 | Good catalog reference; some media tools fetch ffmpeg/Ghostscript from CDNs — avoid that, self-host or skip. |
| [Stirling PDF](https://stirling.com/tools) | 100+ PDF tools (57 + 48 conversions), self-hosted | Gold-standard PDF list; many tools are server/Java-side — only the browser-doable subset goes in All For One. |
| [nopa.space](https://nopa.space/apps) | 62 browser apps as a PWA (PDF, image, OCR, audio, QR, notes, kanban); "under 100 MB for the whole desk"; models fetched once | Closest product shape to what All For One can become: file → tool routing, desktop-like launcher, offline after first visit, local AI. |
| [clean.tools](https://clean.tools/) | Client-side image/PDF/text/dev/finance/time/media tools | Category coverage checklist. |
| [inyourbrowser.com](https://www.inyourbrowser.com/pdf-tools) | pdf-lib + pdf.js PDF tools | Exact browser PDF scope and honest compression caveats. |
| [pdf4.dev](https://pdf4.dev/) | 20+ browser PDF tools | Notes on pdf-lib traps (orphan objects, form fields, coordinates). |
| [TinyWow](https://tinywow.com/), iLovePDF, Smallpdf, Sejda, PDF24 | The upload-model incumbents | The jobs people actually search for; every one of them is a candidate tool. |

### Competitor tool sweep (December 2026) — for v2.3.0

Surveyed on 25 December 2026: **iLovePDF** (home + full tool nav), **Smallpdf**
(home + full tool nav), **TinyWow** (tools index), **iLoveIMG** (home + full
nav) and **11zon** (home + full nav). The upload-model sites cover a lot we
already ship (merge/split/compress/images↔PDF/PDF→text/convert/watermark/page
numbers/sign/forms/compare/crop/rotate/organize/extract/OCR/HEIC/Excel/CSV/
ZIP/password/QR/html-to-image). These are the gaps worth adding on-device.

**A — Buildable in v2.3.0 with zero new runtime dependencies, no WASM, no
network (planned for this release):**

| # | Tool | Seen on | Notes / All For One approach |
| --- | --- | --- | --- |
| A1 | **PDF to Word (.docx)** | iLovePDF, PDF24, Smallpdf, 11zon | Beta: pdf.js text + layout heuristics → minimal OOXML `.docx` via fflate (ZIP of `[Content_Types].xml`, `_rels`, `document.xml`, `styles.xml`, docProps); headings by glyph size, paragraphs, bullet/numbered lists. — **shipped in v2.3.0** in **PDF ↔ Word, Markdown, HTML, CSV & PowerPoint** |
| A2 | **PDF to Markdown** | iLovePDF (new) | Headings from text height, paragraphs, bullet/numbered lists, markdown tables from `itemsToTable`, page breaks; `.md` download. — **shipped in v2.3.0** in **PDF ↔ Word, Markdown, HTML, CSV & PowerPoint** |
| A3 | **HTML to PDF** (paste HTML / source) | iLovePDF, Smallpdf, 11zon | Strip tags/scripts/styles, headings and lists → styled text PDF with `@page` size (A4/Letter); no remote URLs or scripts fetched. — **shipped in v2.3.0** in **PDF ↔ Word, Markdown, HTML, CSV & PowerPoint** (tags stripped + text laid out; no CSS layout engine) |
| A4 | **Text / Markdown → PDF** | iLovePDF (txt), 11zon, Smallpdf | Wrap text to A4/Letter margins with pdf-lib standard fonts, headings/bold/list/code/rule styling for Markdown, honest dropped-character warning. — **shipped in v2.3.0** in **PDF ↔ Word, Markdown, HTML, CSV & PowerPoint** |
| A5 | **PDF to HTML** | 11zon, TinyWow (html) | Text-based PDF → standalone escaped HTML (headings, paragraphs, lists, print page breaks); no scripts. — **shipped in v2.3.0** in **PDF ↔ Word, Markdown, HTML, CSV & PowerPoint** |
| A6 | **PDF to CSV** | iLovePDF (listed) | Reuse `itemsToTable` → CSV/TSV download with delimiter option; states when no tables were found. — **shipped in v2.3.0** in **PDF ↔ Word, Markdown, HTML, CSV & PowerPoint** |
| A7 | **PDF to PowerPoint (.pptx)** | iLovePDF, 11zon, Smallpdf | Beta: each page rendered to JPEG (pdf.js) → minimal OOXML `.pptx` via fflate; one full-slide picture per page. — **shipped in v2.3.0** in **PDF ↔ Word, Markdown, HTML, CSV & PowerPoint** |
| A8 | **Merge PDF and image** | 11zon, TinyWow | Combine multiple PDFs and images: PDF pages copied losslessly, each image becomes a page (fit / A4 / Letter, margin, JPEG quality); images placed after the PDFs, before them, or after a chosen page of the first PDF. — **shipped in v2.3.0** as **Merge PDF and images** |
| A9 | **PPTX / ODP → PDF** | iLovePDF, Smallpdf, 11zon | PPTX/ODP are ZIP + XML: read slide titles, body paragraphs and PowerPoint speaker notes in shape order, one heading + paragraphs section per slide → text-laid-out PDF with standard fonts (beta: geometry/themes/images/charts not recreated; dropped-character count reported). — **shipped in v2.3.0** as **PPTX, ODP & EPUB to PDF** |
| A10 | **EPUB → PDF** | Smallpdf, 11zon, TinyWow | EPUB is ZIP + XHTML: read the container → OPF manifest/spine, strip tags/scripts/styles, turn headings, paragraphs and lists into chapters → PDF; no DRM files; falls back to alphabetical XHTML when the spine is empty. — **shipped in v2.3.0** as **PPTX, ODP & EPUB to PDF** |
| A11 | **Barcode generator** | 11zon, TinyWow | Code 128, EAN-13, UPC-A, Code 39, ITF-14 with check digits; SVG + PNG; bulk from CSV.  — **shipped in v2.3.0** |
| A12 | **Image upscaler (canvas)** | TinyWow, iLoveIMG | 1.5×/2×/3×/4× presets plus a 1–8× custom slider; stepped bicubic scaling in ≤2× passes, optional 0–200% unsharp mask, or nearest-neighbour for pixel art; live capped preview; output capped at 40 MP with an amber “capped” warning; honest that it is interpolation, not AI. — **shipped in v2.3.0** as **Image upscaler** |
| A13 | **Circle crop / round image** | 11zon, iLoveIMG (profile) | Circle, rounded square (radius slider), squircle (superellipse) or square; 64–2048 px presets + 16–4096 custom; cover/contain fit; transparent / white / black / custom background; border ring with colour swatches + custom colour; padding between ring and photo; drop-shadow slider; checkerboard preview; alpha PNG/WebP or flattened JPEG. — **shipped in v2.3.0** as **Circle crop & rounded images** |
| A14 | **Image border / frame** | TinyWow, iLoveIMG | Border width, colour, radius, shadow, optional inner stroke; PNG/JPEG/WebP. — **deferred out of v2.3.0** (overlaps Circle crop & rounded images / Image watermark; post-launch backlog) |
| A15 | **Image splitter** | TinyWow, 11zon (grid) | Split into N×M tiles (2×2–4×4 presets or 1–16 columns/rows) or fixed pixel tiles, optional overlap, live tile-grid preview, tile count/sizes summary, 200-tile cap; downloads tiles named `stem-rNN-cNN.png` in a ZIP (or a single image for 1 tile). — **shipped in v2.3.0** as **Image splitter** |
| A16 | **Pixelate / mosaic** | TinyWow | Region or whole image block size, optional pixel-grid overlay; PNG/JPEG/WebP. — **deferred out of v2.3.0** (post-launch backlog) |
| A17 | **Flip & rotate image** | TinyWow, iLoveIMG | Horizontal/vertical flip, 90° steps, arbitrary angle with auto-crop; batch + ZIP. — **deferred out of v2.3.0** (single-image flip/rotate already exists in Crop & rotate; batch version is post-launch backlog) |
| A18 | **Image to grayscale** | TinyWow | Grayscale, sepia, invert, threshold (`0..254` cut-off), cool and warm presets with brightness, contrast and vignette sliders plus a live before/after split; PNG/JPEG/WebP export at full resolution. — **shipped in v2.3.0** as **Image to grayscale** |
| A19 | **Photo signature resize** | 11zon | Crop/clean a signature or photo to exam/visa presets (cm/mm/px at DPI), white background, auto-trim, max KB JPEG. — **deferred out of v2.3.0** (Passport photo sheet covers ID photos; signature presets are post-launch backlog) |
| A20 | **JSON → YAML** | TinyWow (implied), IT-Tools | Hand-written YAML emitter (2-space, quoting rules, multiline strings) + YAML subset parser for YAML → JSON; round-trip tests. — **shipped in v2.3.0** in **JSON, YAML, XML & CSV converter** |
| A21 | **JSON ↔ XML** | TinyWow, IT-Tools | XML builder with attribute prefixes/escaping; XML → JSON with `@attr`, `#text`, array rules; invalid XML error line. — **shipped in v2.3.0** in **JSON, YAML, XML & CSV converter** |
| A22 | **CSV ↔ JSON / XML / SQL** | TinyWow, 11zon | CSV → JSON (header-derived objects, pretty/minified), CSV → XML, CSV → SQL INSERTs (table name, quote identifiers), JSON → CSV. — **shipped in v2.3.0** in **JSON, YAML, XML & CSV converter** |
| A23 | **Split CSV / Excel** | TinyWow | Split a CSV by row count or chosen key into multiple CSVs inside a ZIP. — **CSV split by row count shipped in v2.3.0** inside the data converter (header repeated per part, ZIP); key-based split and Excel splitting not built |
| A24 | **Subnet calculator** | IT-Tools, clean.tools | IPv4 CIDR: network/broadcast/first/last/host count, mask/wildcard, class, private; IPv4-in-CIDR membership check. — **shipped in v2.3.0** in **Subnet, chmod & HTTP status** |
| A25 | **Chmod calculator** | IT-Tools | rwx checkboxes for owner/group/other ↔ octal ↔ symbolic (`u=rwx,g=rx,o=x`); sticky/setuid/setgid display. — **shipped in v2.3.0** in **Subnet, chmod & HTTP status** |
| A26 | **HTTP status lookup** | clean.tools, IT-Tools | Searchable 1xx–5xx reference with names, meanings, common causes, RFC links (text only). — **shipped in v2.3.0** in **Subnet, chmod & HTTP status** |
| A27 | **HTML entity encoder** | clean.tools | Named + numeric entity encode/decode, only special characters or all non-ASCII, live table. — **shipped in v2.3.0** in Base64 & URL encoder (Entities / hex tab) |
| A28 | **Number formatter / hex–binary–text converter** | IT-Tools | Hex ↔ decimal ↔ binary ↔ text bytes, endianness toggle, UTF-8 inspector (codepoints, bytes, grapheme count). — **hex/binary/text shipped in v2.3.0** in Base64 & URL encoder; number formatter shipped as **Date, number & size formatters** |
| A29 | **Markdown editor & preview** | IT-Tools, clean.tools | Own GFM-subset renderer (headings, lists, tables, task lists, code fences, blockquotes, links with `rel`, raw HTML escaped), live preview, export `.md`/`.html`; no dependency. — **deferred out of v2.3.0** (post-launch backlog) |
| A30 | **Invoice generator** | clean.tools, TinyWow (templates) | Sender/client, line items, tax, discount, currency, notes → clean PDF via pdf-lib (lazy); print + PDF download. — **deferred out of v2.3.0** (post-launch backlog) |
| A31 | **Diff / compare text — word & character mode** | clean.tools | Extend Text diff with word- and character-level diff built on the existing `pdfCompare` word LCS. — **deferred out of v2.3.0** (line diff already ships in Text diff; word/char modes are post-launch backlog) |
| A32 | **Regex / date / number formatting helpers** | IT-Tools | Strftime-ish date formatter preview (token → sample), UUID/ULID already done. — **shipped in v2.3.0** as **Date, number & size formatters** |

**B — Deferred: needs WASM, network, server, or an AI model (recorded so the
sweep is complete):** OCR / OCR PDF / OCR language packs (Tesseract WASM);
HEIC → JPG (libheif WASM); background remover / blur face / remove object /
upscale AI (ONNX models); PDF translate / AI summarise / chat with PDF (model
or network); protect / unlock PDF with AES (qpdf WASM); repair PDF (best-effort
only; pdf-lib can load many damaged files — a small "re-save / recover"
variant can be attempted without WASM); scan to PDF / camera capture, screen
recorder, voice recorder, video trims/converters (WebCodecs/MediaRecorder —
media phase); Office/iWork/eBook formats needing heavy engines (Pages, RTF,
DOC binary, HWP, VSD, DWG); social video downloaders (network, out of scope);
AI writing tools (out of scope — no account, no network).

**C — Deliberately skipped:** file-format conversions that only a native
office suite handles faithfully (DOC binary, PSD → PDF/AI, VSD/VSDX, DWG,
MOBI/AZW3); YouTube/TikTok/Facebook/Instagram downloaders; AI text generation
(essay, paragraph, humaniser, grammar); 150+ long-tail format converters that
would bloat the registry without adding a distinct on-device job.
| [Squoosh](https://squoosh.app/) / [jSquash](https://github.com/jamsinclair/jSquash) | Browser image codec lab (MozJPEG, WebP, AVIF, OxiPNG WASM) | Future upgrade for image quality beyond canvas encoders. |
| [Photopea](https://www.photopea.com/) | Full browser image editor | Reference for "good enough" crop/adjust/annotate; we don't need layers/PSD. |
| [Mediabunny](https://mediabunny.dev/) | TypeScript container + WebCodecs media toolkit, MPL-2.0, ~143 KB gz conversion build | Default engine for video/audio trim/convert; ~10× faster and ~1/70 the size of ffmpeg.wasm. |
| [ffmpeg.wasm](https://ffmpeg.wasm.io/) | Full FFmpeg in WASM (32 MB core / ~10 MB gz, GPL core) | Only as lazy fallback; multithread needs COOP/COEP headers GitHub Pages can't set. |
| [Tesseract.js](https://github.com/naptha/tesseract.js) | OCR engine in WASM (~2.9 MB core + ~2 MB eng fast data) | Self-host worker/core/lang; cache in IndexedDB; printed text only. |
| [pdf-lib](https://pdf-lib.js.org/) + [pdf.js](https://mozilla.github.io/pdf.js/) | PDF writing vs PDF reading/rendering | The pair covers all structural PDF tools; pdf.js worker must be same-origin. |
| [SheetJS CE](https://docs.sheetjs.com/) | Spreadsheet read/write (XLSX/XLS/ODS/CSV/…), data-focused | Excel/CSV/JSON conversions; styles/charts are Pro-only — say so. |
| [heic-to](https://github.com/hoppergee/heic-to) / [libheif-js](https://github.com/catdad-experiments/libheif-js) | HEIC decode via libheif WASM (~0.5–0.7 MB gz) | Lazy-load only when a HEIC arrives; Safari tries native first. Check LGPL-3.0 terms. |
| [Transformers.js](https://huggingface.co/docs/transformers.js) + [onnxruntime-web](https://onnxruntime.ai/docs/tutorials/web/) | On-device models (MODNet portrait matting ~7–26 MB, ISNet int8 ~46 MB) | Opt-in model downloads only; WASM default (WebGPU unreliable for some models); explain first-run download. |

---

## Tool catalog

Effort: **S** ≤ 1 focused day · **M** 2–4 days · **L** 1–2 weeks / spike first.
Weight: **T** < 30 KB gz · **S** < 150 KB · **M** < 1 MB · **L** WASM 1–10 MB (lazy)
· **Model** 10–250 MB (opt-in).

### Phase 1 — Image studio (reuse `lib/engine.ts`, `compress.ts`, `fit.ts`)

- [x] **Crop & rotate** — freeform + preset ratios (1:1, 4:5, 16:9, 3:2, story,
      OG), straighten slider, flip H/V, rotate 90°; live pixel size. Canvas. S/T.
- [x] **Image editor** — brightness, contrast, saturation, exposure, temperature,
      sharpen/blur, grayscale/sepia/invert; draw text, arrows, boxes, freehand;
      pixelate/blur redaction brush; undo/redo; export as press. Canvas 2D
      (Fabric.js/Konva only if layers become necessary). M/S.
- [x] **Batch format converter** — JPG/PNG/WebP/BMP/GIF(first frame) →
      JPG/PNG/WebP (AVIF when the browser's canvas encoder supports it),
      transparency → matte picker; reuses the press queue. S/T.
- [x] **SVG → PNG** — rasterise at 1×–8×, transparent or solid background,
      multiple sizes in a ZIP. Canvas + Image. S/T.
- [x] **PNG/JPG → SVG (trace)** — shipped in v2.2.0 as **Image to SVG**: a
      self-contained tracer (`src/lib/trace.ts`, no dependency) quantises the
      image with median cut (2–24 colours) on a trace grid of up to 256 px,
      traces each colour's pixel boundaries into closed paths with an
      even-odd hole rule, and exports a crisp SVG. Labelled "a trace, not
      magic" — flat pixel shapes, not smooth curves or fonts. S/T.
- [x] **Favicon & app-icon generator** — 16/32/48/180/192/512 + maskable,
      `favicon.ico` (pack ICO in JS), manifest snippet, ZIP. S/T.
- [x] **Social & OG image maker** — shipped in v2.2.0 as **Social card maker**:
      six exact-size presets (OG/link preview 1200×630, Instagram post 1080×1080,
      story 1080×1920, X post 1600×900, YouTube thumbnail 1280×720, LinkedIn
      1200×627), focal-point cover crop or letterbox with a background colour,
      title + optional subtitle in locally bundled Bricolage Grotesque with
      position, size, colour and optional gradient scrim, PNG/JPEG/WebP export
      at exact pixels. S/T.
- [x] **Collage / combine images** — shipped in v2.1.1 as **Image collage**:
      up to 12 images, grid (1–6 columns)/row/column, gap, padding, background
      colour, cover/contain cell fit, 6000 px longest-side cap, PNG/JPEG/WebP
      export at exact planned dimensions. (Single output; no multi-collage ZIP.)
- [x] **Image watermark** — shipped in v2.1.1 as **Image watermark**: text
      stamp (240 chars) with position, opacity, size, colour, rotation or a
      tiled pattern; full-resolution PNG/JPEG/WebP export. (Text-only — no logo
      upload and no batch queue yet.)
- [x] **Meme maker** — shipped in v2.2.0 as **Meme maker**: six locally drawn
      gradient/pattern templates (no stock photos) or an uploaded photo, top
      and bottom impact text (uppercase toggle, size, outline thickness, fill
      and outline colours), drag either caption on the preview to reposition,
      PNG/JPEG/WebP export at the photo's own size capped at 4096 px (templates
      export 1080×1080). Uses system Impact where installed, bundled Bricolage
      Grotesque otherwise. S/T.
- [x] **EXIF viewer & metadata remover** — shipped in v2.2.0 as **EXIF &
      metadata**: a self-contained reader/writer (`src/lib/exifMeta.ts`, no
      dependency) parses JPEG EXIF/XMP/IPTC/APP12/COM, PNG tEXt/iTXt/zTXt/eXIf/
      tIME and WebP EXIF/XMP. Shows camera, lens, exposure, dates and GPS
      (with a coordinates warning). Stripping is lossless — metadata segments
      or chunks are removed from the bytes, image data is copied untouched and
      ICC profiles are kept; other formats fall back to re-encoding as PNG.
      Shows before/after size and entry counts. Sample photo carries a
      synthetic EXIF block (clearly fake values). S/T.
- [x] **Image colour tools** — completed in v2.2.0 inside the existing
      **Colour tools** page: HEX/RGB/HSL/OKLCH converter (CSS Color 4 OKLCH
      matrices), eyedropper over a dropped image (click/drag any pixel to set
      the current colour), six-colour dominant palette via median cut with
      pixel-share percentages (transparent pixels skipped), CSS gradient
      generator (linear angle or radial, optional 50% middle stop, live preview
      + copyable CSS), tints/shades and the WCAG contrast checker. S/T.
- [x] **Passport / ID photo sheet** — shipped in v2.2.0 as **Passport photo
      sheet**: four common presets (EU/UK/Schengen 35×45 mm, US/India 2×2 in,
      China visa 33×48 mm, Canada/Brazil 50×70 mm) plus a custom mm size; drag
      and zoom crop with a visual head/shoulder guide (no face detection); 300
      dpi 4×6 in and A4 print sheets with light-grey cut guides and corner
      ticks, or a single photo at exact 300 dpi pixels (PNG/JPEG). Shows the
      grid count before saving and warns to check authority rules and print at
      100%. Locally drawn sample portrait. M/T.
- [x] **GIF maker** — shipped in v2.2.0 as **GIF maker** with a self-contained
      GIF89a encoder + decoder (`src/lib/gif.ts`, no dependency, no WASM):
      add up to 24 PNG/JPEG/WebP frames (drag, reorder, remove, or a four-frame
      locally drawn sample), shared 256-colour weighted median-cut palette,
      LZW compression, frame delay 20 ms–2 s, loop-forever NETSCAPE2.0 block or
      play once, longest side 320/480/720 px, transparency flattened onto a
      chosen matte colour, honest notes about banding and cropping. M/T.
- [x] **GIF / WebP / APNG → frames** — shipped in v2.2.0 as **Extract animation
      frames**: `src/lib/frames.ts` (no dependency, no WASM) detects the
      container and decodes GIF via the local decoder, APNG by parsing PNG
      chunks (acTL/fcTL/fdAT, fflate `unzlibSync`, scanline unfiltering and
      dispose/blend compositing; 8-bit non-interlaced, put/over/background/
      previous supported), and animated WebP by parsing RIFF ANMF frames and
      repackaging each as a standalone WebP blob the browser decodes before
      canvas compositing. Pick all / every 2nd / 3rd / 4th frame (first 60
      frames, 40 MB, 16 MP canvas, 150 MP budget), preview thumbnails, and
      download a ZIP of full-canvas `frame-NNN.png` files plus `frames.json`
      (delays, loop count, source metadata). A locally drawn 4-frame GIF sample
      is included; `test/frames.test.ts` covers detection, APNG compositing
      and WebP repackaging. S/T.
- [x] **Image → Base64** and **Base64 → image** — completed in v2.2.0 inside
      **Base64 & URL encoder**: the File tab previews dropped images and encodes
      any file as Base64 or a Data URL; pasting Base64 or a Data URL of a PNG,
      JPEG, GIF, WebP, BMP, AVIF/HEIC or SVG in the Base64 decoder shows an image
      preview and a Save image button that restores the original bytes. Magic-byte
      sniffing lives in `src/lib/encoding.ts`. S/T.
- [ ] *(stretch)* **Image upscaler** — bicubic/Lanczos sharpen in canvas first;
      AI upscale only if a small model is viable. M.

### Phase 2 — PDF workshop (pdf-lib + pdfjs-dist; both lazy chunks)

Foundations: `pdfjs-dist` worker bundled same-origin; `PDFDocument` helpers in
`src/lib/pdf/`; join with existing `fflate` ZIP. Default cap 100 MB per PDF on
desktop, 50 MB on mobile (state it). Latin-only standard Helvetica or bundle a
font via fontkit for watermarks/numbers so non-Latin input works.

> **Shipped:** 8 tools (Merge, Split & extract, Organize, Images → PDF, PDF →
> images, PDF → text, Watermark, Page numbers) + PDF → Excel in Phase 3.
> Caps are 150 MB per PDF (120 MB for PDF → images and Organize; 80 pages for
> PDF → images, 100 for Organize). Watermark/page numbers use pdf-lib's
> standard WinAnsi fonts; characters outside that set are dropped with a
> warning. Compress PDF, Sign, Fill forms, Metadata, Extract images,
> Protect/unlock, Compare, Crop pages, PDF → Word and Word → PDF are deferred.

- [x] **Merge PDF** — multi-file drop, drag to reorder, optional bookmarks per
      file; lossless `copyPages`. Note: AcroForm fields are not carried across
      merged documents; links to removed pages are stripped. S/T.
- [x] **Split / extract / remove pages** — page-range parser (`1-3,5,8-`) with
      validation; split each range into its own PDF, ZIP output. S/T.
- [x] **Organize pages (PDF multi-tool)** — thumbnail grid via pdf.js, drag
      reorder, rotate, delete, duplicate, insert blank pages, then save once.
      Warn: deleted page objects may remain in unoptimised pdf-lib output — do
      not advertise as redaction. M/S.
- [x] **Rotate pages** — completed in v2.2.0 inside **Crop, rotate & resize PDF
      pages**: all or selected pages, 90° steps, lossless `/Rotate`, turn-left
      and turn-right buttons. S/T.
- [x] **Images → PDF** — JPEG/PNG/WebP, page size (A4/Letter/fit-to-image),
      margins, orientation, one image per page, reorder. Uses existing encoder
      and pdf-lib `embedJpg`. S/T.
- [x] **PDF → JPG/PNG** — page range, DPI presets (72/150/300), quality, single
      ZIP; free canvases per page, cap pages on mobile. S/S.
- [x] **PDF → text** — `getTextContent()` per page, copy/download `.txt`;
      note scanned PDFs need OCR. S/T.
- [x] **Compress PDF** — shipped in v2.2.0 as **Compress PDF** with two honest
      modes (`src/lib/pdfCompress.ts`, `src/tools/compress/CompressPdfTool.tsx`):
      (a) **Rasterise pages** renders each page with the local pdf.js worker at
      72/110/150/200 dpi, encodes JPEG at 30–95% quality and rebuilds the PDF
      with pdf-lib (clearly labelled that text becomes an image; best for
      scans); (b) **Re-encode images** walks each page's image XObjects
      (including Form XObjects), decodes 8-bit Flate/uncompressed gray, RGB and
      CMYK bitmaps, re-encodes them as JPEG via a browser canvas with the
      chosen quality, replaces the stream in place (re-attaching SMask) so text
      stays selectable, and reports per-image before/after sizes and reasons
      for images that were kept (already JPEG, too small, unsupported filter,
      wouldn't shrink). If the output isn't smaller than the input the tool
      says so, shows before/after sizes, offers **no download**, and never uses
      `useObjectStreams` as pretend compression. Includes a locally drawn
      2-page noisy "sample scan" PDF for trying it out. 8 unit tests cover
      raster PDF building, image replacement, SMask retention, kept-image
      reasons and the no-images case. M/T.
- [x] **Page numbers** — position, start number, format (`1`, `1/10`,
      `Page 1`), margin, font size. S/T.
- [x] **Watermark / stamp** — diagonal or corner text, opacity, colour, size,
      optional logo image, apply to range or all. S/T.
- [x] **Crop / resize pages** — shipped in v2.2.0 as **Crop, rotate & resize
      PDF pages** (`src/lib/pdfForm.ts`, `src/tools/pdf-pages/ResizePdfTool.tsx`):
      page-thumbnail previews via the local pdf.js worker, page range
      selection, rotate in 90° steps (lossless `/Rotate`, turn-left/right
      buttons), crop by percent edges with presets (trim 5%/10%, keep half) or
      custom edges, and resize to A4 / US Letter / Legal / A3 / A5 or keep the
      original size with auto/portrait/landscape orientation and fit (keep
      proportions, centred) or stretch scaling. Crops are baked into the page
      box and content is shifted so the result sticks; rotation-only leaves
      existing boxes alone. Honest notes that crop is not redaction and
      annotations/forms are not moved or scaled. M/T.
- [x] **Sign PDF** — shipped in v2.2.0 as **Sign PDF** (`src/lib/pdfSign.ts`,
      `src/tools/pdf-sign/SignPdfTool.tsx`): draw on a pointer pad (mouse,
      pen or touch; pointer capture, transparent padding auto-trimmed), type a
      name in four system script/serif/sans/marker styles rendered to a PNG,
      or upload a PNG/JPEG signature (up to 10 MB / 1600 px). Live page-1
      preview via the pdf.js worker with a draggable dashed signature overlay,
      sliders for horizontal/vertical position, width (% of page width, aspect
      ratio kept, clamped inside the page) and opacity, page range selection,
      and flattening the signature into page content with correct handling of
      existing 90/180/270° page rotation. Explicit notes that this is a visual
      signature, not a certificate-based digital signature, that existing
      digital signatures become invalid, and that form fields are untouched.
      Caps: 150 MB, 100 pages. 8 unit tests cover box maths, aspect/clamping,
      selected pages, rotation, opacity and error cases. M/T.
- [x] **Fill PDF forms** — shipped in v2.2.0 as **Fill PDF forms**
      (`src/lib/pdfForms.ts`, `src/tools/pdf-forms/FillPdfFormTool.tsx`):
      detects AcroForm fields with pdf-lib and renders the right control for
      text (single/multi-line, max length counter), checkboxes, dropdowns
      (blank/options), radio groups (clearable) and option lists (multi-select
      with a note when single-select), plus an honest "not editable here"
      list for signature/button fields and an XFA warning. Saves a filled copy
      with only changed fields rewritten, validates dropdown/radio/list values
      against the form's own options and warns instead of writing unknown
      values, reports read-only fields, and offers an optional **Flatten form
      fields** mode that draws values into the page and removes interactivity.
      Includes a locally generated sample form PDF (text, dropdown, checkbox).
      10 unit tests cover field reading, filled values, read-only warnings,
      unknown options, line breaks, max length, single-select lists, flatten
      and the no-fields error. M/T.
- [x] **PDF metadata editor** — shipped in v2.2.0 as **PDF metadata editor**
      (`src/lib/pdfForm.ts`): shows the existing title, author, subject,
      keywords, creator, producer, language (`/Lang`), creation/modification
      dates, page count and any non-standard Info entries; edits the standard
      Info fields with unicode-safe pdf-lib writers, dedupes keyword lists, can
      clear fields, preserves unknown Info entries and writes a copy with page
      content untouched. Warns that XMP streams and digital signatures are not
      rewritten. M/T.
- [x] **Extract images from PDF** — shipped in v2.2.0 as **Extract images from
      PDF** (`src/lib/pdfImages.ts`, `src/tools/pdf-images/ExtractPdfImagesTool.tsx`):
      scans each selected page's XObject resources (and nested Form XObjects),
      de-duplicates shared images by indirect reference, copies plain
      DCTDecode JPEGs byte-for-byte, inflates 8-bit Flate/unfiltered gray and
      RGB bitmaps (via fflate + pdf-lib's decoder) and saves them as PNGs at
      native pixel size, shows per-image previews and notes, and downloads a
      ZIP of images plus `images.json`. Unsupported filters (JPX/CCITT),
      CMYK, 16-bit and indexed images are listed as skipped; masks are noted
      but not applied. Caps: 200 images, 150 MB per PDF. 9 unit tests cover
      BMP output, dedupe, Form XObjects, unsupported cases and masks. M/T.
- [ ] **Protect / unlock PDF** — `qpdf-wasm` (lazy WASM) for open-password
      encrypt (AES-256) and decrypt when the password is known; state that
      permissions are advisory. M/L.
- [x] **Compare two PDFs** — shipped in v2.2.0 as **Compare two PDFs**
      (`src/lib/pdfCompare.ts`, `src/tools/pdf-compare/ComparePdfTool.tsx`):
      extract per-page text from both PDFs with the local pdf.js worker, a
      self-contained word-level LCS diff (no jsdiff dependency; line wraps and
      spacing ignored), changed-word runs shown in flame strikethrough and
      mint, page-by-page cards with side-by-side thumbnails of the changed
      pages (up to 12), a changed-pages-only toggle, an unchanged-words
      toggle for full context, summary counts, copyable/downloadable `.txt`
      report, a sample pair (the sample report plus a revised copy), caps of
      80 pages / 12,000 words per page / 150 MB each, and honest notes that
      scanned or curve-text PDFs compare as blank. 15 unit tests. M/T.
- [ ] **OCR PDF → searchable PDF** — render pages with pdf.js, OCR with
      Tesseract, embed invisible text layer with pdf-lib; page cap + "printed
      text only". Lives in Phase 4 once OCR is in. L/L.
- [x] **PDF → Word (.docx)**, **PDF → Markdown**, **PDF → HTML**, **PDF → CSV**,
      **PDF → PowerPoint** and **Text / Markdown / HTML / CSV → PDF** — shipped
      in v2.3.0 as **PDF ↔ Word, Markdown, HTML, CSV & PowerPoint**
      (`src/lib/pdfConvert.ts`, `src/lib/pdfPagesToOffice.ts`,
      `src/tools/pdf-convert/PdfConvertTool.tsx`): PDF → DOCX (beta: headings
      from glyph size, merged wrapped paragraphs, bullet/numbered lists,
      minimal OOXML with styles.xml via fflate), PDF → Markdown (heading
      levels, lists, markdown tables from `itemsToTable`, page breaks,
      optional `---`), PDF → standalone escaped HTML, PDF → CSV table rows
      (drop single-cell prose rows; clear message when no table), PDF →
      PPTX (rendered full-slide JPEGs, 72/110/150 dpi, 60-slide cap); text /
      Markdown / HTML / CSV → PDF via pdf-lib standard fonts with Markdown
      headings, bold, lists, code blocks and rules, HTML tag stripping, CSV
      as Courier columns, A4/Letter, font size, dropped-character warning.
      Honest notes that scanned PDFs yield blank text outputs, PDF→Word/
      Markdown are beta reconstructions and PPTX slides are pictures. Word
      (.docx) → PDF via mammoth is still deferred. 47 new unit tests across
      `test/pdfText.test.ts`-style `test/pdfConvert.test.ts` (21),
      `test/pdfPagesToOffice.test.ts` (8) and the existing suites. M/T.
- [x] **Excel → PDF** and **PDF → Excel** — see Phase 3 (document conversions).
- [ ] *(stretch)* Poster/tile print, N-up, booklet imposition, flatten
      annotations, repair/linearise.

### Phase 3 — Documents & spreadsheets (Office ↔ PDF, data)

- [x] **Excel / ODS → PDF** — SheetJS reads xlsx/xls/ods/csv; render each sheet
      as a styled landscape HTML table (`sheet_to_html` returns a full document
      — extract the `<table>`), then either one-click PDF via jsPDF +
      `jspdf-autotable` or the browser print dialog. Values and table structure
      carry over; charts, conditional formatting and cell colours do not (CE
      limit). M/S.

> **Shipped as `.xlsx` / `.csv` only** (plus TSV input in the spreadsheet
> converter): SheetJS was evaluated and rejected (stale npm release, remote
> code loading), so All For One uses `read-excel-file` + `write-excel-file` and is
> honest about not reading `.xls`/`.ods`. Excel/CSV → PDF renders a print-only
> sheet and uses the browser print dialog (Save as PDF) rather than jsPDF.
- [x] **PDF → Excel (beta)** — pdf.js `getTextContent()` fragments with
      `transform` coordinates → group into rows (y) and columns (x) → heuristic
      table reconstruction → SheetJS `.xlsx`. Text-based PDFs only; scanned
      PDFs route through OCR first. State "reconstructed table, verify output".
      L/S.
- [~] **Excel ↔ CSV / TSV / JSON / HTML / ODS** — SheetJS read/write; pick
      sheet, delimiter, encoding (UTF-8 BOM toggle for Excel), header row. S/S.
- [x] **CSV viewer & cleaner** — shipped in v2.2.0 as **CSV viewer & cleaner**
      (`src/lib/csvTools.ts`, `src/tools/csv/CsvTool.tsx`): parses CSV/TSV text
      with quoted-field handling (UTF-8, UTF-16 LE, Windows-1252; auto or
      explicit delimiter; header or generated column names; ragged-row note),
      pages through the table 50 rows per page with a sticky header and sort
      arrows, and applies ordered cleaning steps: trim cells (optionally
      collapse inner spaces), drop blank rows, remove duplicate rows, drop
      columns, sort a column asc/desc (numbers numerically, blanks last),
      find & replace (case/whole-cell options), and filter rows by any column
      or a chosen one. Exports the cleaned table as CSV or TSV with chosen
      delimiter, LF/CRLF line endings and optional header, or as XLSX via the
      lazy `write-excel-file` import with optional number/boolean coercion.
      Includes a messy sample CSV. Caps: 30 MB, 100,000 processed rows. 13 unit
      tests cover parsing, delimiter detection, quoting, transforms, sorting,
      filtering, replacement, CSV/TSV output and typed XLSX rows. M/T.
- [~] **JSON tools** — format/validate/minify (existing **JSON formatter**),
      plus in v2.3.0 **JSON, YAML, XML & CSV converter**: own zero-dependency
      YAML emitter + practical-subset parser (block/flow collections, quoted
      and plain scalars, comments, literal/folded block scalars, round-trip
      tests), JSON ↔ XML (XML declaration, `@attribute` keys, `#text`, arrays
      as repeated `<item>`, key sanitising, entity/CDATA/comment handling and
      line-numbered errors), CSV ↔ JSON / XML / SQL INSERTs with type
      coercion, quoting and an optional `items` array unwrap; CSV split by row
      count into a ZIP with the header repeated. Still deferred: JSON tree view
      and JSONPath-ish query. S/S.
- [ ] **Markdown editor & preview** — `marked` + DOMPurify, GFM tables/task
      lists, live preview, export `.md`/`.html`/PDF (print). M/S.
- [ ] **Text / HTML / Markdown / DOCX → PDF** — one converter page: detect type,
      sanitise HTML, print stylesheet, page size/margins; DOCX via mammoth.
      M/T.
- [ ] **DOCX → text / HTML / Markdown** — mammoth clean HTML → text or
      turndown-style Markdown. S/S.
- [x] **Text diff / merge** — shipped in v2.1.1 as **Text diff**: line-by-line
      side-by-side and unified views, added/removed/unchanged stats, swap
      sides, unified `.patch` download, 2,000-line cap. (Custom LCS diff, no
      dependency; line-level only — no word/char diff or merge yet.)
- [x] **Word & character counter / case converter / slug / lorem ipsum /
      sort & dedupe lines / remove line breaks** — batch of tiny text tools on
      one "Text utilities" page. S/T.
- [ ] **Invoice generator** — line items, tax, discount, currency, logo, totals
      → clean PDF via pdf-lib; saved drafts in `localStorage`. M/S.

### Phase 4 — OCR, HEIC & scanning (WASM, lazy, cached)

> **Deferred from v2.0.0:** no WASM or model downloads in this release. These
> stay researched below for a later pass.

- [ ] **Image → text (OCR)** — Tesseract.js self-hosted
      (`worker.min.js`, `tesseract-core*-lstm.wasm`, `tessdata_fast` eng +
      extra languages on demand); language picker, layout mode (auto/single
      block/line/sparse), progress, copy/download TXT; paste/drop images;
      IndexedDB cache so second run is instant and offline. Printed text only.
      M/L + 2–5 MB first use.
- [ ] **OCR with language packs** — let users pick languages (downloaded on
      demand from same origin, each ~0.6–2 MB; document it in PRIVACY.md).
- [ ] **HEIC / HEIF → JPG or PNG** — sniff `ftyp` brands (not extension), try
      native `createImageBitmap` first (Safari), else lazy-import `heic-to` or
      `libheif-js` in a worker; batch sequential; cap ~64 MP before decode;
      show "loading decoder once" state. S/M.
- [ ] **Scan / camera document capture** — `getUserMedia` → edge-ish crop
      (manual corners + perspective) → enhance/grayscale → straighten → export
      PDF or image. M/S.
- [ ] **OCR PDF → searchable PDF** — see Phase 2 (depends on this phase's OCR).

### Phase 5 — Media (audio, video, camera)

> **Deferred from v2.0.0:** audio/video/camera tools need a separate WebCodecs
> spike and are not in this release.

Default engine: **Mediabunny + WebCodecs** (small, hardware-accelerated). Skip
ffmpeg.wasm for v1; if exotic codecs (AVI/ProRes/AC-3) become a real request,
add it as a separate lazily fetched fallback with a clear one-time-download
warning, respecting the GPL core licence and GitHub Pages' lack of COOP/COEP
(single-thread only).

- [ ] **Audio trim & edit** — waveform (canvas or wavesurfer.js), select range,
      fade in/out, volume, speed; export WAV (Web Audio) or original format via
      Mediabunny. M/T.
- [ ] **Audio converter** — MP3/M4A/OGG/FLAC/MP4 → WAV/MP3/Opus/FLAC where
      browser codecs allow; fallback note when a target encoder isn't available.
      M/S.
- [ ] **Video trim** — fast stream-copy (keyframe) and precise re-encode
      modes, no upload; accept large files by streaming reads (`BlobSource`).
      M/S.
- [ ] **Video compress / resize** — target resolution or bitrate/size with
      WebCodecs; even dimensions; progress + cancel. M/S.
- [ ] **Video → MP4 / WebM / GIF** — container conversion and short GIF export
      (canvas frames + gifenc); flag codec support per browser before starting.
      M/S.
- [ ] **Video → audio** — extract MP3/Opus/WAV. S/T.
- [ ] **Screen recorder** — `getDisplayMedia` + `MediaRecorder` (webm) with
      mic/system-audio toggles, countdown, download. S/T.
- [ ] **Camera photo booth** — `getUserMedia` snapshot, mirror, countdown,
      simple filters, download. S/T.
- [ ] **Voice recorder & trim** — MediaRecorder + playback, quick trim. S/T.
- [ ] **Tone generator & metronome** — Web Audio, sample-accurate. S/T.

### Phase 6 — QR, barcodes & codes

- [x] **QR code generator** — text/URL/Wi-Fi/vCard/email/SMS, colours, margin,
      error correction, PNG (sizes) + SVG; runs locally so Wi-Fi passwords never
      leave the device. S/T.
- [ ] **QR & barcode scanner** — from image, clipboard or camera; prefer native
      `BarcodeDetector`, fall back to `zxing-wasm`/`jsQR` lazy; parse Wi-Fi/vCard
      payloads; copy result. S/S.
- [x] **Barcode generator** — shipped in v2.3.0 as **Barcode generator**
      (`src/lib/barcode.ts`, `src/tools/barcode/BarcodeTool.tsx`): a
      self-contained 1D encoder with no dependency — Code 128 (auto mode B/C
      switching, modulo-103 checksum, ASCII only), EAN-13, UPC-A, EAN-8,
      ITF-14 (payload without the check digit gets it computed; a supplied
      check digit is verified) and Code 39 (A–Z, 0–9, - . $ / + %, optional
      mod-43 check digit). Live canvas preview, appearance controls (module
      width 1–8 px, bar height 30–240 px, quiet zone 2–24 modules, bar/background
      colours, transparent background, label size, show/hide label), SVG
      download/copy, PNG download at 1× and 3× for print, and bulk mode: one
      code per line (optional `label, code`) → ZIP of 2× PNGs plus
      `barcodes.json` (cap 200 lines). 18 unit tests cover every format's
      structure/check digit, SVG/PNG layout helpers, clamping, bulk parsing and
      file names. S/T.

### Phase 7 — Text, developer & everyday utilities (tiny, one launcher page)

Fast wins — pure JS, no files, all run instantly and offline in the shell.

- [x] **Password & passphrase generator** — Web Crypto, length/charset,
      passphrase word list, entropy meter, HIBP-style checks are impossible
      offline so just show entropy; copy. S/T.
- [x] **UUID v4 / v7 & ULID generator** — shipped in v2.1.1 as **UUID & ULID
      generator**: batches of 1–100, copy, `.txt` download, Web Crypto random
      source. S/T.
- [x] **Hash & checksum** — text or dragged file → MD5 (`spark-md5`), SHA-1/256/
      384/512 (SubtleCrypto), streaming for big files. S/T.
- [x] **HMAC & JWT decoder** — shipped in v2.1.1 as **JWT decoder**: decodes
      header/payload/expiry, verifies HS256/HS384/HS512 with a shared secret
      held only in tab memory, warns on unsupported algorithms, saves payload
      JSON. (Non-HMAC tokens decode but are not verified; no standalone
      generic HMAC tool.) S/T.
- [x] **Base64 / URL / HTML-entity / hex / binary encoders** — completed in
      v2.3.0 inside **Base64 & URL encoder** (new **Entities / hex** tab):
      HTML entity encode (special-only / special + non-ASCII with named or
      numeric references / every character as numeric references) and decode
      (named, decimal, hex; unknown references stay untouched); hex, binary and
      decimal byte encoders for UTF-8 text with separator, uppercase and
      0x/0b prefix options, and decoders that accept spaced groups or one
      continuous string (fixed 2-digit hex / 8-digit binary groups) with clear
      errors for malformed bytes. Base64/URL/file tabs unchanged. 9 new unit
      tests in `test/encoding.test.ts` (23 total) + 11 browser checks. S/T.
- [x] **Regex tester** — shipped in v2.2.0 as **Regex tester**
      (`src/lib/regex.ts`, `src/tools/regex/RegexTool.tsx`): live JavaScript
      regex testing with flags g/i/m/s/u toggles, pattern and test-text
      inputs, highlighted matches, a matches table with zero-based indices,
      matched text and numbered capture groups (including named and optional
      groups), a replace preview with `$1`/`$&`/`$$` token expansion and
      replacement count, copyable matches JSON and replaced text, seven
      one-click presets (email, URL, ISO date, IPv4, hex colour, repeated
      word, UK phone), a quick-reference cheat sheet, friendly compile errors,
      and a backtracking heuristic that warns on nested quantifiers/repeated
      alternations while documenting that it cannot interrupt JS's engine.
      Caps: 500 matches, first 100,000 characters scanned. 20 unit tests cover
      flags, compilation, matches, groups, zero-length matches, caps, highlight
      segments, replacement token expansion, lookarounds, hints and presets.
      S/T.
- [x] **Timestamp & timezone tools** — Unix ↔ ISO ↔ local, timezone converter
      via `Intl`, date difference, duration math. S/T.
- [x] **Unit & base converters** — completed in v2.2.0. Length/mass/temperature/
      area/speed/data live in **Unit converter** (existing); the new
      **Number bases, Roman numerals & aspect ratio** tool
      (`src/lib/bases.ts`, `src/tools/bases/BasesTool.tsx`) adds three tabs:
      (1) **Number bases** — exact BigInt conversion between binary, octal,
      decimal, hexadecimal, base 32 and base 36 with signs, underscores/spaces
      grouping, 0b/0o/0x prefixes, uppercase and grouping toggles, a sample
      value per base, per-row copy, and honest errors for invalid digits,
      fractional input and bases outside 2–36; (2) **Roman numerals** —
      numbers 1–3,999,999 both ways with uppercase/case-insensitive input,
      canonical-form validation (rejects IIII/VV with the correct spelling),
      overlines for values ≥ 4,000, sample chips and a quick chart; (3)
      **Aspect ratio** — simplifies any width × height (decimals supported) to
      the reduced ratio, decimal value and common label (16:9, 4:3, 21:9, A4,
      …), preset chips and a scale-to-width calculator flagging non-integer
      heights. 14 unit tests cover base parsing/formatting, huge integers,
      Roman round-trips 1–3,999, canonical rejection, simplification, labels
      and scaling. S/T.
- [x] **Calculators** — shipped in v2.2.0 as **Calculators**
      (`src/lib/calculators.ts`, `src/tools/calculators/CalculatorsTool.tsx`):
      seven live calculators behind one tab strip — Percentage (X% of Y, X is
      what % of Y, percentage increase/decrease with absolute change and
      multiplier), VAT / sales tax (add to net or remove from gross, rate
      chips, net/VAT/gross breakdown), Discount (one or two stacked
      discounts applied multiplicatively with effective % and amount saved),
      Loan / EMI (amortised monthly payment, total paid, total interest,
      term in years plus extra months), Compound interest (starting lump sum
      compounded yearly/quarterly/monthly/daily plus monthly contributions,
      total contributions and interest earned), Salary (hourly → yearly,
      monthly, weekly, daily with paid weeks and tax set-aside) and Tip split
      (tip, total, per-person and tip-per-person with optional round-up).
      Friendly inline errors per field, currency symbol selector (display
      only), copyable plain-text answer summary, per-tab assumptions notes.
      26 unit tests cover parsing, money formatting, every formula, edge cases
      and validation. S/T.
- [x] **Cron expression explainer** — shipped in v2.2.0 as **Cron expression
      explainer** (`src/lib/cron.ts`, `src/tools/cron/CronTool.tsx`): parses
      5-field cron and 6-field cron with leading seconds into field sets, one
      plain-English sentence and a per-field breakdown (wildcards, ranges,
      lists, steps, month names JAN–DEC, weekday names SUN–SAT, 0/7 Sunday),
      plus @hourly/@daily/@weekly/@monthly/@yearly aliases; computes the next
      8 fire times in local time (day-by-day search up to 8 years ahead,
      Vixie OR semantics when both day-of-month and day-of-week are set, DST
      spring-forward values skipped, impossible dates reported honestly),
      relative durations, eight presets, copyable sentence/JSON and clear
      errors for bad field counts, out-of-range values, backwards ranges, zero
      steps and unknown names. 17 unit tests cover parsing, errors, natural
      language, presets, next-run maths (weekends, leap days, quarters,
      seconds, 31 February) and duration formatting. S/T.
- [x] **Subnet & chmod calculators**, **HTTP status lookup** — shipped in
      v2.3.0 as **Subnet, chmod & HTTP status** (`src/lib/networkTools.ts`,
      `src/tools/network/NetworkTool.tsx`): (1) IPv4 subnet calculator with
      IP/CIDR input (prefix 0–32 or a dotted netmask), network, broadcast,
      netmask, wildcard, first/last host, total addresses and usable hosts,
      class A–E, scope (private/loopback/link-local/multicast/reserved/public),
      binary views, copyable summary, /31 and /32 handling, a common-prefix
      table and an "is this IP inside the block?" checker; (2) Unix chmod
      calculator with owner/group/others r/w/x checkboxes, setuid/setgid/sticky
      bits, octal ↔ symbolic ↔ `chmod` command sync, plain-English
      explanations and 9 presets; (3) searchable HTTP status reference (53
      codes 1xx–5xx with name, summary and common causes, class filter chips).
      14 unit tests cover IPv4 parsing, subnet maths/errors/membership, chmod
      round-trips incl. special bits, and status search/filtering. S/T.
- [x] **ZIP tools** — shipped in v2.1.1 as **ZIP toolkit**: create a ZIP from
      chosen files (stored/deflate), list an existing ZIP, extract selected
      entries as one ZIP or save each separately. Powered by bundled `fflate`;
      no upload. (No encrypted ZIPs, ZIP64, RAR or 7z.) S/T.
- [~] **CSV ↔ table quick view** and **JSON viewer** shared with Phase 3.
- [ ] **Colour & design tools** — already in Phase 1.

### Phase 8 — On-device AI (opt-in model downloads)

> **Deferred from v2.0.0:** no model downloads in this release.

Rules: model files self-hosted, downloaded only when the user clicks "Enable",
stored in Cache Storage/IndexedDB, size shown up front ("one-time download,
then offline"), processing in a Web Worker, WASM default, WebGPU only when
tested. No LLM chat/translation that would require calling a server.

- [ ] **Background remover (portraits)** — MODNet via Transformers.js + ONNX
      Runtime Web (~7–26 MB depending on dtype); transparent PNG, swap
      background colour, before/after slider (reuse compare dialog). L/Model.
- [ ] **Background remover (general objects)** — ISNet int8 (~46 MB) or ormbg;
      let the user choose model with size/quality trade-off. L/Model.
- [ ] **Background blur / replace** — reuses the mask to blur or fill behind
      the subject. S once model exists.
- [ ] **Speech to text (stretch)** — Whisper base/tiny via Transformers.js
      (heavy, optional); audio stays local. L/Model.

### Phase 9 — Polish & distribution

- [~] **Tool search & command palette** (`/`, recently used, categories,
      keyboard nav).
- [~] **Shareable tool URLs + presets in query string** (e.g. crop ratio,
      PDF page range) — all client-side.
- [ ] **Per-tool offline indicator** — "ready offline" once its chunk/engine
      is cached; pre-download button on the tool page.
- [x] **Update README/PRIVACY/AGENTS** and add screenshots of the launcher and
      3–4 flagship tools; release `v2.0.0`.
- [x] **Performance budget check in CI** — initial JS/CSS gz size, precache
      file count, largest lazy chunk.
- [x] **Production website + rebrand (v2.1.0)** — rename to All For One;
      About / Contact & support / Privacy / Terms of use / Accessibility pages
      with footer links and last-updated dates; static route HTML for every
      tool/info page; sitemap.xml (32 URLs) + robots.txt; static WebApplication
      JSON-LD allowed by a build-time CSP SHA-256 hash; storage keys renamed
      with one-time migration from `pulp.*`; caches renamed to `allforone-*`
      with legacy `pulp-*` cleanup; refreshed screenshots.
- [x] **Social sharing cards (v2.1.1)** — Open Graph / Twitter meta tags in
      `index.html` plus a generated 1200×630 preview image
      (`public/og-image.png`, `npm run og`) referenced by `og:image` /
      `twitter:image`; verified in the build.
- [~] **Accessibility pass** — focus order, labels, reduced motion, contrast of
      paper cards, 320/390 px layout for every tool and info page (info pages
      checked; a formal full audit is still deferred).

---

## v2.0.0 scope — what shipped (26 tools)

| Shelf | Tools shipped |
| --- | --- |
| Image studio (6) | Image press, Crop & rotate, Photo editor (brightness/contrast/saturation/warmth + grayscale/sepia/invert), Image converter, SVG to PNG, Favicon generator |
| PDF workshop (8) | Merge PDF, Split & extract PDF, Organize PDF pages, Images to PDF, PDF to images, PDF to text, Watermark PDF, PDF page numbers |
| Documents & sheets (3) | Excel & CSV to PDF, PDF to Excel (beta), Spreadsheet converter (XLSX/CSV/TSV/JSON → CSV/TSV/JSON/XLSX) |
| Text & code (4) | Text toolkit, JSON formatter, Base64 & URL encoder, Hash & checksum (MD5/SHA-1/SHA-256/384/512/CRC32) |
| Everyday (5) | QR code generator (text/link/Wi-Fi), Password generator, Unit converter, Timestamp converter, Colour converter + WCAG contrast |

Platform shipped with it: React Router routes `/tools/<slug>` with `React.lazy`,
registry-driven home search + category chips + recent tools (`allforone.recent.v1`, migrated from legacy `pulp.recent.v1`),
shared `ToolFrame`/`ToolDrop`/`Notice`, `toolRuntime` run registry with
cancellation + closure notice when returning home, split service-worker caches
(shell precache 22 files / ~582 KB under a 1.5 MB budget; runtime cache for lazy
chunks, engines and the pdf.js worker), build verifier additions (no external
URLs, no WASM, 26 registry tools each with a lazy chunk, largest lazy asset
budget), 32 Vitest files / 331 tests, README/PRIVACY/screenshots, v2.0.0 release.

## Shipped in v2.2.0 (51 tools)

| Shelf | New or extended in v2.2.0 | Total on shelf |
| --- | --- | --- |
| Image studio | Image to SVG, Social card maker, Meme maker, EXIF & metadata, Passport photo sheet, GIF maker, Extract animation frames; Colour converter extended (OKLCH, eyedropper/palette, gradient); Base64 & URL encoder extended (image previews, Base64 → image) | 15 |
| PDF workshop | PDF metadata editor, Crop/rotate/resize pages (with rotate as a mode), Extract images from PDF, Compare two PDFs, Compress PDF, Sign PDF, Fill PDF forms | 15 |
| Documents & sheets | CSV viewer & cleaner | 5 |
| Text & code | Regex tester | 8 |
| Everyday | Number bases/Roman numerals/aspect ratio, Calculators, Cron expression explainer | 8 |

Platform and polish shipped with v2.2.0: drop-anywhere file router
(`src/lib/fileRouter.ts`, `src/components/FileRouter.tsx`, `src/lib/fileHandoff.ts`)
with in-memory tool handoff; 60 Vitest files / 651 tests; static SEO for 51 tool
pages (sitemap 57 URLs); shell precache 23 files / ~739 KB; 16 refreshed or new
screenshots in `docs/screenshots/`; refreshed README, PRIVACY, AGENTS and
screenshots. Still no WASM and no remote assets.

## Shipped in v2.1.1 (32 tools)

| Shelf | Tools added in v2.1.1 | Total on shelf |
| --- | --- | --- |
| Image studio | Image collage, Image watermark | 8 |
| Documents & sheets | ZIP toolkit | 4 |
| Text & code | UUID & ULID generator, JWT decoder, Text diff | 7 |

Platform and polish shipped with v2.1.1: new brand mark and regenerated icon set
(`npm run icons`: PNG 192/512, maskable 512, apple-touch 180, `favicon.svg`,
16/32/48 `favicon.ico`), social sharing cards (`public/og-image.png` 1200×630
via `npm run og` + Open Graph/Twitter meta), 40 Vitest files / 405 tests, E2E
harness 200 checks across all 32 tools + lifecycle, static SEO for 32 tool pages
(sitemap 38 URLs), shell precache 23 files / ~708 KB, refreshed screenshots and
docs. Still no WASM and no remote assets.

## Deferred beyond v2.0.0

Listed here so the research is not lost. Nothing below is broken or half-shipped
— it simply was not built in this pass. (Items shipped in v2.1.1 and v2.2.0 are
noted in [Shipped in v2.1.1](#shipped-in-v211-32-tools) and
[Shipped in v2.2.0](#shipped-in-v220-51-tools).)

- **WASM / models:** OCR (image → text, OCR PDF, language packs), HEIC → JPG,
  scan/camera capture, on-device AI (background removal, speech).
- **Media:** audio trim/converter, video trim/compress/convert/audio, screen
  recorder, camera booth, voice recorder, tone generator.
- **PDF:** Protect/unlock (`qpdf-wasm`), PDF → Word, Word → PDF, poster/N-up/
  booklet imposition, flatten annotations, repair/linearise, standalone rotate
  (rotate is a mode inside Crop, rotate & resize pages).
- **Images:** image upscaler, image-watermark logos and batch processing.
- **Documents & data:** JSON tree view and YAML/XML conversions, Markdown
  editor & preview, Text/HTML/Markdown/DOCX → PDF, DOCX → text/HTML/Markdown,
  invoice generator, HTML/ODS spreadsheet targets and UTF-8 BOM toggle,
  word/char diff and merge, CSV ↔ XLSX extras beyond the spreadsheet converter.
- **Codes & utilities:** QR/barcode scanner, barcode generator, subnet/chmod/
  HTTP status lookup, HTML-entity/hex/binary encoders, encrypted/ZIP64 archives.
- **Polish:** per-tool “ready offline” indicator and pre-download button, full
  command-palette keyboard navigation, general query-string presets, formal
  accessibility audit.
- **Distribution / web presence:** custom domain, and a public social preview
  upload (owner UI action).

## First 10 to ship (recommended order, original research)

1. Tool shell: router, registry, launcher home, lazy loading, SW precache split.
2. Image **crop & rotate** + **editor** (reuses press engine, biggest visual win).
3. **Format converter** + **SVG → PNG** + **favicon generator** (same decode/encode path).
4. **Merge PDF**, **split/extract**, **images → PDF**, **PDF → JPG** (pdf-lib + pdf.js foundation).
5. **Compress PDF** (honest two-mode implementation).
6. **Excel/CSV → PDF** and **Excel ↔ CSV/JSON** (SheetJS).
7. **Image → text OCR** (Tesseract.js lazy) and **HEIC → JPG** (lazy decoder).
8. **Text/dev batch**: password, QR, UUID, hash, base64, unit converter, timestamp.
9. **Audio trim** + **video trim** (Mediabunny + WebCodecs spike).
10. **PDF → Excel (beta)** and **sign PDF** to round out the "iLovePDF replacement" story.

---

## Not worth doing (or needs a server)

- **Pixel-perfect Word/Excel ↔ PDF**: browser engines drop charts, styles,
  columns, headers/footers; label ours as clean reconstructions, not Office.
- **True PDF text editing**: pdf-lib cannot rewrite content streams safely;
  rasterise-and-rebuild or leave it out. **Redaction** must not rely on page
  deletion (pdf-lib keeps orphaned objects) — rasterise, or skip.
- **Certificate / qualified e-signatures**: visual signature placement only.
- **PDF → Excel for scanned/complex tables**: heuristic OCR + layout is
  best-effort; expect users to fix columns.
- **HEIC encoding** and **AVIF encoding** where the browser lacks an encoder.
- **Large video transcoding on phones / multi-GB files**: memory and CPU
  ceilings; cap and warn. Multithreaded ffmpeg.wasm needs COOP/COEP headers
  unavailable on GitHub Pages.
- **RAR/7z extraction, PSD editing, full office suites, real-time
  collaboration, cloud storage/sync**: out of scope; zero-upload promise wins.

---

## Tracking

| Phase | Scope | Status |
| --- | --- | --- |
| 0 | Router, registry, launcher, SW split, verify, docs | `[x]` shipped in v2.0.0; drop-anywhere file router shipped in v2.2.0 |
| 1 | Image studio | `[x]` 19 tools shipped (v2.2.0 batch + v2.3.0 grayscale, upscaler, splitter, circle crop); border/frame, pixelate, batch flip & rotate, signature resize deferred to post-launch backlog |
| 2 | PDF workshop | `[x]` 17 tools shipped (v2.2.0 batch + v2.3.0 PDF ↔ Word/Markdown/HTML/CSV/PowerPoint and Merge PDF and images); protect/unlock (`qpdf-wasm`), OCR, poster/N-up/booklet deferred |
| 3 | Documents & spreadsheets | `[x]` 6 tools shipped (v2.2.0 batch + v2.3.0 PPTX/ODP/EPUB to PDF and data converter); Markdown editor and invoice generator deferred to post-launch backlog |
| 4 | OCR, HEIC & scanning | `[ ]` deferred — no WASM |
| 5 | Media | `[ ]` deferred |
| 6 | QR & barcodes | `[~]` QR generator + v2.3.0 **Barcode generator** shipped; QR/barcode scanner deferred (no WASM) |
| 7 | Text/dev/everyday utilities | `[x]` 20 tools shipped (v2.2.0 batch + v2.3.0 data converter, subnet/chmod/HTTP status, formatters, HTML-entity/hex/binary/decimal encoders; barcode/formatters counted under their shelves); word/char diff deferred to post-launch backlog |
| 8 | On-device AI | `[ ]` deferred |
| 9 | Polish & v2.0.0 release | `[x]` docs, screenshots, budgets, cancellation lifecycle and v2.0.0 shipped; per-tool offline badges, tool search/command palette, shareable presets and a formal a11y audit deferred |
| 10 | Production website (v2.1.0) | `[x]` All For One rebrand, info pages, static SEO routes, sitemap/robots, hashed JSON-LD CSP, storage/cache migration, screenshots |
| 11 | Brand polish (v2.1.1) | `[x]` new mark + icons, social sharing cards (OG/Twitter + `og-image.png`), 6 new tools → 32, refreshed docs + screenshots |
| 12 | v2.2.0 tool batch | `[x]` 14 new + 2 extended tools → 51 across five shelves; drop-anywhere router; 60 Vitest files / 651 tests; static SEO 51 pages / sitemap 57 URLs; refreshed screenshots + docs; pushed, Pages deployed and `v2.2.0` released |
| 13 | v2.3.0 competitor sweep batch (scope closed on local `main`) | `[x]` 25 of 32 sweep gaps shipped (11 new tools + 2 extended): **Barcode generator**, **Date, number & size formatters**, HTML-entity/hex/binary/decimal encoders (inside Base64 & URL encoder), **Subnet, chmod & HTTP status**, **JSON, YAML, XML & CSV converter** (+ CSV split), **PDF ↔ Word, Markdown, HTML, CSV & PowerPoint**, **Merge PDF and images**, **PPTX, ODP & EPUB to PDF**, **Image to grayscale**, **Image upscaler**, **Image splitter**, **Circle crop & rounded images**; 62 tools, 73 Vitest files / 818 tests; static SEO 62 tool pages / sitemap 68 URLs / llms.txt 73 links; launch-readiness pass, README/AGENTS sync, 37 screenshots and 62-tool `og-image.png` refreshed. **Explicitly deferred to post-launch backlog:** A14 border/frame, A16 pixelate, A17 batch flip & rotate, A19 signature resize, A29 Markdown editor, A30 invoice generator, A31 word/char diff. Not pushed/tagged yet |
