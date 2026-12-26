import type { JSX } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ExternalLink } from "lucide-react";
import {
  INFO_PAGES_UPDATED_ISO,
  INFO_PAGES_UPDATED_LABEL,
  ISSUES_URL,
  REPO_URL,
  SECURITY_URL,
  getInfoPage,
  type InfoPageSlug,
} from "../lib/site";
import { TOOLS } from "../tools/registry";

const EXTERNAL = { target: "_blank", rel: "noreferrer" } as const;

function AboutBody() {
  return (
    <>
      <p>
        <strong className="text-paper">All For One</strong> is a free, open-source local toolbox for everyday
        file jobs. It brings {TOOLS.length} focused tools for images, PDFs, spreadsheets, text and quick utilities
        together in one place — without an upload box, a queue on someone else&apos;s server, an account or a paywall.
      </p>

      <h2>What &ldquo;local&rdquo; means here</h2>
      <p>
        Every tool reads, edits and writes files in this browser tab&apos;s memory. There is no All For One
        server, no account and no analytics, and the tool code loads no third-party scripts. In a build without
        advertising, the production Content-Security-Policy blocks every connection other than the app&apos;s own
        static files, so even a bug could not quietly phone home. The site is kept free by advertising served by
        Google AdSense, which involves Google cookies and a Google ad script — see the{" "}
        <Link to="/privacy">Privacy</Link> page for exactly what that means and how to opt out.
      </p>
      <p>
        After your first visit, the app shell and visited tools are cached on your device, so the toolbox keeps
        working offline. Files you open are never written into that cache, and closing or refreshing the tab clears
        them.
      </p>

      <h2>How it stays light</h2>
      <ul>
        <li>
          The home page is a small shell. Each tool is a separate code chunk that downloads the first time you open
          it, then stays cached for offline use.
        </li>
        <li>
          Heavy engines — the PDF renderer and worker, the spreadsheet reader and writer, the QR encoder — load only
          when a tool that needs them is opened.
        </li>
        <li>
          When you leave a tool while it is working, its active jobs are cancelled and cleaned up, and the home page
          tells you what was stopped.
        </li>
      </ul>

      <h2>Open source</h2>
      <p>
        The project is developed in the open under the MIT licence at{" "}
        <a href={REPO_URL} {...EXTERNAL}>
          github.com/Abdullah-Shah-G/pulp
        </a>
        . Issues, bug reports and tool requests are welcome on the{" "}
        <a href={`${REPO_URL}/issues`} {...EXTERNAL}>
          public issue tracker
        </a>
        . The site address still includes &ldquo;pulp&rdquo; for now because the project lives at that GitHub Pages
        URL.
      </p>

      <h2>More detail</h2>
      <ul>
        <li>
          <Link to="/privacy">Privacy</Link> — exactly what runs on your device and what is stored locally.
        </li>
        <li>
          <Link to="/terms">Terms of use</Link> — the plain-language ground rules.
        </li>
        <li>
          <Link to="/accessibility">Accessibility</Link> — what we support and where we still have work to do.
        </li>
        <li>
          <Link to="/contact">Contact &amp; support</Link> — how to report a problem.
        </li>
      </ul>

      <div className="mt-7 flex flex-wrap gap-3">
        <Link to="/" className="btn btn-primary">
          Browse the {TOOLS.length} tools
          <ArrowRight size={15} strokeWidth={2.3} aria-hidden="true" />
        </Link>
        <Link to="/contact" className="btn btn-secondary">
          Contact &amp; support
        </Link>
      </div>
    </>
  );
}

