# All For One — launch readiness checklist

Status legend: `[x]` done and verified in this repo · `[~]` partly done · `[ ]` not done yet ·
`[owner]` needs the account holder / a secret / a manual UI action (only the owner can do it) ·
`[copilot]` a clear code or docs task GitHub Copilot can implement.

**Launch target:** All For One (`pulp/`), live at <https://abdullah-shah-g.github.io/pulp/>.
**Snapshot (26 Dec 2026):** production `main` is still the live `v2.2.0` (51 tools). Local `main`
has the launch-ready `v2.3.0` work (62 tools, 73 Vitest files / 818 tests, 62 static tool pages,
68 sitemap URLs, 37 screenshots refreshed, README/AGENTS synced, fresh 62-tool `og-image.png`)
plus this launch-readiness pass and the completed local engineering audit (`d770072` + docs sync), **not pushed or tagged yet** (push/tag is owner-gated). The live
site has **no ads enabled** (it has no ad code at all); Google AdSense is planned for revenue.

Read `AGENTS.md`, `PRIVACY.md` and `TOOLS-TODO.md` before changing anything. The competitor sweep
scope is closed at 62 tools: the 7 remaining sweep gaps (A14 border/frame, A16 pixelate, A17 batch
flip & rotate, A19 signature resize, A29 Markdown editor, A30 invoice generator, A31 word/char diff)
are **explicitly deferred to the post-launch backlog** in `TOOLS-TODO.md`, not launch blockers.
This file tracks launch privacy, security, ads/consent, SEO/GEO/AEO, pre-launch checks, owner
blockers and release order.

## How Copilot should use this file

- Work only on unchecked `[copilot]` or unblocked `[ ]` items. Do not mark `[owner]` items done
  unless the owner confirms they happened; never invent a publisher ID, domain, verification token
  or consent outcome.
- Use the `edit`/`write` tools for Unicode-heavy files (`— × ↔ → ·`), keep the existing palette and
  brand, keep the repo/folder/URL `pulp` and the Vite base `/pulp/` on Pages.
- **The default build (no env vars) must keep the strict CSP and same-origin-only behaviour.**
  Never loosen the default CSP, service-worker scope or on-device guarantees.
- After any change run the full sequence from `AGENTS.md`:
  `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run verify`; then the
  `/pulp/` subpath build (`VITE_BASE=/pulp/ npm run build`, copy `dist/index.html` → `dist/404.html`,
  `npm run verify -- /pulp/`), then rebuild for `/` when done.
- Hardcoded counts that must move together if tools/pages change: `62` tools, `62` tool pages,
  `5` info pages, `68` sitemap URLs, `62` `featureList` items. They live in `index.html`,
  `scripts/build-seo.mjs`, `scripts/verify-build.mjs`, `test/site.test.ts`, `README.md`,
  `AGENTS.md`, `TOOLS-TODO.md`, `PRIVACY.md` and the out-of-repo headless smoke script.
- Prefer small conventional commits (`docs:`, `feat:`, `chore:`, `fix:`). Do not push/tag until the
  release section says so.
- **Always capture incoming TODOs.** Any prompt, audit, review or plan result must have every
  actionable item written into this file (`LAUNCH-TODO.md` for launch/security/privacy/SEO/CI/owner/
  audit work) or `TOOLS-TODO.md` (tools/features/deferred) — plus a pointer in workspace `../TODO.md`
  — before the turn ends and especially before context/limits run out. Make each entry
  self-contained (paths, constraints, acceptance checks, verification commands) so another model can
  execute it cold. Track `[ ]` → `[~]` → `[x]` with verified evidence only; never put secrets in
  TODO files.

---

## Audit findings (this launch pass)

Verified on 26 Dec 2026 against the working tree, production build and live headers:

- **XSS / injection surface:** `git grep` for `dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML|document.write|eval(|new Function|srcdoc|postMessage|window.open` across `src/` and
  `scripts/` found **only** a documentation string in `src/lib/networkTools.ts` (HTTP 101 explanation). No HTML sink, no `eval`, no `window.open`.
- **Network behaviour:** no runtime `fetch`/XHR/WebSocket/sendBeacon calls in app code; only
  `scripts/sw.template.js` fetches same-origin static files, scoped to `SCOPE_URL`, GET only.
  Dynamic tool imports were re-checked for lazy loading.
- **Storage:** only `allforone.settings.v1` and `allforone.recent.v1` (`localStorage`) plus the two
  static-file caches; no cookies, IndexedDB or file data in storage code. `pulp.*` migration still
  works (`src/lib/storage.ts`, `src/lib/recent.ts`).
- **Dependencies:** `npm audit` and `npm audit --omit=dev` both report **0 vulnerabilities** on
  Node 24.22 / npm 12.2.3.
- **Secrets:** no API keys, private keys, tokens or credentials in the repo (`git grep` scan);
  `.env`/`.env.local` are gitignored; `.env.example` has no secret.
- **Workflows:** `pages.yml` had `id-token: write`/`pages: write` at workflow level (so the build
  job inherited them); `ci.yml` had no explicit `permissions`. Both tightened in this pass.
- **Live HTTP headers** (`curl -I https://abdullah-shah-g.github.io/pulp/`): GitHub Pages sends
  `Strict-Transport-Security: max-age=31556952` and `Access-Control-Allow-Origin: *`, but **cannot**
  send `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` or a CSP
  header (`frame-ancestors` is unavailable in a `<meta>` CSP). The app's `<meta>` CSP and a new
  `<meta name="referrer">` are what protect content today.
