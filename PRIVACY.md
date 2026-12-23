# Pulp privacy note

**Pulp processes your files on your device. Nothing is uploaded.**

Pulp is a client-only web toolbox (26 tools, installable PWA). There is no Pulp server, no account,
no analytics, and no third-party script. This page explains exactly what happens to your files and
what is stored on your device.

## What happens to your files

- **Everything is read and processed in memory in this browser tab.** Photos are decoded with the
  browser's image decoder and drawn on canvas; PDFs are read with pdf.js and written with pdf-lib;
  spreadsheets are parsed and generated in the tab; text, JSON, encodings, hashes, QR codes,
  passwords, units, timestamps and colours are computed in JavaScript using Web Crypto or bundled
  libraries. Results exist only as in-memory blobs / object URLs until you save them through your
  browser's normal download flow.
- **No file data is ever sent over a network.** The app source contains no upload code and no
  runtime `fetch`/XHR/WebSocket calls to any external origin; the only `fetch` handler is in the
  service worker (`scripts/sw.template.js`), and it only answers same-origin requests for Pulp's
  own static files. Tools load their code lazily from the same origin when you first open them.
- The production build ships a strict
  [Content-Security-Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP) that blocks
  every connection except the app's own files:
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; worker-src 'self' blob:; connect-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`.
  Even if a bug tried to phone home, the browser would refuse. There is no CDN, no remote font and
  no remote worker.
- **Files are gone when you close or refresh the tab.** Opening a tool, dropping a file or running
  a conversion never writes your file into storage. Saving a result writes a file to the download
  folder you configured in your browser.
- **The "returning home" cleanup is local.** When you leave a tool while it is working, Pulp stops
  the background work in that tab and closes its pdf.js worker/documents; nothing is transmitted.
- Re-encoding images strips metadata from the original file, including EXIF such as GPS
  coordinates (orientation is applied to the pixels first). Hashing files reads them locally.

## What is stored on your device

| Stored thing | Where | What it is | How to remove it |
| --- | --- | --- | --- |
| `pulp.settings.v1` | `localStorage` | Your image-press settings: output format, longest edge, quality/target mode, quality, target KB. No file data. | Clear site data in your browser, or use a private window. |
| `pulp.recent.v1` | `localStorage` | The slugs of up to 6 tools you opened recently, so the home page can show "Recently used". No file data. | Clear site data. |
| `pulp-<version>-<hash>` | Cache Storage (service worker) | The eager app shell — HTML, entry JS, CSS, bundled fonts, icons, manifest — so Pulp opens offline. **No user files are ever written to this cache.** | Clear site data; old caches are deleted automatically when a new version activates. |
| `pulp-runtime-<version>-<hash>` | Cache Storage (service worker) | Tool code chunks, libraries and the pdf.js worker fetched the first time you open a tool, so visited tools keep working offline. Contains only Pulp's own static assets — never your files. | Clear site data; old caches are deleted automatically when a new version activates. |

Pulp requests no camera, microphone, location, notification, or clipboard-read permission. Pasting
into the image press uses the browser's normal paste event when you press Ctrl/⌘ V. The password
generator uses Web Crypto's secure random source locally; it does not check breach databases
(that would require a network call, so Pulp only shows an entropy estimate instead).

## What Pulp sends over the network

Nothing at runtime. Once loaded, the app makes no external requests: Pulp bundles its fonts,
ships no analytics or error reporting, calls no third-party APIs, and processes every file
locally.

- **Hosting:** the public demo at <https://abdullah-shah-g.github.io/pulp/> is served by GitHub
  Pages. When you are online, GitHub receives the usual request details (IP address, user agent)
  for any website, including when Pulp fetches its own shell or a lazily loaded tool chunk. That is
  the host, not Pulp code; self-host the `dist/` folder if you do not want to use GitHub Pages.
- **Outbound links:** the footer links to this file and to the source repository on GitHub. They
  are ordinary links and only contact GitHub if you click them.

## How to verify

1. Open DevTools → **Network**, turn on *Preserve log* (and disable the cache), then use one or two
   tools. Only same-origin requests for Pulp's own static files appear; file contents never do.
2. Go to DevTools → **Application** → **Local Storage** and **Cache Storage**: you will see only
   the two small preference keys and Pulp's own static files in the two caches.
3. Turn off your network (or stop the local server entirely) after visiting a tool once: Pulp's home
   page, the visited tool and its engine still work; an unvisited tool explains that it isn't on
   this device yet.
4. Read the code: the service worker template is `scripts/sw.template.js`, the build-time CSP is in
   `vite.config.ts`, the tool registry with every lazy `import()` is `src/tools/registry.ts`, and
   the run-cancellation cleanup is `src/lib/toolRuntime.ts`.

## Contact

Found a problem or have a question? Open an issue at
<https://github.com/Abdullah-Shah-G/pulp/issues>.
