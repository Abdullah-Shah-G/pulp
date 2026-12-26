# All For One privacy note

**All For One processes your files on your device. Nothing is uploaded.**

All For One is a client-only local web toolbox (62 tools, installable PWA). There is no All For One
server, no account, no analytics of its own, and the tool code loads no third-party scripts. To keep
the site free, All For One displays advertising served by Google AdSense and its partners; that
involves third-party cookies and a Google ad script, explained in full under
[Cookies and advertising](#cookies-and-advertising-google-adsense). This page explains exactly what
happens to your files, what is stored on your device and what the ads do.

Last updated: 26 December 2026.

## What happens to your files

- **Everything is read and processed in memory in this browser tab.** Photos are decoded with the
  browser's image decoder and drawn on canvas; PDFs are read with pdf.js and written with pdf-lib
  (including filling AcroForm fields, flattening, visual signatures, metadata edits, page crops/
  rotations/resizes, image extraction and compression); GIFs are encoded and decoded by a local
  JavaScript GIF89a codec; animated WebP/APNG frames are parsed and composited on canvas; EXIF/TIFF
  metadata is parsed in JavaScript; spreadsheets are parsed and generated in the tab; ZIP archives
  are read and written with bundled `fflate`; text, CSV tables, JSON/YAML/XML, encodings, hashes, QR
  codes, barcodes, passwords, UUID/ULID identifiers, JWT decoding / HMAC verification (the shared
  secret stays in tab memory and is never persisted), regex testing, calculator inputs, cron
  expressions, unit/base/Roman/aspect conversions, timestamps, colours and Office/EPUB text
  conversion are computed in JavaScript using Web Crypto, bundled libraries or the browser's own
  APIs. Signatures you draw or upload, and photos you drop, stay in this tab's memory. Results exist
  only as in-memory blobs / object URLs until you save them through your browser's normal download
  flow.
- **All For One's tool code sends no file data over a network.** The tools contain no upload code
  and no runtime `fetch`/XHR/WebSocket calls to any external origin; the only `fetch` handler is in
  the service worker (`scripts/sw.template.js`), and it only answers same-origin requests for All
  For One's own static files. Tools load their code lazily from the same origin when you first open
  them. When advertising is enabled, Google's ad script loads from Google's domains and makes its
  own advertising requests (see below); the toolbox does not send your files with them.
- **A strict Content-Security-Policy limits what can run.** In a build without advertising, the
  production HTML ships a strict [Content Security Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP)
  that blocks every connection except the app's own files:
  `default-src 'self'; script-src 'self' 'sha256-…'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; worker-src 'self' blob:; connect-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`.
  The single SHA-256 hash in `script-src` allows only the static `WebApplication` JSON-LD block on
  the home page (structured data for search engines, no user data); no other inline script is
  allowed. There is no CDN, no remote font and no remote worker. When advertising is enabled, the
  policy has to allow Google's ad script and ad requests as well; that trade-off is described under
  Cookies and advertising, and every tool still processes its files locally.
- **Files are gone when you close or refresh the tab.** Opening a tool, dropping a file or running
  a conversion never writes your file into storage. Saving a result writes a file to the download
  folder you configured in your browser.
- **The "returning home" cleanup is local.** When you leave a tool while it is working, All For One
  stops the background work in that tab and closes its pdf.js worker/documents; nothing is
  transmitted.
- Re-encoding images strips metadata from the original file, including EXIF such as GPS
  coordinates (orientation is applied to the pixels first). The **EXIF & metadata** tool reads that
  metadata (camera, exposure, dates, GPS if present) entirely in the tab and can strip it losslessly
  from JPEG/PNG/WebP without uploading anything. Hashing files reads them locally.
- No tool requests the camera, microphone, location or notification permissions.
- No tool writes your files to IndexedDB, `localStorage` or Cache Storage (form input, drawn
  signatures, regex test text, calculator values and compare results all live only in page memory).

## Cookies and advertising (Google AdSense)

All For One is free. To keep it free, the public site displays advertising served by Google AdSense
and its partners. This section is the advertising disclosure required by Google and applies when ads
are shown.

- Third-party vendors, including Google, use cookies to serve ads based on your prior visits to this
  website or other websites.
- Google's use of advertising cookies enables it and its partners to serve ads to you based on your
  visit to this site and/or other sites on the Internet. Those partners may use cookies, web
  beacons, IP addresses and other identifiers for ad delivery, measurement and fraud prevention.
- You can opt out of personalised advertising by visiting
  [Google Ads Settings](https://www.google.com/settings/ads). You can also opt out of some
  third-party vendors' use of cookies for personalised advertising at
  [aboutads.info](https://www.aboutads.info/choices/) or, in Europe, at
  [youronlinechoices.eu](https://www.youronlinechoices.eu/).
- In the European Economic Area, the United Kingdom and Switzerland, a Google-certified consent
  management platform asks for your consent before personalised ad cookies are used, and you can
  change your choice there or in Google Ads Settings. Where required, non-personalised ads may still
  be shown without personalised advertising cookies.
- Google explains how it uses data on partner sites at
  [How Google uses information from sites or apps that use our services](https://policies.google.com/technologies/partner-sites)
  and in the [Google Privacy Policy](https://policies.google.com/privacy). Google's ad cookies (for
  example the IDE cookie) are set and read by Google's code, not by All For One's storage helpers.

**What this does not change:** All For One has no account, no upload box and no analytics of its own.
We do not receive, store or sell your files, and your files are not sent to Google by the toolbox.
Because Google's ad script is third-party code running in the page, it can access page content and
device or connection information as described in Google's policies. If you do not want any
third-party ad code to run, use an ad blocker or a browser setting that blocks third-party scripts;
the tools continue to work.

Google's ad script is the only third-party script the public site loads. When advertising is not
enabled (for example a self-hosted build without an AdSense publisher ID), no ad script, ad request
or ad cookie is loaded at all.

## What is stored on your device

| Stored thing | Where | What it is | How to remove it |
| --- | --- | --- | --- |
| `allforone.settings.v1` | `localStorage` | Your image-press settings: output format, longest edge, quality/target mode, quality, target KB. No file data. | Clear site data in your browser, or use a private window. |
| `allforone.recent.v1` | `localStorage` | The slugs of up to 6 tools you opened recently, so the home page can show "Recently used". No file data. | Clear site data. |
| `allforone-<version>-<hash>` | Cache Storage (service worker) | The eager app shell — HTML, entry JS, CSS, bundled fonts, icons, manifest — so All For One opens offline. **No user files are ever written to this cache.** | Clear site data; old caches are deleted automatically when a new version activates. |
| `allforone-runtime-<version>-<hash>` | Cache Storage (service worker) | Tool code chunks, libraries and the pdf.js worker fetched the first time you open a tool, so visited tools keep working offline. Contains only All For One's own static assets — never your files. | Clear site data; old caches are deleted automatically when a new version activates. |

Google's advertising cookies and identifiers (for example Google's IDE cookie) are set and read by
Google's ad code, not by All For One's stored values, and can be managed through the opt-out links
above or your browser's cookie controls.

**Upgrading from earlier versions:** the previous name's preference keys (`pulp.settings.v1` and
`pulp.recent.v1`) are read once and copied to the `allforone.*` keys, then the legacy keys are
removed; if writing the new keys fails, the legacy keys stay and are read in place. The service
worker deletes old `pulp-*` and stale `allforone-*` caches when a new version activates. Neither key
or cache has ever contained file data.

All For One requests no camera, microphone, location, notification, or clipboard-read permission.
Pasting into the image press uses the browser's normal paste event when you press Ctrl/⌘ V. The
password generator uses Web Crypto's secure random source locally; it does not check breach
databases (that would require a network call, so All For One only shows an entropy estimate
instead).

## What All For One sends over the network

All For One's tool code sends nothing over the network at runtime. Once loaded, the tools make no
external requests: fonts are bundled, there is no analytics or error reporting, no third-party API
is called and every file is processed locally. The only other traffic comes from the site host and,
when advertising is enabled, Google's ad code:

- **Advertising (when enabled):** Google's ad script and ad requests load from Google's domains (for
  example `pagead2.googlesyndication.com` and Google ad-serving domains) and may set or read cookies
  as described above. Those requests are for advertising; the toolbox does not send your files with
  them.
- **Hosting:** the public site at <https://abdullah-shah-g.github.io/pulp/> is served by GitHub
  Pages. When you are online, GitHub receives the usual request details (IP address, user agent)
  for any website, including when All For One fetches its own shell, a lazily loaded tool chunk or a
  route page. That is the host, not All For One code; self-host the `dist/` folder if you do not
  want to use GitHub Pages.
- **Outbound links:** the footer and the About / Contact & support / Accessibility / Privacy pages
  link to the source repository and its public issue tracker on GitHub, and the advertising section
  links to Google's ads settings, opt-out pages and policies. They are ordinary links and only
  contact those sites if you click them.

## Your choices and rights

- **Your files:** All For One never receives them. We have no copy to access, export or delete.
- **Local data:** the two small preference keys and the static-file caches live only in your browser
  and are removed by clearing site data for this site.
- **Advertising:** use the consent message where shown, [Google Ads Settings](https://www.google.com/settings/ads),
  [aboutads.info](https://www.aboutads.info/choices/), [youronlinechoices.eu](https://www.youronlinechoices.eu/),
  your browser's cookie controls or an ad blocker.
- **No sale of your data by All For One:** we have no accounts, no analytics of our own and no user
  profiles to sell or share. Google processes ad data under its own policies linked above. If you
  believe applicable privacy law gives you a right to contact us about data, you can reach us through
  the public issue tracker; do not include personal data in a public issue.

## Children

All For One is a general-purpose file toolbox and is not directed at children under 13 (or the
minimum age required in your country). We do not knowingly collect personal information from
children. Advertising is served by Google under its own policies; if you are a parent or guardian
and have a concern, contact us through the issue tracker.

## Changes to this note

When this note changes, the "Last updated" date above and on the in-app Privacy page changes too.
The site may also add or remove third-party services (for example an advertising partner); any such
change will be reflected on this page before it applies.

## How to verify

1. Open DevTools → **Network**, turn on *Preserve log* (and disable the cache), then use one or two
   tools. For the tools themselves, only same-origin requests for All For One's own static files
   appear; file contents never do. If advertising is enabled, Google's ad requests appear separately
   and can be filtered out or blocked without affecting the tools.
2. Go to DevTools → **Application** → **Local Storage** and **Cache Storage**: you will see only
   the two small preference keys and the app's own static files in the two caches (plus any cookies
   and storage set by Google's ad code under its own domains).
3. Turn off your network (or stop the local server entirely) after visiting a tool once: the home
   page, the visited tool and its engine still work; an unvisited tool explains that it isn't on
   this device yet.
4. Read the code: the service worker template is `scripts/sw.template.js`, the build-time CSP is in
   `vite.config.ts`, the tool registry with every lazy `import()` is `src/tools/registry.ts`, the
   storage migration is in `src/lib/storage.ts` / `src/lib/recent.ts`, and the run-cancellation
   cleanup is `src/lib/toolRuntime.ts`.

## Contact

Found a problem or have a question? Open an issue at
<https://github.com/Abdullah-Shah-G/pulp/issues>, or see the Contact & support page in the app. For
security or privacy vulnerabilities, please report privately through
<https://github.com/Abdullah-Shah-G/pulp/security/advisories/new> instead of a public issue, and do
not attach personal files or secrets.
