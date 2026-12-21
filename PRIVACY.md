# Pulp privacy note

**Pulp processes your photos on your device. Nothing is uploaded.**

Pulp is a client-only web app (and installable PWA). There is no Pulp server, no account, no
analytics, and no third-party script. This page explains exactly what happens to your photos and
what is stored on your device.

## What happens to your photos

- When you choose, drop, or paste a photo, your browser decodes it **in memory** and draws it onto
  an offscreen canvas (or a regular canvas where offscreen is unavailable). The pressed image is
  encoded by the browser's own JPEG / PNG / WebP encoder and kept as an in-memory object URL.
- **No image data is ever sent over a network.** The app source contains no upload code; the only
  `fetch` calls in the whole project live in the service worker, and they only request Pulp's own
  files from the same origin (`src/lib/engine.ts`, `src/lib/compress.ts`, `scripts/sw.template.js`).
- The production build ships a strict
  [Content-Security-Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP) that blocks
  every connection except the app's own files:
  `default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' blob: data:; font-src 'self'; object-src 'none'`.
  Even if a bug tried to phone home, the browser would refuse.
- Photos, previews, and pressed results exist only for the lifetime of the tab (or installed app
  window) and are gone when you close or refresh it. Saving a photo writes a file through your
  browser's normal download flow, to the folder you have configured.
- Re-encoding strips metadata from the original file, including EXIF data such as GPS coordinates.
  EXIF **orientation** is applied to the pixels first, so rotated phone photos come out upright.

## What is stored on your device

| Stored thing | Where | What it is | How to remove it |
| --- | --- | --- | --- |
| `pulp.settings.v1` | `localStorage` | Your press settings: output format, longest edge, quality/target mode, quality, target KB. No photo data. | Clear site data in your browser, or use a private window. |
| `pulp-<version>-<hash>` | Cache Storage (service worker) | Pulp's own app shell — HTML, JS, CSS, icons, fonts — so the app opens offline. **No photos are ever written to this cache.** | Clear site data; old caches are deleted automatically when a new version activates. |

Pulp requests no camera, microphone, location, notification, or clipboard-read permission. Pasting
uses the browser's normal paste event when you press Ctrl/⌘ V.

## What Pulp sends over the network

Nothing at runtime. Pulp bundles its fonts locally, ships no analytics or error reporting, and
calls no third-party APIs.

- **Hosting:** the public demo at <https://abdullah-shah-g.github.io/pulp/> is served by GitHub
  Pages. When you are online, GitHub receives the usual request details (IP address, user agent)
  for any website. That is the host, not Pulp code; self-host the `dist/` folder if you do not
  want to use GitHub Pages.
- **Outbound links:** the footer links to this file and to the source repository on GitHub. They
  are ordinary links and only contact GitHub if you click them.

## How to verify

1. Open DevTools → **Network**, turn on *Preserve log* (and disable the cache), then press a photo.
   Only `blob:` URLs appear — no uploads.
2. Go to DevTools → **Application** → **Local Storage** and **Cache Storage**: you will see only
   the settings key and Pulp's own static files.
3. Turn off your network and reload: Pulp still starts and still presses photos.
4. Read the code: compression is in `src/lib/engine.ts` and `src/lib/compress.ts`, the service
   worker template is `scripts/sw.template.js`, and the CSP is built in `vite.config.ts`.

## Contact

Found a problem or have a question? Open an issue at
<https://github.com/Abdullah-Shah-G/pulp/issues>.
