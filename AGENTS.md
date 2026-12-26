# All For One — repo guide

**All For One** is a **client-only local toolbox PWA**: 62 tools for images,
PDFs, spreadsheets, documents, text and everyday utilities (Vite 8, React 19,
React Router, TypeScript strict, Tailwind v4, Vitest). Every tool runs on the
user's device: zero uploads, no backend, no account, no analytics of its own, no
remote assets; advertising staged for launch is disclosed in `PRIVACY.md`. Live at
<https://abdullah-shah-g.github.io/pulp/> (build base `/pulp/`). The folder, repo
and URL keep the historical `pulp` name; the product name everywhere users see
it is **All For One**.

Read `PRIVACY.md` before touching storage, networking, the service worker or the
CSP. Read `TOOLS-TODO.md` for the researched roadmap and what was deliberately
deferred, and `LAUNCH-TODO.md` for the launch-readiness checklist (privacy/ads
policy, security headers, SEO/GEO/AEO, owner-only steps and pending Copilot
tasks). `SECURITY.md` is the vulnerability-disclosure policy.

## TODO capture rule (always)

Record the actionable TODOs of every prompt, audit, review or result in the
right TODO file before the turn ends (and before context/limits run out) so
another model can execute them cold:

- `LAUNCH-TODO.md` — launch, privacy/ads/CMP, security, SEO/GEO/AEO, CI/deploy,
  owner-gated actions and engineering-audit follow-ups (self-contained: paths,
  constraints, acceptance checks, verification commands).
- `TOOLS-TODO.md` — tool features, roadmap items and deferred gaps.
- Also mirror a short pointer/checklist in workspace `../TODO.md` (root is not
  tracked by project git, but agents read it).
- Update checkboxes in place (`[ ]` → `[~]` → `[x]` only with verified
  evidence); never silently drop a TODO or put secrets/publisher IDs in them.
  For multi-step prompts/audits, save the full phased checklist and validation
  sequence, not just a title.

## Non-negotiables

- **On-device only.** No tool may send user data anywhere. Runtime app code makes
  no network requests; the only `fetch` handler is the service worker serving
  All For One's own same-origin files. No CDN, no remote fonts, no remote
  worker.
- **Lazy load on click.** The home page is a light shell (eager shell currently
  23 files / ~758 KB under the 1.5 MB budget in `scripts/verify-build.mjs`).
  Every tool is a separate `React.lazy` route chunk registered in
  `src/tools/registry.ts`, fetched only when the visitor opens it. Heavy engines
  (`pdfjs-dist` + its worker, `pdf-lib`, `qrcode`, `read-excel-file` /
  `write-excel-file`) must only be imported dynamically from tool code/chunks —
  never statically from the entry bundle or shell.
- **Offline after first use.** The service worker (`scripts/sw.template.js`,
  emitted by `scripts/build-sw.mjs`) precaches the eager shell under
  `allforone-<version>-<hash>` and runtime-caches lazy chunks, engines and the
  PDF worker under `allforone-runtime-<version>-<hash>`. On activate, stale
  `allforone-*` caches **and legacy `pulp-*` caches** are deleted. An unvisited
  tool opened offline shows the friendly "isn't on this device yet" panel from
  `ToolRoute`'s error boundary. Route HTML pages, `sitemap.xml`, `robots.txt`
  and `llms.txt` are intentionally not precached.
- **Returning home closes running tools.** Active tool work must be cancellable
  and must clean up when the visitor navigates back to the home page (or to
  another tool):
  - Register every async job with `startToolRun(toolSlug, label)` from
    `src/lib/toolRuntime.ts`: batch presses/queues, PDF document loads, page
    rasters, thumbnail renders, sample generators, exports.
  - Check `run.guard()` after awaits (throws `RunCancelledError` only if
    cancelled), and catch with
    `if (isRunCancelled(error) || run.cancelled) return;` so a cancelled job
    doesn't flash an error. Finish in `finally { run.finish(); ... }`.
  - Register cleanup with `run.onCancel(cleanup)` for anything that must be
    torn down (pdf.js `loadingTask.destroy()`, render task `cancel()`, timers,
    queues, object URLs). `ToolRoute` calls `cancelToolRuns(meta.slug)` on
    unmount; the home page picks up the closure summary and shows the
    dismissible `data-closure-notice` notice ("Stopped N running task(s) in …").
    Finished work must not trigger a notice; deliberate resets/self-supersede
    use `run.cancel()` (silent) rather than route cancellation.
  - Tools should also clean up on unmount; don't leave timers, workers,
    canvases or object URLs behind.