- **Live crawler files:** `/pulp/robots.txt` and `/pulp/sitemap.xml` exist; `/pulp/llms.txt` and
  `/pulp/ads.txt` returned 404 before this pass (llms.txt is now generated; ads.txt is pending an
  AdSense publisher ID and a root-capable host — see section 3). Deep links under `/pulp/` return
  `404` from GitHub Pages yet boot the app via `404.html` + the service worker.
- **Policy gap:** `PRIVACY.md` and the in-app Privacy/Terms/About pages still said "no third-party
  script" and described 51-tool v2.2.0. Google AdSense requires explicit cookie/third-party
  disclosures and opt-out links — now rewritten (section 2).
- **Google AdSense vs CSP:** Google's AdSense CSP help article (`support.google.com/adsense/answer/16283098`)
  says domain allowlists are **not supported** and only a strict nonce-based policy is supported
  (`script-src 'nonce-…' 'unsafe-inline' 'unsafe-eval' 'strict-dynamic' https: http:; object-src 'none'; base-uri 'none'`).
  Enabling AdSense therefore **necessarily weakens** the current strict same-origin CSP and loads a
  third-party script that runs with page access (Google's script can read page content and make ad
  requests). This is the key trade-off to accept before turning ads on — see section 3.
- **ads.txt limitation on GitHub Pages project sites:** `ads.txt` must be at the origin root
  (`https://abdullah-shah-g.github.io/ads.txt`), not under `/pulp/`. This repo's `dist/ads.txt` under
  `/pulp/ads.txt` is ignored by crawlers. A **custom domain or a root user site** is needed for
  `ads.txt` to work. Google AdSense does not make `ads.txt` mandatory, but recommends it.

---

## 1. Security, privacy-by-design and loopholes

### Done in this launch pass

- [x] Tightened GitHub Actions permissions: `ci.yml` gets top-level `contents: read`;
  `pages.yml` build job gets `contents: read` + `pages: read`, deploy job gets only
  `pages: write` + `id-token: write` (`.github/workflows/ci.yml`, `.github/workflows/pages.yml`).
- [x] Added Dependabot for npm (grouped minor/patch updates) and GitHub Actions
  (`.github/dependabot.yml`).
- [x] Added vulnerability disclosure policy with scope, known GitHub Pages header limits and safe
  harbour (`SECURITY.md`, at the repo root).
- [x] Contact & support page now directs security/privacy reports to GitHub private security
  advisories (`SECURITY_URL` in `src/lib/site.ts`, `src/routes/InfoPage.tsx`) and warns not to post
  secrets/files publicly.
- [x] Added `<meta name="referrer" content="strict-origin-when-cross-origin">` to `index.html`.
- [x] Prepared HTTP security headers for a header-capable host in `docs/_headers.example`
  (`Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`,
  `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `Content-Security-Policy: frame-ancestors 'none'`).
- [x] `npm audit` clean, no sink/secret findings, CSP hash still build-verified, service worker
  precache still excludes route pages, crawler files, lazy chunks and engines.
- [x] No-JS fallback HTML is static text only (no scripts, no inline handlers, only relative links)
  and is verified by `scripts/verify-build.mjs`.

### Remaining

- [owner] Turn on **GitHub private vulnerability reporting** and **Dependabot alerts/security
  updates**: repo → Settings → Security → enable "Private vulnerability reporting" and Dependabot
  alerts/security updates, and confirm the link `https://github.com/Abdullah-Shah-G/pulp/security/advisories/new`
  works. Also enable 2FA and branch protection for `main` if you want required CI checks.
- [ ] **HTTP security headers on the live site** (blocked by hosting): GitHub Pages ignores
  `_headers`. Choose one:
  - [owner] When the custom domain is live, proxy it through **Cloudflare** (or move to Cloudflare
    Pages/Netlify) and copy `docs/_headers.example` to the host's header configuration (Cloudflare
    Pages reads `public/_headers`; a Cloudflare proxy uses Transform Rules / Workers). Keep the
    `<meta>` CSP as the main policy and add only the missing header directives; do not weaken the
    meta CSP in the no-ads build.
  - [copilot] After the custom domain exists, add a short "Security headers" verification step to
    `README.md` (`curl -sSI` check) and record the chosen host in this file.
- [ ] [copilot] Optional hardening after testing in Chrome/Firefox/Safari: add
  `require-trusted-types-for 'script'` (and a Trusted Types policy only if a bundled library needs
  it) to the production CSP in `vite.config.ts`, update `scripts/verify-build.mjs` to assert it, and
  re-run the full browser smoke. Do not add it if any tool/pdf.js breaks — document the result here.
- [x] [copilot] Added `npm audit --audit-level=high` to `.github/workflows/ci.yml` right after
  `npm ci` (verified locally: 0 vulnerabilities; fails CI on high/critical advisories so Dependabot
  fixes land promptly). Skip only if it becomes noisy/flaky.
- [owner] Confirm the repository has no Git LFS/secrets/history surprises before launch
  (`git log --stat`, check old commits for `.env`); do not rewrite history unless a real secret is
  found and rotated.
- [ ] [copilot] Optional: add `public/.well-known/security.txt` with a **root-domain-capable** host
  only (GitHub project Pages serves it under `/pulp/.well-known/`, which scanners do not check at
  the github.io root). Not a launch blocker; skip on GitHub Pages.

---

## 2. Privacy policy, terms and legal/compliance

Context from the owner: the company is just starting, has no use for user data and does not
collect/use it; the only third-party data collection comes from **Google AdSense ads**. All For One
has no accounts, no backend, no uploads and no analytics of its own.

### Done in this launch pass