function ContactBody() {
  return (
    <>
      <p>
        All For One has no contact form, mailbox or help desk because there is no backend. Support happens in
        the open on the project&apos;s public GitHub issue tracker.
      </p>

      <div className="mt-5 flex flex-wrap gap-3">
        <a href={ISSUES_URL} {...EXTERNAL} className="btn btn-primary not-prose">
          Open a GitHub issue
          <ExternalLink size={15} strokeWidth={2.3} aria-hidden="true" />
        </a>
        <a href={REPO_URL} {...EXTERNAL} className="btn btn-secondary not-prose">
          View the source
        </a>
      </div>

      <h2>Reporting a bug</h2>
      <p>A useful issue usually includes:</p>
      <ul>
        <li>the tool name and what you were trying to do;</li>
        <li>your browser, operating system and device type (desktop or phone);</li>
        <li>the steps that led to the problem, what you expected and what happened instead;</li>
        <li>any error message shown on the page or in the browser console.</li>
      </ul>
      <p>
        Please do not attach private documents, photos or personal data to a public issue. A description of the file
        type, approximate size and page count is usually enough to reproduce a problem.
      </p>

      <h2>Requesting a tool or a change</h2>
      <p>
        Describe the job you want to do, the input and output formats, and roughly how large the files are. That
        makes it much easier to judge whether it can run honestly and entirely on a device.
      </p>

      <h2>Privacy and security reports</h2>
      <p>
        If you think you have found a way for data to leave the tab, for stored data to leak or for the on-device
        promise to be bypassed, please report it privately through GitHub&apos;s security advisories rather than a
        public issue. Never include personal files, passwords, API keys or other secrets in a report.
      </p>
      <div className="mt-4">
        <a href={SECURITY_URL} {...EXTERNAL} className="btn btn-primary not-prose">
          Report a vulnerability privately
          <ExternalLink size={15} strokeWidth={2.3} aria-hidden="true" />
        </a>
      </div>
      <p>
        If private reporting is not available on the repository, open a minimal public issue asking for a private
        channel without including any sensitive details. Non-sensitive bugs and tool requests can use the public
        issue tracker as usual.
      </p>

      <h2>What to expect</h2>
      <p>
        All For One is a small open-source project, so replies are best-effort and there is no service-level
        promise. Support cannot recover files: nothing is uploaded and nothing survives a tab reload, so there is no
        copy to restore.
      </p>
      <p>
        Feedback about accessibility is especially welcome — see the <Link to="/accessibility">Accessibility</Link>{" "}
        page for what is already in place.
      </p>
    </>
  );
}