- **Strict CSP, no WASM.** `vite.config.ts` injects the CSP at build time:
  `default-src 'self'; script-src 'self' 'sha256-<JSON-LD hash>'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; worker-src 'self' blob:; connect-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`.
  The single hash is computed at build time from the static `WebApplication`
  JSON-LD `<script type="application/ld+json">` block in `index.html` — do not
  add any other inline script, and do not switch to `'unsafe-inline'`. If the
  JSON-LD changes, the hash is recomputed automatically and `verify-build.mjs`
  re-checks that the CSP hash matches the shipped block.
  Do not add `'wasm-unsafe-eval'` unless WASM actually ships (it doesn't yet).
  The pdf.js worker is bundled same-origin via `?url` and runs under
  `worker-src 'self' blob:` without loosening the CSP.
- **Honest results and limits.** State input caps/page caps before work starts;
  say when output is lossy, approximate or beta; label PDF → Excel as beta,
  spreadsheet support as `.xlsx`/`.csv`/`.tsv`/`.json` only (SheetJS was
  rejected), and warn when characters are dropped for standard PDF fonts.
- **Same design language.** Darkroom contact sheet: ink `#0c100f`, paper
  `#f4f1e6`, press orange `#ff5a36`, mint `#6ee7c8`, amber `#ffb454`; Bricolage
  Grotesque / Instrument Sans / DM Mono. Reuse `ToolFrame`, `ToolDrop`,
  `Notice`, `CopyButton`, the press result cards and compare dialog rather than
  inventing new chrome. Sentence-case UI copy.

## Branding, metadata and the production website

- **Brand name:** display name, wordmark and tab title use **All For One**
  (title `All For One — local toolbox`, descriptor "local toolbox"). Repo
  folder, GitHub repo, live URL and Vite base remain `pulp` / `/pulp/` — never
  rename those to the product name.
- **Versioned names:** ZIP/file prefixes are `allforone-…`; press output suffix
  is `-allforone`; npm package name is `all-for-one-tool`.
- **Storage:** `allforone.settings.v1` and `allforone.recent.v1` in
  `localStorage` (`src/lib/storage.ts`, `src/lib/recent.ts`). Legacy
  `pulp.settings.v1` / `pulp.recent.v1` are migrated once (copy, verify write,
  remove legacy; if writes fail, legacy keys stay readable). Keep this
  migration when touching storage.
- **Information pages:** About, Contact & support, Privacy, Terms of use and
  Accessibility live in `src/content/pages.json` (slug, title, navLabel,
  description) and render through `src/routes/InfoPage.tsx`. Footer links every
  page. "Last updated" date comes from `pages.json`'s `updated` field
  (`INFO_PAGES_UPDATED_LABEL`). Update that date when page copy changes and
  bump it in `PRIVACY.md` too.
- **Metadata in one place:** `src/lib/site.ts` holds `APP_NAME`, titles,
  descriptions and `canonicalUrl()`; `src/lib/meta.ts` resolves and applies
  title/description/canonical/robots for each route (`App.tsx`'s
  `DocumentMeta`). Unknown routes get `noindex, follow` and canonicalise to the
  home URL. Keep home and info/tool canonical URLs with trailing slashes.
- **Static SEO output:** `scripts/build-seo.mjs` runs after `vite build` and
  before `build-sw.mjs`. It parses `src/tools/registry.ts` (regex expects
  `slug`, `title`, `tagline`, `category` in that order) and `pages.json`, then
  writes `dist/tools/<slug>/index.html` and `dist/<info-page>/index.html` with
  each route's own title, description, canonical and a static no-JS fallback
  (`article` inside `#root`), plus `dist/sitemap.xml` (68 URLs: home, 62 tools,
  5 info pages), `dist/robots.txt` and `dist/llms.txt` (Markdown map of every
  public page). It verifies its own replacements and fails the build on drift.
  When adding/moving a route, update `src/content/pages.json` or the registry
  and `scripts/verify-build.mjs` expectations (the tool count and sitemap URL
  count are hardcoded in `scripts/build-seo.mjs`, `scripts/verify-build.mjs`
  and `test/site.test.ts`).
- **JSON-LD:** `index.html` carries the static `WebApplication` structured-data
  block (62 `featureList` entries, `inLanguage: "en"`, and a
  `softwareVersion: "__APP_VERSION__"` placeholder stamped from `package.json`
  by `vite.config.ts` before hashing); it is the only inline script and is
  allowed by the CSP hash described above. When a tool is added, add its title
  to the `featureList` and re-run `npm run build` so the CSP hash is recomputed.
  `index.html` also declares `<meta name="referrer" content="strict-origin-when-cross-origin">`.
- **Logo and icons:** `public/icons/icon.svg` is the single master mark (ink /
  paper / orange / mint tokens); `src/components/LogoMark.tsx` mirrors it for
  the header. `npm run icons` renders the 192/512 PNGs, the full-bleed maskable
  512 and apple-touch 180 tiles, `favicon.svg`, and a 16/32/48 `favicon.ico`.
  `index.html` links `favicon.svg`, `favicon.ico` and `apple-touch-icon.png`.
  Treat the generated icons as build artifacts to regenerate, not hand-edit.
- **Social sharing cards:** `index.html` carries Open Graph + Twitter meta
  (`og:image` / `twitter:image` at `og-image.png`, 1200×630) and
  `public/og-image.png` is rendered from the brand tokens by `npm run og`
  (`scripts/build-og.mjs`, local headless Chrome — CI does not run it).
  `scripts/verify-build.mjs` checks the tags and that `og-image.png` ships.

## Adding or changing a tool

1. Create `src/tools/<folder>/<Name>Tool.tsx` with one default export. Keep pure
   logic in `src/lib/<area>.ts` (no DOM where possible) with Vitest tests in
   `test/<area>.test.ts`.
2. Register it in `src/tools/registry.ts`: unique `slug` (kebab-case; used in
   `/tools/<slug>`), `title`, `tagline`, `category` (`image`, `pdf`, `docs`,
   `dev`, `everyday`), `icon`, `keywords`, and `load: () => import("./...")`.
   Keep the field order (the SEO script's parser depends on it). The registry
   drives the home catalog, search, category chips, recent tools and the build
   verifier (62 tools must each have a lazy chunk).
2b. If the tool should accept dropped files from the global router, add its
    slug to `KIND_TOOLS` in `src/lib/fileRouter.ts` and update
    `test/fileRouter.test.ts` (some tests assert exact slug arrays for images
    and CSVs).
3. Wrap the page in `ToolFrame` and file input in `ToolDrop`; include a locally
   generated sample input so a stranger can try the tool in one click (like
   "Press a sample photo"). Show limits, a "runs on your device" chip, and an
   honest note about what isn't carried over. Sample file names use the
   `allforone-sample-…` prefix.
4. Put every async job behind `startToolRun` / `run.guard()` / `run.onCancel` /
   `run.finish` as described above, and clean up on unmount. Sample generation
   and loading are their own runs.
5. Avoid synchronous `setState` in effect bodies (React Compiler / hooks lint);
   use `queueMicrotask` or the async run pattern where needed. TS is strict
   (`noUnusedLocals`, `verbatimModuleSyntax`, `consistent-type-imports`).
6. Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`,
   `npm run verify`. For `/pulp/` builds: `VITE_BASE=/pulp/ npm run build`,
   copy `dist/index.html` to `dist/404.html`, `npm run verify -- /pulp/`, then
   rebuild for `/`.
7. Exercise the tool in a real browser against the production build (the E2E
   harness lives outside the repo in `Temp/opencode/pulp-check/`): happy path,
   sample input, downloaded artifact contents, a running job cancelled by going
   home, and zero console/CSP errors. Check 320/390 px width, keyboard labels
   and the info pages/footer if metadata changed.
8. Update `README.md` (catalog + caveats if behavior/limits changed),
   `PRIVACY.md` (if storage or processing changes), and `TOOLS-TODO.md`.

## Sheets and PDF specifics

- Spreadsheets use `read-excel-file` + `write-excel-file` behind
  `src/lib/sheetIO.ts` (dynamic imports so they stay in lazy chunks). Only
  `.xlsx` and CSV/TSV/JSON; no `.xls`/`.ods`.
- Excel/CSV → PDF is a print-only portal (`createPortal` + `.print-sheet` +
  `@page` rule) that opens the browser print dialog; preview is separate.
- `src/lib/pdfjs.ts` wraps pdf.js: `openPdfDocument(bytes, run?)` copies bytes
  and registers `loadingTask.destroy()` on cancel; `renderPageToCanvas(page,
  opts, run?)` registers `task.cancel()`. Use `closePdfDocument(doc)` for
  teardown; destroy the loading task, not just the document.
- `src/lib/pdfText.ts` turns positioned fragments into lines and heuristically
  reconstructs tables (`itemsToTable`): same-baseline items become rows, wide
  gaps start cells, full rows vote column extents, and incomplete rows are
  matched to columns by order-preserving assignment (so right-aligned numbers
  land under left-aligned headers). Add tests when changing this.
- `sanitizeForStandardFont` drops characters standard PDF fonts can't encode;
  surface the dropped count to the user.
- pdf-lib normalizes a saved 0-page document to 1 page on reload; account for
  that when testing empty results.

## Commands

- `npm run dev` — Vite dev server (service worker registered only in production builds)
- `npm run build` — `tsc --noEmit`, Vite production build, `node scripts/build-seo.mjs`, then `node scripts/build-sw.mjs`
- `npm run preview` — serve the production build (service worker active)
- `npm run typecheck`, `npm run lint`, `npm test` — `tsc --noEmit`, ESLint, Vitest (73 files / 818 tests, offline, no browser)
- `npm run verify [base]` — check CSP/JSON-LD hash + version, manifest + icon sizes, favicon/ICO/apple-touch links + files, OG/Twitter meta + `og-image.png`, exact brand title/description/canonical/referrer, 62 tool + 5 info pre-rendered route pages with static no-JS fallback, sitemap (68 URLs) + robots.txt + llms.txt, shell precache closure/budget (1.5 MB), no lazy engine or route/crawler files in precache, no external URLs, no WASM/models, 62 registry tools each with a built lazy chunk, largest lazy asset ≤ 2 MB, `allforone-*` cache names with legacy `pulp-*` cleanup, optional `404.html` copy; pass `/pulp/` after a subpath build
- `npm run icons` — re-rasterise `public/icons/icon.svg` → PNGs, `favicon.svg`, `favicon.ico` (headless Chrome; only when the mark changes)
- `npm run og` — regenerate `public/og-image.png` (1200×630 social card, headless Chrome)

Subpath build check:

```powershell
$env:VITE_BASE = "/pulp/"
npm run build
Copy-Item dist/index.html dist/404.html
npm run verify -- /pulp/
Remove-Item Env:VITE_BASE
```

CI (`.github/workflows/ci.yml`) runs typecheck, lint, tests, root build + verify
and `/pulp/` build + verify on Node 22 and 24. Pages (`.github/workflows/pages.yml`)
builds with `VITE_BASE=/pulp/`, copies `index.html` to `404.html` and deploys
`dist/`. Version lives in `package.json` and the footer; releases are tagged
`vX.Y.Z` on GitHub.

## Current release state

- `v2.3.0` (ready to push on local `main`, **19 commits ahead** of `origin/main`, not pushed/tagged): **62 tools**
  — 11 new tools and 2 extensions since v2.2.0 from the competitor sweep in
  `TOOLS-TODO.md`: Barcode generator (Code 128, EAN-13/UPC-A/EAN-8, Code 39,
  ITF-14, SVG/PNG + bulk ZIP), Date/number/size formatters, HTML-entity/hex/
  binary/decimal text encoders in Base64 & URL encoder, Subnet/chmod/HTTP
  status, JSON/YAML/XML/CSV converter + CSV split, PDF ↔ Word/Markdown/HTML/
  CSV/PowerPoint (PDF → DOCX/MD/HTML/CSV/PPTX and text/Markdown/HTML/CSV →
  PDF), Merge PDF and images (PDFs + photos, images before/after/after page N),
  PPTX, ODP & EPUB to PDF (text-only rebuild: slide titles/paragraphs/notes
  and EPUB chapters with headings, paragraphs and lists), Image to grayscale
  (6 presets, before/after split), Image upscaler (1.5–8×, stepped bicubic /
  unsharp mask / nearest neighbour, 40 MP output cap), Image splitter (grid or
  fixed tiles, overlap, preview, ZIP) and Circle crop & rounded images (circle
  / rounded / squircle / square, transparent PNG, border ring, drop shadow).
  73 Vitest files / 818 tests; static SEO 62 tool
  pages, 5 info pages, sitemap 68 URLs, `llms.txt` (73 links), static no-JS
  fallback and JSON-LD `softwareVersion: 2.3.0`; shell 23 files / ~758 KB.
  Launch-readiness pass committed (`741cee2`): privacy/ads disclosure,
  `SECURITY.md`, Dependabot, least-privilege workflows, `docs/_headers.example`,
  referrer meta, static no-JS fallback, `llms.txt`, JSON-LD version, CI
  `npm audit --audit-level=high` and rollback runbook. Docs/artifacts sync
  committed on top: `README.md`/`AGENTS.md`/`TOOLS-TODO.md`/`LAUNCH-TODO.md`
  at 62 tools, all 37 `docs/screenshots/` PNGs recaptured from the 62-tool
  v2.3.0 build (`shots-v230.mjs`), and `og-image.png` regenerated from the
  62-tool `scripts/build-og.mjs`. The 7 unbuilt sweep items (A14 border/frame,
  A16 pixelate, A17 batch flip & rotate, A19 signature resize, A29 Markdown
  editor, A30 invoice generator, A31 word/char diff) are explicitly deferred to
  the post-launch backlog in `TOOLS-TODO.md`; remaining owner-only launch items
  are in `LAUNCH-TODO.md`. A follow-up engineering audit (`d770072` + docs sync)
  added office archive extraction caps (200 MB / 4,096 entries), service-worker
  registration cleanup on unmount, reduced-motion-safe home search scroll,
  `role="status"` lazy-load fallback and lazy/async decoding on 27 preview
  images, plus tests (73 files / 818 tests) and clean lint (0 warnings).
- `v2.2.0` (released, live at https://abdullah-shah-g.github.io/pulp/):
  51 tools — 19 added or extended since v2.1.1: Image to SVG trace, Social card
  maker, Meme maker, EXIF & metadata (with lossless stripping), extended Colour
  tools (OKLCH, image eyedropper/palette, CSS gradient), Base64 image previews
  and Base64 → image, Passport photo sheet, GIF maker (own GIF89a codec),
  Extract animation frames (GIF/APNG/WebP), PDF metadata editor, Crop/rotate/
  resize PDF pages, Extract images from PDF, Compare two PDFs, Compress PDF,
  Sign PDF, Fill PDF forms, CSV viewer & cleaner, Regex tester, Number bases/
  Roman numerals/aspect ratio, Calculators, Cron expression explainer, plus the
  drop-anywhere file router. 60 Vitest files / 651 tests; static SEO 51 tool
  pages, sitemap 57 URLs; shell 23 files / ~739 KB. Still no WASM and no remote
  assets; PDF protect/unlock, OCR/HEIC/scanning, media, PDF↔Word, invoice,
  Markdown/DOCX tools, QR/barcode scanning, background removers and polish
  items remain deferred in `TOOLS-TODO.md`.
- `v2.1.1`: six new tools (Image collage, Image watermark, ZIP toolkit,
  UUID & ULID generator, JWT decoder, Text diff) → **32 tools** across five
  shelves; new brand mark + regenerated icons/favicons, social sharing cards
  (`public/og-image.png` + OG/Twitter meta), refreshed screenshots and docs.
  Tests: 40 Vitest files / 405 tests; E2E harness 200 checks across all 32
  tools + lifecycle. Static SEO now 32 tool pages, sitemap 38 URLs; shell
  23 files / ~708 KB.
- `v2.1.0`: production website rebrand to **All For One** — brand/metadata/
  manifest, 5 trust/info pages with footer links, per-route static SEO pages
  (26 tools + 5 info pages), sitemap + robots, hashed JSON-LD CSP, storage
  migration from legacy `pulp.*` keys, renamed caches with legacy cleanup,
  download/prefix rename, 34 Vitest files / 345 tests, refreshed screenshots.
  Social sharing cards deferred.
- `v2.0.0`: 26-tool toolbox, lazy routes, split SW caches, run cancellation +
  closure notice, 32 Vitest files / 331 tests, README/PRIVACY/TOOLS-TODO/screenshots.
- `v1.0.0`: original single-purpose image press (historical).
