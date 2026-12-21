import { Lock } from "lucide-react";

const REPO_URL = "https://github.com/Abdullah-Shah-G/pulp";

export default function Footer() {
  return (
    <footer className="mt-16 border-t border-rule-soft">
      <div className="mx-auto flex max-w-[1400px] flex-col gap-2 px-5 py-6 font-mono text-[11px] leading-relaxed text-mute sm:flex-row sm:items-center sm:justify-between md:px-8">
        <p className="flex items-start gap-2 sm:items-center">
          <Lock size={12} className="mt-0.5 shrink-0 sm:mt-0" aria-hidden="true" />
          <span>
            Pulp v{__APP_VERSION__} · photos are processed on this device and never uploaded.
          </span>
        </p>
        <p className="flex items-center gap-3">
          <a
            className="underline decoration-rule underline-offset-4 transition hover:text-paper"
            href={`${REPO_URL}/blob/main/PRIVACY.md`}
            target="_blank"
            rel="noreferrer"
          >
            Privacy
          </a>
          <span aria-hidden="true" className="text-rule">
            /
          </span>
          <a
            className="underline decoration-rule underline-offset-4 transition hover:text-paper"
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
          >
            Source
          </a>
        </p>
      </div>
    </footer>
  );
}