function PrivacyBody() {
  return (
    <>
      <p>
        <strong className="text-paper">All For One processes your files on your device. Nothing is uploaded.</strong>{" "}
        It is a client-only web toolbox ({TOOLS.length} tools, installable as a PWA) with no All For One server, no
        account and no analytics. The tool code loads no third-party scripts. To keep the site free, All For One
        displays advertising served by Google AdSense and its partners; that involves third-party cookies and a
        Google ad script, explained under{" "}
        <a href="#cookies-and-advertising" className="underline decoration-rule underline-offset-4 transition hover:text-paper">
          Cookies and advertising
        </a>{" "}
        below.
      </p>

      <h2>What happens to your files</h2>
      <ul>
        <li>
          <strong className="text-paper">Everything is read and processed in memory in this browser tab.</strong>{" "}
          Photos are decoded by the browser and drawn on canvas; PDFs are read with pdf.js and written with pdf-lib;
          spreadsheets are parsed and generated in the tab; text, JSON, encodings, hashes, QR codes, passwords, units,
          timestamps and colours are computed in JavaScript with Web Crypto or bundled libraries. Results exist only
          as in-memory blobs and object URLs until you save them through your browser&apos;s normal download flow.
        </li>
        <li>
          <strong className="text-paper">All For One&apos;s tool code sends no file data over a network.</strong> The
          tools contain no upload code and make no runtime requests to any external origin. The only fetch handler is
          the service worker, and it only answers same-origin requests for All For One&apos;s own static files. Tools
          load their code lazily from the same origin when you first open them. When advertising is enabled,
          Google&apos;s ad script loads from Google&apos;s domains and makes its own advertising requests (see{" "}
          <a href="#cookies-and-advertising" className="underline decoration-rule underline-offset-4 transition hover:text-paper">
            Cookies and advertising
          </a>
          ); the toolbox does not send your files with them.
        </li>
        <li>
          <strong className="text-paper">A strict Content-Security-Policy limits what can run.</strong> In a build
          without advertising, the production build ships a policy that allows only same-origin connections:{" "}
          <code>default-src &apos;self&apos;</code>, <code>script-src &apos;self&apos;</code> (plus a hash for the
          static JSON-LD metadata block), <code>style-src &apos;self&apos; &apos;unsafe-inline&apos;</code>,{" "}
          <code>img-src &apos;self&apos; blob: data:</code>, <code>font-src &apos;self&apos;</code>,{" "}
          <code>worker-src &apos;self&apos; blob:</code>, <code>connect-src &apos;self&apos;</code>,{" "}
          <code>manifest-src &apos;self&apos;</code>, <code>object-src &apos;none&apos;</code>,{" "}
          <code>base-uri &apos;self&apos;</code> and <code>form-action &apos;self&apos;</code>. There is no CDN, no
          remote font and no remote worker. When advertising is enabled, the policy has to allow Google&apos;s ad
          script and ad requests as well; that trade-off is described below, and every tool still processes its
          files locally.
        </li>
        <li>
          <strong className="text-paper">Files are gone when you close or refresh the tab.</strong> Opening a tool,
          dropping a file or running a conversion never writes your file into storage. Saving a result writes a file
          to the download folder you configured in your browser.
        </li>
        <li>
          <strong className="text-paper">The &ldquo;returning home&rdquo; cleanup is local.</strong> When you leave a
          tool while it is working, All For One stops that work in the tab and closes its pdf.js worker and
          documents; nothing is transmitted.
        </li>
        <li>
          Re-encoding images strips metadata such as EXIF GPS coordinates (orientation is applied to the pixels
          first). Hashing files reads them locally.
        </li>
      </ul>

      <h2>What is stored on your device</h2>
      <div className="mt-4 overflow-x-auto">
        <table className="prose-table">
          <thead>
            <tr>
              <th scope="col">Stored thing</th>
              <th scope="col">Where</th>
              <th scope="col">What it is</th>
              <th scope="col">How to remove it</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <code>allforone.settings.v1</code>
              </td>
              <td>localStorage</td>
              <td>
                Your image-press settings: output format, longest edge, quality/target mode, quality and target KB. No
                file data.
              </td>
              <td>Clear site data in your browser, or use a private window.</td>
            </tr>
            <tr>
              <td>
                <code>allforone.recent.v1</code>
              </td>
              <td>localStorage</td>
              <td>The slugs of up to six tools you opened recently, so the home page can show &ldquo;Recently used&rdquo;. No file data.</td>
              <td>Clear site data.</td>
            </tr>
            <tr>
              <td>
                <code>allforone-&lt;version&gt;-&lt;hash&gt;</code>
              </td>
              <td>Cache Storage (service worker)</td>
              <td>
                The eager app shell — HTML, entry JS, CSS, bundled fonts, icons and manifest — so the toolbox opens
                offline. <strong className="text-paper">No user files are ever written to this cache.</strong>
              </td>
              <td>Clear site data; old caches are deleted automatically when a new version activates.</td>
            </tr>
            <tr>
              <td>
                <code>allforone-runtime-&lt;version&gt;-&lt;hash&gt;</code>
              </td>
              <td>Cache Storage (service worker)</td>
              <td>
                Tool code chunks, libraries and the pdf.js worker fetched the first time you open a tool, so visited
                tools keep working offline. Contains only All For One&apos;s own static assets — never your
                files.
              </td>
              <td>Clear site data; old caches are deleted automatically when a new version activates.</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        Upgrading from the earlier Pulp-branded release is handled automatically. The old{" "}
        <code>pulp.settings.v1</code> and <code>pulp.recent.v1</code> keys are read once, copied to the new keys and
        removed; old <code>pulp-*</code> caches are deleted when the new service worker activates. Those legacy names
        are the only reason the old brand still appears in the code.
      </p>

      <h2>Permissions and inputs</h2>
      <p>
        All For One requests no camera, microphone, location, notification or clipboard-read permission. Pasting
        into the image press uses the browser&apos;s normal paste event when you press Ctrl/⌘ V. The password generator
        uses Web Crypto&apos;s secure random source locally; it does not check breach databases because that would
        require a network call, so it shows an entropy estimate instead.
      </p>

      <h2 id="cookies-and-advertising">Cookies and advertising (Google AdSense)</h2>
      <p>
        All For One is free. To keep it free, the public site displays advertising served by Google AdSense and its
        partners. This section is the advertising disclosure required by Google and applies when ads are shown.
      </p>
      <ul>
        <li>
          Third-party vendors, including Google, use cookies to serve ads based on your prior visits to this website
          or other websites.
        </li>
        <li>
          Google&apos;s use of advertising cookies enables it and its partners to serve ads to you based on your
          visit to this site and/or other sites on the Internet. Those partners may use cookies, web beacons, IP
          addresses and other identifiers for ad delivery, measurement and fraud prevention.
        </li>
        <li>
          You can opt out of personalised advertising by visiting{" "}
          <a href="https://www.google.com/settings/ads" {...EXTERNAL}>
            Google Ads Settings
          </a>
          . You can also opt out of some third-party vendors&apos; use of cookies for personalised advertising at{" "}
          <a href="https://www.aboutads.info/choices/" {...EXTERNAL}>
            aboutads.info
          </a>{" "}
          or, in Europe, at{" "}
          <a href="https://www.youronlinechoices.eu/" {...EXTERNAL}>
            youronlinechoices.eu
          </a>
          .
        </li>
        <li>
          In the European Economic Area, the United Kingdom and Switzerland, a Google-certified consent management
          platform asks for your consent before personalised ad cookies are used, and you can change your choice
          there or in Google Ads Settings. Where required, non-personalised ads may still be shown without
          personalised advertising cookies.
        </li>
        <li>
          Google explains how it uses data on partner sites at{" "}
          <a href="https://policies.google.com/technologies/partner-sites" {...EXTERNAL}>
            How Google uses information from sites or apps that use our services
          </a>{" "}
          and in the{" "}
          <a href="https://policies.google.com/privacy" {...EXTERNAL}>
            Google Privacy Policy
          </a>
          . Google&apos;s ad cookies (for example the IDE cookie) are set and read by Google&apos;s code, not by
          All For One&apos;s storage helpers.
        </li>
      </ul>
      <p>
        <strong className="text-paper">What this does not change:</strong> All For One has no account, no upload box
        and no analytics of its own. We do not receive, store or sell your files, and your files are not sent to
        Google by the toolbox. Because Google&apos;s ad script is third-party code running in the page, it can access
        page content and device or connection information as described in Google&apos;s policies. If you do not want
        any third-party ad code to run, use an ad blocker or a browser setting that blocks third-party scripts; the
        tools continue to work.
      </p>

      <h2>What is sent over the network</h2>
      <p>
        All For One&apos;s tool code sends nothing over the network at runtime. Once loaded, the tools make no external
        requests: fonts are bundled, there is no analytics or error reporting, no third-party API is called and every
        file is processed locally. The only other traffic comes from the site host and, when advertising is enabled,
        Google&apos;s ad code:
      </p>
      <ul>
        <li>
          <strong className="text-paper">Advertising (when enabled).</strong> Google&apos;s ad script and ad requests
          load from Google&apos;s domains (for example <code>pagead2.googlesyndication.com</code> and Google
          ad-serving domains) and may set or read cookies as described above. Those requests are for advertising;
          the toolbox does not send your files with them.
        </li>
        <li>
          <strong className="text-paper">Hosting.</strong> The site at{" "}
          <a href="https://abdullah-shah-g.github.io/pulp/" {...EXTERNAL}>
            abdullah-shah-g.github.io/pulp/
          </a>{" "}
          is served by GitHub Pages. When you are online, GitHub receives the usual request details (IP address, user
          agent) for any website, including when All For One fetches its own shell or a lazily loaded tool chunk.
          That is the host, not All For One code; self-host the <code>dist/</code> folder if you do not want to
          use GitHub Pages.
        </li>
        <li>
          <strong className="text-paper">Outbound links.</strong> The footer, this page and the contact page link to
          GitHub (source repository, issue tracker and this document). They are ordinary links and only contact
          GitHub if you click them.
        </li>
      </ul>

      <h2>How to verify</h2>
      <ol>
        <li>
          Open DevTools → <strong className="text-paper">Network</strong>, turn on <em>Preserve log</em> (and disable
          the cache), then use one or two tools. For the tools themselves, only same-origin requests for All For
          One&apos;s own static files appear; file contents never do. If advertising is enabled, Google&apos;s ad
          requests appear separately and can be filtered out or blocked without affecting the tools.
        </li>
        <li>
          Go to DevTools → <strong className="text-paper">Application</strong> → <strong className="text-paper">Local Storage</strong>{" "}
          and <strong className="text-paper">Cache Storage</strong>: you will see only the two small preference keys
          and the app&apos;s own static files in the two caches.
        </li>
        <li>
          Turn off your network (or stop the local server entirely) after visiting a tool once: the home page, the
          visited tool and its engine still work; an unvisited tool explains that it isn&apos;t on this device yet.
        </li>
        <li>
          Read the code: the service worker template is <code>scripts/sw.template.js</code>, the build-time CSP is in{" "}
          <code>vite.config.ts</code>, the tool registry with every lazy <code>import()</code> is{" "}
          <code>src/tools/registry.ts</code>, and the run-cancellation cleanup is <code>src/lib/toolRuntime.ts</code>.
        </li>
      </ol>

      <p>
        Questions about this note are welcome on the <Link to="/contact">Contact &amp; support</Link> page.
      </p>
    </>
  );
}