- [x] Rewrote `PRIVACY.md` and the in-app Privacy page (`src/routes/InfoPage.tsx`) to:
  - keep the on-device promise and describe all tool processing in the tab;
  - disclose Google AdSense as the advertising provider, including the required Google statements:
    third-party vendors including Google use cookies to serve ads based on prior visits to this or
    other sites; Google's advertising cookies let Google and its partners serve ads based on visits
    to this and other sites;
  - give opt-outs: Google Ads Settings (`https://www.google.com/settings/ads`), `aboutads.info`,
    `youronlinechoices.eu`, browser controls and ad blockers;
  - explain EEA/UK/Switzerland consent (Google-certified CMP) and non-personalised ads;
  - link Google's "How Google uses information from sites or apps that use our services" and
    Google Privacy Policy; mention web beacons/IP addresses and the IDE cookie;
  - state honestly that Google's ad script is third-party code in the page and can access page
    content/device info as Google describes, that All For One does not send files to Google, and
    that the CSP/network rules are relaxed only when advertising is enabled;
  - update storage hosts, upgrade note, "Your choices and rights", "Children", "Changes" and
    "Contact" (private advisories for vulnerabilities).
- [x] Added an **Advertising** section to the in-app Terms page (third-party ads, no endorsement,
  cookies per Privacy, blocking ads does not affect tools). `src/content/pages.json` updated date
  bumped to **2026-12-26** and the Privacy meta description now covers Google ads/cookies.
- [x] Updated the About page wording to stop claiming "no third-party script" unconditionally and
  point to the Privacy page for AdSense cookies/opt-outs.
- [x] Updated the Privacy `Last updated` label (automatically from `pages.json`) and README's
  privacy-promise line to stop claiming "no third-party scripts" unconditionally and link to the
  advertising disclosure.
- [x] Added `SECURITY.md` and the contact-page advisory link (section 1).

### Remaining

- [owner] **Legal review before launch** (this pass is not legal advice): confirm the policy and
  terms match your jurisdiction, what company/identity details must be published (legal name,
  registered address/contact email if required) and whether a separate cookie banner/policy page
  is required. The current contact channel is the public GitHub issue tracker; add a privacy
  contact email if your lawyer/local law requires one, then update `PRIVACY.md`, the in-app Privacy
  page and `pages.json` (bump `updated`) and add the email to `README.md`/`SECURITY.md` as needed.
- [owner] Wait/confirm whether you want to register a company before launch; if so replace "small
  open-source project" wording with the legal entity name in `PRIVACY.md`, Terms, About and footer.
- [ ] [copilot] After AdSense approval + CMP setup: if Google's CMP offers a "reopen privacy
  choices" link (for example via Google's consent message API), add a footer button/link
  ("Privacy & cookie settings") that only appears when the CMP API exists (guarded by
  `typeof window !== "undefined"` and feature detection), never in the no-ads build. Do not fake a
  CMP or add a non-certified custom banner for EEA/UK/CH traffic.
- [ ] [copilot] Keep `PRIVACY.md`, the in-app Privacy/Terms pages and `README.md` in sync whenever
  ads/third parties/hosting/storage change. `pages.json.updated` must change and `PRIVACY.md`'s
  "Last updated" date must match the review date.
- [owner] Optional but recommended: add a `LICENSE`-consistent notice and confirm the MIT license
  is acceptable for a company-run site (repo currently uses MIT; see `LICENSE`).

---

## 3. Google AdSense, ads.txt and consent (CMP)

### Done in this launch pass

- [x] Researched Google's requirements and recorded them here: privacy policy content (done in
  section 2), EU user consent policy requiring a Google-certified CMP for EEA/UK/Switzerland,
  ads.txt mechanics, and Google's CSP guidance (`support.google.com/adsense/answer/16283098`).
- [x] Audited the CSP conflict and the `ads.txt` path limitation (see Audit findings). No AdSense
  code, publisher ID or ad slot has been added yet — the default build remains strict and
  third-party-free, and the live site remains ad-free until the owner supplies an ID.

### Decisions the owner must make before ad code is written

1. **Domain/host:** `ads.txt` works best at the root of a custom domain. If staying on
   `abdullah-shah-g.github.io/pulp/`, accept that `/pulp/ads.txt` is not read at the origin root
   (ads.txt is optional) or serve a root `ads.txt` from a user-site repo if you control
   `abdullah-shah-g.github.io`. Recommended: launch the no-ads site first, get the custom domain,
   then enable ads.
2. **How much CSP to trade away:** Google's documented AdSense policy is a strict nonce policy with
   `'unsafe-inline' 'unsafe-eval' 'strict-dynamic'` and no domain allowlist; on static GitHub Pages
   there is no per-response nonce server, so a static build nonce is not secret and the policy is
   materially weaker than today's. Google says allowlists are unsupported and may break without
   notice. The privacy note already says advertising requires this trade-off. Decide: accept the
   Google-documented ad policy in ad-enabled builds only (keep the no-ads build strict), or do not
   enable AdSense on this site.
3. **Where ads appear:** AdSense script runs in the page and can access page content. Preferred:
   **manual ad units only on the home and information pages**, no Auto Ads, and no ads inside
   working tool screens, so users' tool work isn't surrounded by ad UI. If Auto Ads are used,
   update this file and the Privacy page wording. Never place ads on empty/error/no-content pages
   and never encourage clicks.

### Owner-only steps (blocked on account/ID)

- [owner] Create/apply for a **Google AdSense account**, add the site (custom domain recommended),
  and get the publisher ID `ca-pub-<16 digits>`. Record it here (do not commit it as a secret if
  you treat it as private; it is public in the ad code and ads.txt).
