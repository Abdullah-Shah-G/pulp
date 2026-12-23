import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { copyText } from "../lib/files";

interface CopyButtonProps {
  text: string;
  label?: string;
  className?: string;
}

/** Copy-to-clipboard button with a short "Copied" confirmation. */
export default function CopyButton({ text, label = "Copy", className = "btn btn-secondary" }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const handleClick = async () => {
    const ok = await copyText(text);
    if (!ok) return;
    setCopied(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <button type="button" className={className} onClick={() => void handleClick()} disabled={!text}>
      {copied ? (
        <Check size={15} strokeWidth={2.4} aria-hidden="true" />
      ) : (
        <Copy size={14} strokeWidth={2.2} aria-hidden="true" />
      )}
      {copied ? "Copied" : label}
    </button>
  );
}
