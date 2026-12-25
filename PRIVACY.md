# All For One privacy note

**All For One processes your files on your device. Nothing is uploaded.**

All For One is a client-only local web toolbox (51 tools, installable PWA). There is no All For
One server, no account, no analytics, and no third-party script. This page explains exactly
what happens to your files and what is stored on your device.

Last updated: 25 December 2026.

## What happens to your files

- **Everything is read and processed in memory in this browser tab.** Photos are decoded with the
  browser's image decoder and drawn on canvas; PDFs are read with pdf.js and written with pdf-lib
  (including filling AcroForm fields, flattening, visual signatures, metadata edits, page crops/
  rotations/resizes, image extraction and compression); GIFs are encoded and decoded by a local
  JavaScript GIF89a codec; animated WebP/APNG frames are parsed and composited on canvas; EXIF/TIFF
  metadata is parsed in JavaScript; spreadsheets are parsed and generated in the tab; ZIP archives
  are read and written with bundled `fflate`; text, CSV tables, JSON, encodings, hashes, QR codes,
  passwords, UUID/ULID identifiers, JWT decoding / HMAC verification (the shared secret stays in
  tab memory and is never persisted), regex testing, calculator inputs, cron expressions, unit/
  base/Roman/aspect conversions, units, timestamps and colours are computed in JavaScript using
  Web Crypto or bundled libraries. Signatures you draw or upload, and photos you drop, stay in this
  tab's memory. Results exist only as in-memory blobs / object URLs until you save them through
  your browser's normal download flow.
- **No file data is ever sent over a network.** The app source contains no upload code and no
  runtime `fetch`/XHR/WebSocket calls to any external origin; the only `fetch` handler is in the
  service worker (`scripts/sw.template.js`), and it only answers same-origin requests for All For
  One's own static files. Tools load their code lazily from the same origin when you first
  open them.
- The production build ships a strict
  [Content-Security-Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP) that blocks
  every connection except the app's own files:
  `default-src 'self'; script-src 'self' 'sha256-…'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; worker-src 'self' blob:; connect-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`.
  The single SHA-256 hash in `script-src` allows only the static `WebApplication` JSON-LD block on
  the home page (structured data for search engines, no user data); no other inline script is
  allowed. Even if a bug tried to phone home, the browser would refuse. There is no CDN, no remote
  font and no remote worker.
- **Files are gone when you close or refresh the tab.** Opening a tool, dropping a file or running
  a conversion never writes your file into storage. Saving a result writes a file to the download
  folder you configured in your browser.
- **The "returning home" cleanup is local.** When you leave a tool while it is working, All For One
  stops the background work in that tab and closes its pdf.js worker/documents; nothing is
  transmitted.
- Re-encoding images strips metadata from the original file, including EXIF such as GPS
  coordinates (orientation is applied to the pixels first). The **EXIF & metadata** tool reads
  that metadata (camera, exposure, dates, GPS if present) entirely in the tab and can strip it
  losslessly from JPEG/PNG/WebP without uploading anything. Hashing files reads them locally.
- No tool requests the camera, microphone, location or notification permissions; no file is
  written to IndexedDB, localStorage or Cache Storage (form input, drawn signatures, regex
  test text, calculator values and compare results all live only in page memory).

## What is stored on your device

| Stored thing | Where | What it is | How to remove it |
| --- | --- | --- | --- |
| `allforone.settings.v1` | `localStorage` | Your image-press settings: output format, longest edge, quality/target mode, quality, target KB. No file data. | Clear site data in your browser, or use a private window. |
| `allforone.recent.v1` | `localStorage` | The slugs of up to 6 tools you opened recently, so the home page can show "Recently used". No file data. | Clear site data. |
| `allforone-<version>-<hash>` | Cache Storage (service worker) | The eager app shell — HTML, entry JS, CSS, bundled fonts, icons, manifest — so All For One opens offline. **No user files are ever written to this cache.** | Clear site data; old caches are deleted automatically when a new version activates. |
| `allforone-runtime-<version>-<hash>` | Cache Storage (service worker) | Tool code chunks, libraries and the pdf.js worker fetched the first time you open a tool, so visited tools keep working offline. Contains only All For One's own static assets — never your files. | Clear site data; old caches are deleted automatically when a new version activates. |

**Upgrading from earlier versions:** the previous name's preference keys (`pulp.settings.v1` and
`pulp.recent.v1`) are read once and copied to the `allforone.*` keys, then the legacy keys are
removed; if writing the new keys fails, the legacy keys stay and are read in place. The service
worker deletes old `pulp-*` and stale `allforone-*` caches when a new version activates. Neither
key or cache has ever contained file data.

All For One requests no camera, microphone, location, notification, or clipboard-read
permission. Pasting into the image press uses the browser's normal paste event when you press
Ctrl/⌘ V. The password generator uses Web Crypto's secure random source locally; it does not check
breach databases (that would require a network call, so All For One only shows an entropy
estimate instead).

## What All For One sends over the network

Nothing at runtime. Once loaded, the app makes no external requests: it bundles its fonts, ships
no analytics or error reporting, calls no third-party APIs, and processes every file locally.

- **Hosting:** the public site at <https://abdullah-shah-g.github.io/pulp/> is served by GitHub
  Pages. When you are online, GitHub receives the usual request details (IP address, user agent)
  for any website, including when All For One fetches its own shell, a lazily loaded tool
  chunk or a route page. That is the host, not All For One code; self-host the `dist/` folder
  if you do not want to use GitHub Pages.
- **Outbound links:** the footer and the About / Contact & support / Accessibility pages link to
  the source repository and its public issue tracker on GitHub. They are ordinary links and only
  contact GitHub if you click them.

## How to verify

1. Open DevTools → **Network**, turn on *Preserve log* (and disable the cache), then use one or two
   tools. Only same-origin requests for All For One's own static files appear; file contents
   never do.
2. Go to DevTools → **Application** → **Local Storage** and **Cache Storage**: you will see only
   the two small preference keys and the app's own static files in the two caches.
3. Turn off your network (or stop the local server entirely) after visiting a tool once: the home
   page, the visited tool and its engine still work; an unvisited tool explains that it isn't on
   this device yet.
4. Read the code: the service worker template is `scripts/sw.template.js`, the build-time CSP is in
   `vite.config.ts`, the tool registry with every lazy `import()` is `src/tools/registry.ts`, the
   storage migration is in `src/lib/storage.ts` / `src/lib/recent.ts`, and the run-cancellation
   cleanup is `src/lib/toolRuntime.ts`.

## Contact

Found a problem or have a question? Open an issue at
<https://github.com/Abdullah-Shah-G/pulp/issues>, or see the Contact & support page in the app.
