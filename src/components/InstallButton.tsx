import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

type NavigatorWithStandalone = Navigator & { standalone?: boolean };

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const media = window.matchMedia("(display-mode: standalone)").matches;
  return media || (navigator as NavigatorWithStandalone).standalone === true;
}

export default function InstallButton() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [standalone, setStandalone] = useState(isStandalone);
  const [helpOpen, setHelpOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const media = window.matchMedia("(display-mode: standalone)");
    const sync = () => setStandalone(isStandalone());
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setPromptEvent(null);
      setStandalone(true);
    };
    media.addEventListener("change", sync);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      media.removeEventListener("change", sync);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    if (!helpOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setHelpOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHelpOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [helpOpen]);

  if (standalone) return null;

  const handleClick = async () => {
    if (!promptEvent) {
      setHelpOpen((open) => !open);
      return;
    }
    await promptEvent.prompt();
    await promptEvent.userChoice.catch(() => undefined);
    setPromptEvent(null);
    setHelpOpen(false);
  };

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        className="btn btn-ghost px-2 sm:px-3"
        onClick={handleClick}
        aria-expanded={helpOpen}
        aria-haspopup={promptEvent ? "dialog" : "true"}
      >
        <Download size={14} strokeWidth={2.4} className="hidden sm:block" aria-hidden="true" />
        Install
      </button>

      {helpOpen && (
        <div
          role="dialog"
          aria-label="How to install All For One Tool"
          className="panel absolute right-0 top-[calc(100%+10px)] z-50 w-[min(20rem,calc(100vw-2rem))] p-4 text-[13px] leading-relaxed text-paper-dim shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)]"
        >
          <p className="font-display text-[17px] font-bold tracking-[-0.02em] text-paper">Install All For One Tool</p>
          <p className="mt-1 text-mute">It lives in its own window and works without a connection.</p>
          <ul className="mt-3 space-y-2.5">
            <li>
              <span className="font-medium text-paper">Chrome / Edge:</span> click the install icon in the
              address bar, or open the browser menu and choose <em>Install page as app</em>.
            </li>
            <li>
              <span className="font-medium text-paper">iPhone / iPad:</span> Share → <em>Add to Home Screen</em>.
            </li>
            <li>
              <span className="font-medium text-paper">Firefox desktop:</span> no install prompt yet — All For One
              Tool still runs offline in a tab.
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}
