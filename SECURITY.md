# Security policy

## Reporting a vulnerability

Please report security problems **privately** through GitHub's security advisories:

**https://github.com/Abdullah-Shah-G/pulp/security/advisories/new**

Do not open a public issue for a vulnerability, and never attach personal files, photos, passwords,
API keys or other secrets to a report. A minimal description, reproduction steps, browser version
and the affected tool or URL are enough.

If private reporting is not available on the repository, open a minimal public issue asking for a
private channel without including any sensitive details.

Security fixes are handled on a best-effort basis by a small open-source project; there is no bug
bounty programme at this time. Please give a reasonable window for a fix before public disclosure.

## Supported versions

| Version | Supported |
| --- | --- |
| `2.3.x` (current development line) | Yes |
| `2.2.x` (live release while `2.3.0` is in progress) | Security fixes only |
| Older releases | No |

## What is in scope

All For One's core promise is that files are processed in the browser and are never uploaded to an
All For One server. Reports that would break that promise are especially valuable:

- **File data leaving the tab** through any tool, worker, service worker, download or error path.
- **A Content-Security-Policy bypass** or a way for remote code to run in the page. The production
  build without advertising ships a strict same-origin CSP.
- **Service-worker problems**: caching file data, cache poisoning across deploys, serving another
  origin, or failing to delete stale/legacy caches.
- **Persistent storage of file data or secrets** in `localStorage`, IndexedDB, Cache Storage or
  cookies beyond what `PRIVACY.md` documents.
- **XSS / DOM injection** through file metadata, filenames, generated previews or URLs.
- **Supply-chain issues** in build scripts, dependencies or GitHub Actions workflows.
- **Privacy or policy mismatches** between the shipped app, `PRIVACY.md` and the in-app information
  pages (for example missing ad cookie disclosures when advertising is enabled).

## Known limitations (not vulnerabilities by themselves)

- GitHub Pages does not let the project set HTTP response headers such as `X-Frame-Options`,
  `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` or `frame-ancestors`. The app
  ships a `<meta>` CSP and a referrer policy instead; `docs/_headers.example` lists the headers to
  add when hosting behind a platform that supports them.
- The public build has no server-side input, no accounts, no upload endpoint and no secret. There
  is nothing to authenticate to.
- Ads, when enabled, are served by Google AdSense and governed by Google's own policies. A problem
  in a third-party ad creative should be reported to Google; a problem in how this repository loads
  ads or discloses them is in scope here.
- Reports about the GitHub Pages or GitHub API infrastructure itself belong to GitHub's bug bounty.
- Modifications made by a self-hoster or by an installed copy on a user's device are out of scope.

## Safe harbour for good-faith research

If you make a good-faith effort to avoid privacy violations, destruction of data and interruption
of the public site (no denial-of-service, no mass automated scanning, no accessing other people's
data), we will not pursue legal action or report you to law enforcement for your research. Please
test against a local build (`npm run build && npm run preview`) whenever possible.
