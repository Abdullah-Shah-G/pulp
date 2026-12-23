# Pulp — repo guide

Pulp is a **client-only local toolbox PWA**: 26 tools for images, PDFs, spreadsheets,
text and everyday utilities (Vite 8, React 19, React Router, TypeScript strict,
Tailwind v4, Vitest). Every tool runs on the user's device: zero uploads, no
backend, no account, no analytics, no remote assets. Live at
<https://abdullah-shah-g.github.io/pulp/> (build base `/pulp/`).

Read `PRIVACY.md` before touching storage, networking, the service worker or the
CSP. Read `TOOLS-TODO.md` for the researched roadmap and what was deliberately
deferred.

## Non-negotiables

- **On-device only.** No tool may send user data anywhere. Runtime app code makes
  no network requests; the only `fetch` handler is the service worker serving
  Pulp's own same-origin files. No CDN, no remote fonts, no remote worker.
- **Lazy load on click.** The home page is a light shell (eager shell currently
  22 files / ~582 KB under the 1.5 MB budget in `scripts/verify-build.mjs`).
  Every tool is a separate `React.lazy` route chunk registered in
  `src/tools/registry.ts`, fetched only when the visitor opens it. Heavy engines
  (`pdfjs-dist` + its worker, `pdf-lib`, `qrcode`, `read-excel-file` /
  `write-excel-file`) must only be imported dynamically from tool code/chunks —
  never statically from the entry bundle or shell.
- **Offline after first use.** The service worker (`scripts/sw.template.js`,
  emitted by `scripts/build-sw.mjs`) precaches the eager shell under
  `pulp-<version>-<hash>` and runtime-caches lazy chunks, engines and the PDF
  worker under `pulp-runtime-<version>-<hash>`. Old caches of both kinds are
  deleted on activate. An unvisited tool opened offline shows the friendly
  "isn't on this device yet" panel from `ToolRoute`'s error boundary.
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
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; worker-src 'self' blob:; connect-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`.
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

## Adding or changing a tool

1. Create `src/tools/<folder>/<Name>Tool.tsx` with one default export. Keep pure
   logic in `src/lib/<area>.ts` (no DOM where possible) with Vitest tests in
   `test/<area>.test.ts`.
2. Register it in `src/tools/registry.ts`: unique `slug` (kebab-case; used in
   `/tools/<slug>`), `title`, `tagline`, `category` (`image`, `pdf`, `docs`,
   `dev`, `everyday`), `icon`, `keywords`, and `load: () => import("./...")`.
   The registry drives the home catalog, search, category chips, recent tools
   and the build verifier (26 tools must each have a lazy chunk).
3. Wrap the page in `ToolFrame` and file input in `ToolDrop`; include a locally
   generated sample input so a stranger can try the tool in one click (like
   "Press a sample photo"). Show limits, a "runs on your device" chip, and an
   honest note about what isn't carried over.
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
   home, and zero console/CSP errors. Check 390 px width and keyboard labels.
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
- `npm run build` — `tsc --noEmit`, Vite production build, then `node scripts/build-sw.mjs`
- `npm run preview` — serve the production build (service worker active)
- `npm run typecheck`, `npm run lint`, `npm test` — `tsc --noEmit`, ESLint, Vitest (32 files / 331 tests, offline, no browser)
- `npm run verify [base]` — check CSP, manifest + icon sizes, shell precache closure/budget (1.5 MB), no lazy engine in precache, no external URLs, no WASM/models, 26 registry tools each with a built lazy chunk, largest lazy asset ≤ 2 MB, optional `404.html` copy; pass `/pulp/` after a subpath build
- `npm run icons` — re-rasterise `public/icons/icon.svg` with headless Chrome (only when the mark changes)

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

- `v2.0.0`: 26-tool toolbox, lazy routes, split SW caches, run cancellation +
  closure notice, 32 Vitest files / 331 tests, updated README/PRIVACY/
  TOOLS-TODO/screenshots.
- `v1.0.0`: original single-purpose image press (historical).
