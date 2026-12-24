import { Link } from "react-router-dom";
import { Lock } from "lucide-react";
import { INFO_PAGES, REPO_URL } from "../lib/site";

const linkClass = "underline decoration-rule underline-offset-4 transition hover:text-paper";

export default function Footer() {
  return (
    <footer className="mt-16 border-t border-rule-soft">
      <div className="mx-auto flex max-w-[1400px] flex-col gap-3 px-5 py-6 font-mono text-[11px] leading-relaxed text-mute md:px-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-start gap-2 sm:items-center">
            <Lock size={12} className="mt-0.5 shrink-0 sm:mt-0" aria-hidden="true" />
            <span>
              All For One Tool v{__APP_VERSION__} · files are processed on this device and never uploaded.
            </span>
          </p>
          <nav aria-label="Site information" className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {INFO_PAGES.map((page) => (
              <Link key={page.slug} className={linkClass} to={`/${page.slug}`}>
                {page.navLabel}
              </Link>
            ))}
            <a className={linkClass} href={REPO_URL} target="_blank" rel="noreferrer">
              Source
            </a>
          </nav>
        </div>
      </div>
    </footer>
  );
}