function TermsBody() {
  return (
    <>
      <p>
        These are plain-language terms for using All For One (the &ldquo;toolbox&rdquo;). By opening the site or
        using a tool, you agree to them. If you do not agree, please do not use the site.
      </p>

      <h2>Free and open source</h2>
      <p>
        All For One is free to use and its source code is released under the{" "}
        <a href={`${REPO_URL}/blob/main/LICENSE`} {...EXTERNAL}>
          MIT licence
        </a>
        . You may self-host, inspect, fork and modify the code under that licence. The hosting of the public site is
        provided by GitHub Pages under GitHub&apos;s own terms.
      </p>

      <h2>Your files stay yours</h2>
      <p>
        Tools process your files in your browser and never upload them to us or anyone else. We never receive, store
        or claim any rights in the files you open or the results you download. You are responsible for having the
        right to process the files you choose and for checking results before relying on them.
      </p>

      <h2>Advertising</h2>
      <p>
        The public site is supported by advertising served by Google AdSense and other third-party vendors. Ads are
        selected and served by those third parties, not by All For One; we do not endorse advertised products or
        control ad content, and ads are not part of the toolbox. Third-party ad code may use cookies, web beacons and
        similar technologies as described in the <Link to="/privacy">Privacy</Link> page, including how to opt out of
        personalised advertising. Blocking ads does not affect the tools&apos; core features.
      </p>

      <h2>Acceptable use</h2>
      <ul>
        <li>Do not use the toolbox to break the law or to infringe other people&apos;s rights.</li>
        <li>
          Do not attempt to use it to harm the hosted service or other visitors — for example by flooding the host,
          publishing malicious modified builds under the public address, or automating requests against it in a way
          that abuses GitHub Pages.
        </li>
        <li>Respect the licenses of the open-source libraries the project depends on.</li>
      </ul>

      <h2>Provided &ldquo;as is&rdquo;</h2>
      <p>
        The toolbox is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis, without warranties of
        any kind, express or implied, including fitness for a particular purpose. Conversion quality, file-format
        support and browser behaviour vary. Some tools are deliberately labelled as approximate or beta — check the
        preview and the output before you rely on a result, and keep your original files.
      </p>

      <h2>Limitation of liability</h2>
      <p>
        To the fullest extent permitted by law, the maintainers are not liable for any indirect or consequential loss,
        or for loss of data, files, profits or business, arising from your use of the toolbox. Because files are never
        uploaded, there is no copy of your files that we can restore. Nothing in these terms limits rights you have
        under law that cannot be waived.
      </p>

      <h2>No service-level promise</h2>
      <p>
        The public site is a small open-source project. Tools, limits, branding and these pages may change or be
        withdrawn at any time, and the site may be unavailable. The offline mode means a previously visited copy can
        keep working on your device even if the hosted site changes.
      </p>

      <h2>Changes to these terms</h2>
      <p>
        When these terms change, the &ldquo;last updated&rdquo; date on this page changes too. Continuing to use the
        site after an update means you accept the revised terms.
      </p>

      <h2>Contact</h2>
      <p>
        Questions about these terms can be raised through the <Link to="/contact">Contact &amp; support</Link> page.
        For what happens to data, see the <Link to="/privacy">Privacy</Link> page.
      </p>
    </>
  );
}