- [owner] Verify site ownership in AdSense (site code/meta `google-adsense-account` or root
  `ads.txt`). The code task below adds the meta tag when `VITE_ADSENSE_CLIENT` is set.
- [owner] In AdSense → **Privacy & messaging**, create a **Google-certified CMP** message for
  EEA/UK/Switzerland (and a US-states/CPRA message if offered). This is required by Google's EU
  user consent policy and by the Privacy page's consent paragraph. Add the CMP configuration
  details/date here once done.
- [owner] After approval: create manual ad units on home/info pages, supply any `data-ad-slot` IDs,
  and confirm ads actually render with an ad blocker off. Check AdSense "Policy center" for issues.
- [owner] If a custom domain is in use, publish `ads.txt` at the domain root:
  `google.com, pub-<your 16 digits>, DIRECT, f08c47fec0942fa0` (only when AdSense gives you the exact
  line; keep it in sync with the AdSense account).

### Copilot task — env-gated AdSense support (only after owner supplies `VITE_ADSENSE_CLIENT` and confirms decision 2)

- [ ] [copilot] Implement AdSense behind an opt-in env var, keeping the default build byte-for-byte
  strict and ad-free:
  1. `vite.config.ts`: read `process.env.VITE_ADSENSE_CLIENT`; validate
     `/^ca-pub-\d{16}$/` or throw. Pass it to the client via `define` (e.g.
     `__ADSENSE_CLIENT__`) and, when set, inject into `index.html` `<head>`:
     `<meta name="google-adsense-account" content="ca-pub-…">` and the AdSense loader
     `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-…" crossorigin="anonymous"></script>`
     (or inject the loader from app code; choose whichever lets `verify-build.mjs` prove it is only
     present when enabled).
  2. Update the build-time CSP **only when the client is set** to the policy Google documents for
     AdSense (from `support.google.com/adsense/answer/16283098`), plus the minimal directives the
     real AdSense console requires once tested with the owner's publisher ID (expect
     `img-src`/`frame-src`/`connect-src` additions for Google ad domains; add only what testing
     proves). Keep `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` and keep the JSON-LD
     hash allowed. **Never** change the no-ads policy.
  3. `scripts/verify-build.mjs`: detect ad mode from the injected `google-adsense-account` meta.
     In no-ads mode keep every existing strict check unchanged (fail if any third-party URL or
     loosened `script-src` appears). In ads mode assert the meta tag + loader match the env client,
     the CSP contains the expected ad policy, and the privacy/ads assertions remain present.
  4. `scripts/build-seo.mjs`: when ads mode is on, write `dist/ads.txt` with
     `google.com, pub-<digits>, DIRECT, f08c47fec0942fa0` (document that it only takes effect at an
     origin root / custom domain). Do not add `ads.txt` to the sitemap or precache.
  5. Manual ad placement (if owner chose manual units): add a small `AdSlot` component/route
     surface on home/info pages only, labelled "Advertisement", not on `/tools/*` routes; hide when
     `__ADSENSE_CLIENT__` is null or the unit fails to fill; never place before the page has
     meaningful content. Never use `dangerouslySetInnerHTML`; use `<ins class="adsbygoogle"
     data-ad-client=… data-ad-slot=…>` plus `(adsbygoogle.push({}))`.
  6. Tests: unit-test client-ID parsing; run `npm run build`/`verify` in no-ads mode and with a
     fake `VITE_ADSENSE_CLIENT=ca-pub-1234567890123456` (verify passes, ad meta/loader/CSP present,
     default build has none). Then test in headless Chrome with the fake ID: tools still render,
     no console errors other than expected blocked ad network requests when offline; record evidence.
  7. Update `.env.example`, `README.md`, `AGENTS.md`, `PRIVACY.md` (only if ad behavior/wording
     changes), `src/routes/InfoPage.tsx` if needed, and this checklist. Bump `pages.json.updated`
     if policy copy changes. Never commit a real publisher ID if the owner prefers env-only config.