function AccessibilityBody() {
  return (
    <>
      <p>
        All For One is meant to be usable by as many people as possible, including keyboard, screen reader,
        low-vision and motion-sensitive visitors. We aim to follow the{" "}
        <a href="https://www.w3.org/TR/WCAG22/" {...EXTERNAL}>
          Web Content Accessibility Guidelines (WCAG) 2.2, Level AA
        </a>
        , and this page is updated as the app changes.
      </p>
      <div className="callout">
        <strong className="text-paper">Honest status:</strong> the toolbox has not yet had a formal third-party
        accessibility audit, and some visual editing tools still rely on pointer gestures. The list below is what is
        implemented today and what we know needs work.
      </div>

      <h2>What is built in</h2>
      <ul>
        <li>
          <strong className="text-paper">Structure and landmarks.</strong> Each page has one main heading, a header,
          the main content region, a footer and labelled navigation. A &ldquo;Skip to main content&rdquo; link
          appears on the first Tab press.
        </li>
        <li>
          <strong className="text-paper">Keyboard operation.</strong> Links, buttons, form fields, dialogs and
          custom controls use native elements where possible, with a visible focus ring. The home page search focuses
          with the <code>/</code> key, filters are buttons with pressed states, and dialogs close with Escape.
        </li>
        <li>
          <strong className="text-paper">Labels and instructions.</strong> Inputs have programmatic labels, icon-only
          buttons have accessible names, and limits are written out in plain words before work starts.
        </li>
        <li>
          <strong className="text-paper">Colour and contrast.</strong> The dark theme uses paper-coloured text on an
          ink background, with labels and status text that do not rely on colour alone (for example, compression
          growth is shown as text as well as an amber tag). The colour converter includes a WCAG contrast checker.
        </li>
        <li>
          <strong className="text-paper">Motion.</strong> The decorative press animation is disabled when your system
          asks for reduced motion; hover movement is removed too.
        </li>
        <li>
          <strong className="text-paper">Reflow and zoom.</strong> Pages are responsive down to narrow phone widths and
          remain usable when zoomed; content does not require horizontal scrolling except wide data tables, which
          scroll inside their own container.
        </li>
        <li>
          <strong className="text-paper">No time limits or accounts.</strong> Tools do not log you out or expire work,
          and nothing depends on remembering a password or solving a puzzle.
        </li>
      </ul>

      <h2>Known limitations</h2>
      <ul>
        <li>
          <strong className="text-paper">Visual editing surfaces.</strong> Cropping, drawing or adjusting a region on
          a photo, and reordering pages by dragging thumbnails, are primarily pointer-driven. Related actions such as
          rotating, removing, flipping and choosing presets are available as buttons, but not every drag gesture has a
          keyboard equivalent yet.
        </li>
        <li>
          <strong className="text-paper">Canvas results are pixels.</strong> Previews inside image and PDF tools are
          rendered on canvas, so screen readers cannot describe the image content itself; the controls, dimensions
          and download buttons around them are labelled.
        </li>
        <li>
          <strong className="text-paper">Downloads and announcements.</strong> Finished files are saved through your
          browser&apos;s normal download flow. Screen reader announcement of downloads depends on your browser, and
          generated previews are not described in full prose.
        </li>
        <li>
          <strong className="text-paper">Screen reader coverage.</strong> The interface is tested mainly with current
          Chrome and keyboard navigation; combinations of other browsers and assistive technology are not yet
          systematically tested.
        </li>
      </ul>

      <h2>Feedback and adjustments</h2>
      <p>
        If something blocks you or is hard to use, please tell us through the{" "}
        <Link to="/contact">Contact &amp; support</Link> page. Include the tool, your browser and assistive technology,
        and what you expected to happen. Accessibility fixes are treated as bugs, not feature requests.
      </p>
    </>
  );
}

const BODIES: Record<InfoPageSlug, () => JSX.Element> = {
  about: AboutBody,
  contact: ContactBody,
  privacy: PrivacyBody,
  terms: TermsBody,
  accessibility: AccessibilityBody,
};

export default function InfoPage({ slug }: { slug: InfoPageSlug }) {
  const meta = getInfoPage(slug);
  const Body = BODIES[slug];
  return (
    <article className="mx-auto max-w-[1400px] px-5 pb-8 pt-10 md:px-8 md:pt-14">
      <div className="max-w-3xl">
        <p className="eyebrow flex items-center gap-3">
          <span aria-hidden="true" className="h-px w-8 bg-flame" />
          All For One · information
        </p>
        <h1 className="mt-5 font-display text-[clamp(2.4rem,5vw,4rem)] font-extrabold leading-[0.95] tracking-[-0.045em] text-paper">
          {meta?.title ?? "Information"}
        </h1>
        <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.14em] text-mute">
          Last updated{" "}
          <time dateTime={INFO_PAGES_UPDATED_ISO}>{INFO_PAGES_UPDATED_LABEL}</time>
        </p>
        <div className="info-prose panel mt-8 p-5 sm:p-8">
          <Body />
        </div>
      </div>
    </article>
  );
}