- [ ] [copilot] After the owner configures the CMP, verify in a real browser with EEA/UK geolocation
  (or the owner's report) that the consent message shows before personalized ad cookies and that
  the site still works if consent is rejected. Do not add a custom non-certified CMP.

---

## 4. SEO, GEO and AEO

### Done in this launch pass

- [x] **Static no-JS fallback content** inside `#root` on the home shell and all 62 tool pages +
  5 info pages (`scripts/build-seo.mjs`): real `<h1>`, description/tagline, privacy/about links,
  and a `<noscript>` note, using existing CSS classes and relative links so it works at `/` and
  `/pulp/`. React replaces it on boot. Verified by `scripts/verify-build.mjs` (content checks for
  every route; hash/shell/external-URL checks still pass).
- [x] **`dist/llms.txt`** generated alongside sitemap/robots: Markdown map with summary, key
  facts, every tool grouped by shelf with canonical URL + tagline, info pages, source/issues/privacy
  links. Verified by `verify-build.mjs` (73 links, all public URLs). Kept out of the service-worker
  precache and sitemap. Note: Google Search does not use llms.txt; it helps AI answer engines and
  agents that read Markdown. It complements the HTML + sitemap, never replaces them.
- [x] **JSON-LD freshness:** added `"inLanguage": "en"` and `"softwareVersion": "__APP_VERSION__"`
  (stamped from `package.json` by `vite.config.ts` before the CSP hash is computed) to the
  `WebApplication` block; `verify-build.mjs` asserts version `2.3.0` and the hash. `index.html` now
  declares `<meta name="referrer" content="strict-origin-when-cross-origin">`.
- [x] Confirmed existing SEO baseline: unique per-route title/description/canonical/robots,
  Open Graph + Twitter cards (1200×630 `og-image.png`), 62 + 5 static route pages, `sitemap.xml`
  (68 URLs, info-page lastmod), `robots.txt` with sitemap, PWA manifest + icons, canonical trailing
  slashes, unknown routes `noindex, follow`.
- [x] Google Search guidance check: Google's 2026 AI-features guide says no special AI markup/files
  are needed and Google Search does not use llms.txt; structured data should stay accurate and
  match visible content. FAQ rich results are limited to authoritative government/health sites, so
  FAQ schema is not a priority for these tool pages.

### Remaining

- [owner] **Google Search Console:** after the site is live (or after the custom domain is set
  up), add the property. Preferred verification with a custom domain is a **DNS TXT** record; for
  the github.io project URL use the HTML meta tag route (give Copilot the token in an env var and
  inject `<meta name="google-site-verification" content="…">` only when that env var is set, or
  paste the token into `index.html` and rebuild). Submit
  `https://<domain>/sitemap.xml` (or `https://abdullah-shah-g.github.io/pulp/sitemap.xml`), inspect
  the home page, one tool page and the Privacy page, and check Core Web Vitals / Page Indexing.
  Record the verification date here.
- [owner] **Bing Webmaster Tools:** import from Google Search Console or add the site, submit the
  sitemap. Optional: add an IndexNow key later (not required).
- [owner] After deploy, run **Rich Results Test** / **Schema Markup Validator** on the live home
  and a tool page (expect WebApplication valid), and **PageSpeed Insights / Lighthouse** mobile +
  desktop; record scores here. Automated checks cannot replace this.
- [ ] [copilot] **Per-route structured data** (optional enhancement, not a launch blocker): emit a
  per-tool JSON-LD (`WebApplication`/`SoftwareApplication` with tool name, description, URL,
  `isPartOf` the site, plus a `BreadcrumbList` Home → tool) in
  `scripts/build-seo.mjs`. Because the CSP hash is computed at Vite build time, either compute the
  per-page JSON-LD hash in `build-seo.mjs` and replace the CSP `sha256-…` token for that page's
  block, or add the route JSON-LD as a separate hash allowance; then verify each route page's
  JSON-LD parses and its hash matches the page CSP. Update `verify-build.mjs` and run the full
  suite. Keep the home JSON-LD unchanged unless intentionally migrating to `@graph` and updating
  the `verify-build.mjs` shape check.
- [ ] [copilot] **Custom-domain migration** when the owner buys/points a domain: update
  `SITE_ORIGIN`/`SITE_BASE` in `src/lib/site.ts`, `scripts/build-seo.mjs` (`SITE_ORIGIN`, `SITE_BASE`),
  `scripts/verify-build.mjs` (`SITE_URL`), `test/site.test.ts`, `index.html` (canonical/OG/Twitter
  URLs and JSON-LD `url`), `README.md`, `PRIVACY.md` hosting lines and in-app Privacy hosting text,
  `.github/workflows/pages.yml` (keep `VITE_BASE=/pulp/` only if serving at a subpath; for a root
  custom domain set `VITE_BASE=/` or remove it and build for root), add `public/CNAME` with the
  domain, and update `docs/_headers.example` if moving behind Cloudflare. Then re-run both builds +
  verify, redeploy, test the old github.io URLs redirect, add the new sitemap in Search Console,
  add the new site in AdSense, and put `ads.txt` at the new root. The repo/folder name stays `pulp`.
- [ ] [copilot] Optional AEO content polish (after launch): make each tool page's static fallback
  include 1–2 extra sentences of genuinely useful "what it does / limits" copy sourced from the
  registry (keep it identical to visible app copy, no keyword stuffing, update verify checks).
- [owner] Decide AI crawler policy: `robots.txt` currently allows all bots (`User-agent: *`,
  `Allow: /`), including AI crawlers; that is intentional for visibility. If you later want to block
  training crawlers, add explicit `Disallow` groups for those agents (and Google-Extended for
  Gemini/Vertex) in `scripts/build-seo.mjs` + update `verify-build.mjs`; do not block
  Googlebot/Bingbot if you want Search visibility.
- [owner] GitHub repo polish: set the repo **Description**, **Website** (live URL), **Topics**, and
  upload `public/og-image.png` as the GitHub **Social preview**; pin the repo on your profile
  (these are GitHub UI actions). Run after the v2.3.0 push so screenshots/README are current.
- [ ] [copilot] After the live v2.3.0 deploy, curl-check: `/pulp/`, `/pulp/robots.txt`,
  `/pulp/sitemap.xml`, `/pulp/llms.txt`, `/pulp/privacy/`, a `/pulp/tools/<slug>/` page, and a
  missing URL (expect 404 from host but app boots). For `/`-base builds, check the same without
  `/pulp/`. Record results in the release notes.

---

## 5. Pre-launch QA, performance, accessibility and operations

- [x] Unit suite, typecheck, lint, root build + verify, and `/pulp/` subpath build + verify run as
  part of this pass (see final summary output at the bottom of this file once recorded).
- [x] `/pulp/` service worker still precaches only the 23-file eager shell (budget 1.5 MB; current
  ~758 KB), keeps lazy chunks/engines in the runtime cache, excludes route pages/sitemap/robots/
  llms.txt, and still deletes legacy `pulp-*` caches.
- [x] `npm audit` (all + prod) 0 vulnerabilities; workflows least-privilege; no secrets committed.
- [ ] [owner] **Lighthouse / PageSpeed Insights** on the live site (mobile + desktop) after
  deploy; target performance/SEO/accessibility/best-practices ≥ 90 where practical (PWA checks
  pass). Save the report link/date here. Investigate any flagged contrast/meta issue with Copilot.
- [ ] [owner] **Cross-browser + real-device smoke:** Chrome/Edge desktop, Firefox, Safari macOS/iOS
  (install via Add to Home Screen), Android Chrome; check a lazy tool, offline reload after first
  use, downloads, share preview. Retest after any ads change.
- [ ] [owner] **Accessibility:** keyboard pass + a screen-reader spot check (NVDA/VoiceOver) on
  home, one image tool, one PDF tool, Privacy page; formal third-party WCAG 2.2 AA audit is optional
  and should be listed here when done. `InfoPage` Accessibility page already states the honest
  current limits.
- [~] [copilot] Out-of-repo headless smoke (`v230-smoke.mjs` in
  `Temp/opencode/pulp-check/`) was recreated on 26 Dec 2026 and **passes against the local root `dist/`**
  (see evidence). Remaining: re-run it against the live deployment after the push/Pages deploy (owner
  or Copilot with the built site served), and note that the script lives outside the repo so it is
  not committed — keep it optional and out of `npm test`.
- [x] [copilot] Added a **Rollback / release runbook** section to `README.md` (revert commit or
  re-run Pages from last good commit, cache hash/reload behaviour, ads-off rebuild, post-rollback
  live smoke and incident note).
- [ ] [owner] Decide whether to add uptime/hosting monitoring. GitHub Pages status + GitHub Actions
  failure emails may be enough for a static PWA; no analytics is intentional.
- [ ] [owner] Confirm no backend/API/DB exists to secure (true today: purely static `dist/`).

---

## 6. v2.3.0 release tasks (cross-reference with `TOOLS-TODO.md`)

The launch pass does **not** finish v2.3.0; these remain before pushing anything:

- [x] **Scope decision — v2.3.0 is closed at 62 tools.** The 7 remaining sweep items are
  **explicitly deferred to the post-launch backlog** in `TOOLS-TODO.md` (A14 border/frame, A16
  pixelate, A17 batch flip & rotate, A19 signature resize, A29 Markdown editor, A30 invoice
  generator, A31 word/char diff) because existing tools cover most of the jobs (Circle crop &
  rounded images, Image watermark, Crop & rotate, Passport photo sheet, Text diff) and they are
  not launch blockers. No counts changed (62 tools / 62 tool pages / 5 info pages / 68 sitemap URLs
  / 62 `featureList` entries). If one is built later, update all counts lockstep.
- [x] [copilot] Synced `README.md`, `AGENTS.md`, `TOOLS-TODO.md`, `LAUNCH-TODO.md` and the
  workspace pointers to the 62-tool v2.3.0 state, privacy/ads wording, `SECURITY.md`, `llms.txt`,
  static fallback, JSON-LD version and test counts; refreshed all 37 `docs/screenshots/` PNGs from
  the 62-tool build (`shots-v230.mjs` in `Temp/opencode/pulp-check/`); regenerated
  `public/og-image.png` from updated `scripts/build-og.mjs` copy (19/17/6/10/10 tools, 62 total).
- [x] [copilot] Final verification before push: ran `npm run typecheck`, `npm run lint`, `npm test`,
  root `npm run build` + `npm run verify`, `/pulp/` build + `404.html` copy + `npm run verify -- /pulp/`,
  rebuilt root and re-verified, ran the standalone headless smoke (`v230-smoke.mjs` in
  `Temp/opencode/pulp-check/`), mojibake-scanned touched docs and confirmed counts / headers
  example not in dist. Evidence recorded at the bottom.
- [ ] [owner] Enable GitHub private vulnerability reporting (see section 1), review Dependabot PRs,
  push `main` (owner/copilot with repo credentials), wait for CI + Pages, run live smoke
  (`https://abdullah-shah-g.github.io/pulp/` + a tool + Privacy + `llms.txt` + sitemap), then tag
  `v2.3.0` and create the GitHub release (release notes summarize tools, privacy/ads policy,
  security/SEO work and known limits).
- [ ] [owner] Do **not** enable AdSense before the site is live, CMP is configured and the privacy
  policy is reviewed; launch ad-free first if AdSense approval is still pending.

---

## 7. Recommended launch order

1. **Owner:** buy/point the custom domain if you are going to; otherwise launch on
   `https://abdullah-shah-g.github.io/pulp/`.
2. **Owner:** legal review decisions (company identity/contact) → update policy copy; enable
   GitHub private vulnerability reporting, Dependabot alerts, branch protection/2FA.
3. **Copilot (done locally) / Owner (push):** v2.3.0 scope is closed at 62 tools and docs/screenshots
   are synced; run the final verification if anything changed, push `main`, and verify CI + Pages.
4. **Owner:** live smoke + Lighthouse/PageSpeed + cross-browser/a11y checks; set GitHub repo
   description/homepage/topics/social preview; tag `v2.3.0` and create the release.
5. **Owner:** Search Console (verify + submit sitemap) and Bing Webmaster Tools; run Rich Results
   Test.
6. **Owner + Copilot:** apply for AdSense, configure Google's certified CMP, then implement the
   env-gated AdSense task in section 3, test with the real publisher ID, publish `ads.txt` at the
   root (custom domain), and monitor AdSense Policy Center + Search Console.
7. Re-run the checklist after every deploy; keep `[x]` only for things you actually verified.

---

## 8. Engineering audit follow-ups — 32-item production-readiness prompt (completed locally 26 Dec 2026; not pushed)

Full self-contained brief and per-phase checklist: workspace root `../TODO.md`
(section "Engineering audit — 32-item production-readiness prompt"). Copy the
non-negotiables from `AGENTS.md` / this file; **do not push/tag, enable AdSense or
tick `[owner]` items**. Baseline already run: typecheck 0, lint 0 (3 pre-existing
`FillPdfFormTool.tsx` warnings), `npm audit --audit-level=high` 0 vulnerabilities,
72 files / 814 tests passed, root build OK (precache 23 files / 775,508 B ≈ 757.3 KiB).
Re-run root `verify`, `/pulp/` build + verify and `v230-smoke.mjs` before changes
and after every change.

- [x] Phase 1 — SECURE + RELIABLE (items 14–19, 26–31): parser/limit audit
      (`src/lib/*`), cap `officeToPdf` ZIP extraction (candidate: unbounded
      `unzipSync` in `src/lib/officeToPdf.ts`), fix pending `load`-listener cleanup
      in `src/lib/pwa.ts` if confirmed, audit cancellation/cleanup
      (`toolRuntime.ts`, `usePressBench.ts`, `pdfjs.ts`, tool unmounts), risky-API
      grep, dependency/secret/workflow checks, offline tests for every fix.
- [x] Phase 2 — FAST (1–7): measure Home search (62 tools) before any debounce;
      lazy-load below-the-fold images (`loading="lazy" decoding="async"`); review
      static imagery/WebP + Brotli docs; N/A items noted (Redis/API pagination/N+1).
- [x] Phase 3 — LOOKS GOOD (8–13): loading/status feedback in `ToolRoute.tsx`,
      layout shift + responsive 320/390 px/tablet/desktop checks, empty/error
      states, reduced-motion smooth-scroll in `Home.tsx`, no fake optimistic UI.
- [x] Phase 4 — SCALABILITY/p95 (20–25, 32): document backend-only N/A items,
      measure shell/lazy chunks/load timing, no RUM/telemetry.
- [x] Validation + report: full command matrix (typecheck, lint, tests, audit, root
      build+verify, `/pulp/` build+`404.html`+verify, rebuild root, `v230-smoke.mjs`,
      mojibake scan), local conventional commits only, 7-part final report
      (32-item status table, files, measurements, security, tests, risks/owner
      items, next-phase recommendations incl. the 7 deferred sweep items).

---

## Verification evidence (this pass)

> Earlier launch-pass evidence; counts/hashes/sizes below are superseded by
> "Engineering audit verification" at the end of this file.

Recorded on 26 Dec 2026 in `pulp/`:

- `npm run typecheck` — exit 0.
- `npm run lint` — exit 0 (3 pre-existing warnings in `FillPdfFormTool.tsx`, no errors).
- `npm test` — **73 test files / 818 tests passed** (after audit tests: office archive caps + PWA cleanup).
- `npm run build` (root base `/`) — 62 tool pages, 5 info pages, sitemap 68 URLs, robots.txt,
  llms.txt, static fallback HTML; SW cache `allforone-2.3.0-<hash>`, 23 shell files / **757 KB**.
- `npm run verify` (root base `/`) — exit 0, including new llms.txt, static-fallback, referrer,
  JSON-LD `softwareVersion` checks.
- `/pulp/` subpath build + `404.html` copy + `npm run verify -- /pulp/` — exit 0; cache
  `allforone-2.3.0-dc4ef7e6b3` / runtime `allforone-runtime-2.3.0-dc4ef7e6b3`, 23 shell files /
  757 KB, 62 tool pages + 5 info pages, sitemap 68 URLs, `llms.txt` 73 links, `404.html` is a copy
  of `index.html`; workspace rebuilt for `/` afterwards (`allforone-2.3.0-0bb6d0fa2e`) and
  re-verified.
- Headless Chrome smoke against the built root `dist/` (`v230-smoke.mjs` in
  `Temp/opencode/pulp-check/`, recreated 26 Dec 2026) — **PASS**: `/`, `/tools/barcode-generator/`,
  `/tools/data-converter/`, `/tools/image-circle/`, `/privacy/` and `/contact/` each render one
  `<h1>` after React boots, replace the static `#root > article` fallback (0 left), carry the
  referrer meta and strict `script-src 'self' 'sha256-…'` CSP, with zero console/CSP/exception/
  network errors; home links **62 unique tool pages** and the footer reads `All For One v2.3.0`;
  0 px horizontal overflow at 320 px and 390 px; `robots.txt`, `sitemap.xml` (with
  `/tools/barcode-generator/`), `llms.txt` (`62 tools`), `manifest.webmanifest` and `sw.js`
  (`allforone-2.3.0-`) served with HTTP 200 and expected content.
- Earlier launch-pass headless check (`launch-smoke.mjs`, 26 Dec 2026) — PASS on the same
  fallback/CSP/referrer behaviour (superseded by `v230-smoke.mjs` above).
- `npm audit`, `npm audit --audit-level=high` and `npm audit --omit=dev` — 0 vulnerabilities.
- Live headers/status checked with `curl -I` / `curl` on 26 Dec 2026; see Audit findings.
- Docs/artifacts sync verified 26 Dec 2026: all **37** `docs/screenshots/` PNGs recaptured by
  `shots-v230.mjs` from the 62-tool production build (1440×1000 desktop, 780×1688 mobile at 390 px
  @2x); `public/og-image.png` regenerated to 1200×630 (162 KB) from the updated 62-tool
  `scripts/build-og.mjs`; mojibake scan over `README.md`, `AGENTS.md`, `TOOLS-TODO.md`,
  `LAUNCH-TODO.md`, `PRIVACY.md`, `SECURITY.md`, `scripts/build-og.mjs`, `index.html`,
  `src/content/pages.json` and `.github/workflows/ci.yml` — 0 hits; counts in README/AGENTS
  reconciled to 62 tools / 73 files / 818 tests / 62+5 pages / 68 URLs / 73 `llms.txt` links /
  23 shell files / 758 KB.

## Files added/changed in the launch pass

- Policies/docs: `PRIVACY.md` (rewritten), `SECURITY.md` (new), `LAUNCH-TODO.md` (new),
  `README.md` (privacy promise line), `TOOLS-TODO.md` (pointer), `AGENTS.md` (pointer),
  `../TODO.md` and `../AGENTS.md` (workspace pointers), `docs/_headers.example` (new).
- In-app copy/metadata: `src/routes/InfoPage.tsx` (About/Contact/Privacy/Terms),
  `src/content/pages.json` (`updated: 2026-12-26`, Privacy description), `src/lib/site.ts`
  (`SECURITY_URL`).
- SEO/build: `scripts/build-seo.mjs` (static fallback, llms.txt), `scripts/verify-build.mjs`
  (new checks), `index.html` (referrer meta, JSON-LD `inLanguage` + `softwareVersion`),
  `vite.config.ts` (version stamp before CSP hash).
- Security/CI: `.github/dependabot.yml` (new), `.github/workflows/ci.yml` (least-privilege
  permissions + `npm audit --audit-level=high`) and `.github/workflows/pages.yml` (least-privilege
  permissions).
- Docs/artifacts synced on 26 Dec 2026: `README.md` (62-tool catalog, v2.3.0/v2.2.0 screenshot
  tables, 37 refreshed PNGs, rollback/release runbook, deferred-scope note),
  `AGENTS.md`, `TOOLS-TODO.md` (scope closed at 62 tools; 7 sweep items explicitly deferred),
  `LAUNCH-TODO.md` (this file), `scripts/build-og.mjs` (62-tool shelf counts) +
  `public/og-image.png` regenerated, `docs/screenshots/*.png` (37 files), workspace
  `../AGENTS.md` / `../TODO.md` pointers updated (root is not tracked by project git).

---

## Engineering audit verification (26 Dec 2026, local `main`, not pushed)

- `npm run typecheck` — exit 0; `npm run lint` — exit 0 with **0 warnings** (pre-existing
  `FillPdfFormTool.tsx` `fields` dependencies fixed with `useMemo`).
- `npm test` — **73 test files / 818 tests passed** (new `test/pwa.test.ts` + office archive-cap
  tests in `test/officeToPdf.test.ts`).
- `npm audit --audit-level=high` and `npm audit --omit=dev --audit-level=high` — 0 vulnerabilities.
- Root `npm run build` + `npm run verify` — exit 0, cache `allforone-2.3.0-9f35dc7132`,
  runtime `allforone-runtime-2.3.0-9f35dc7132`, 23 shell files / **775,884 B = 757.7 KiB**
  (baseline 775,508 B; +376 B), entry JS 382,058 B, CSS 83,047 B; 62 tool pages + 5 info pages,
  sitemap 68 URLs, `llms.txt`, no external URLs/WASM/models, lazy chunks not precached.
- `/pulp/` build + `dist/404.html` copy + `npm run verify -- /pulp/` — exit 0, cache
  `allforone-2.3.0-514bfee100`, runtime `allforone-runtime-2.3.0-514bfee100`; root rebuilt and
  re-verified afterwards.
- `v230-smoke.mjs` — **PASS**: `/`, tool and info pages one `<h1>`, static fallback replaced,
  strict CSP + referrer meta, zero console/CSP/exception/network errors, 62 unique tool links,
  0 px home overflow at 320/390 px. `audit-overflow.mjs` — **PASS**: home and barcode tool are
  overflow-free at 320/390/768/1024/1440 px.
- `filterTools` benchmark (62 tools, 20,000 calls over 10 queries) — 721.85 ms total,
  **0.036 ms/call** average; no debounce added (it would only add input latency).
- Lazy loading: 27 `<img>` elements across 20 files now carry `loading="lazy" decoding="async"`
  (thumbnails, frame/page grids and result previews); `CompareDialog` keeps its 2 active
  comparison images eager. Blob URL revocation paths unchanged.
- CAPS: `officeToPdf` now rejects PPTX/ODP/EPUB archives over 4,096 files or 200 MB declared
  uncompressed in the fflate `filter` before extraction, with friendly copy in the tool hint/limits.
- PWA: cleanup sets `disposed`, removes the pending `window.load` listener, and guards
  `controllerchange`; covered by 3 offline tests.
- Reduced motion: `Home.tsx` `focusSearch` uses `behavior: "auto"` and zero delay when
  `prefers-reduced-motion: reduce` matches; pending focus timer is cleared on unmount.
- Mojibake scan on the five edited doc files — **0 hits**.
- Backend-only items (Redis, API pagination/N+1, Argon2id/RBAC, SQL injection, rate limiting,
  secure cookies, horizontal scaling/job queues/load balancing, circuit breakers/idempotency/API
  timeouts, OpenTelemetry, CDN/compression at app layer) are N/A for this client-only PWA; no
  backend, telemetry or analytics were added.
- Remaining risks: parsers were reviewed for caps and risky sinks but not fuzzed; CLS is not
  instrumented headlessly (no layout-affecting DOM was added); runtime cache is versioned by
  build hash and rotates on deploy; owner-only items above remain `[ ] [owner]`.
