import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  Eye,
  EyeOff,
  FileCode2,
  ImageDown,
  Link2,
  LoaderCircle,
  QrCode,
  Type,
  Wifi,
} from "lucide-react";
import Notice from "../../components/Notice";
import ToolFrame from "../../components/ToolFrame";
import { parseDataUrl } from "../../lib/encoding";
import { downloadBytes, downloadText } from "../../lib/files";
import { contrastRatio, hexToRgb, normaliseHex, relativeLuminance } from "../../lib/color";
import { buildQrPayload, type QrKind, type WifiSecurity } from "../../lib/qrPayloads";
import { isRunCancelled, startToolRun, type ToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("qr-code")!;

type Level = "L" | "M" | "Q" | "H";

const LEVELS: Array<{ value: Level; label: string; note: string }> = [
  { value: "L", label: "L", note: "7% recovery · densest pattern" },
  { value: "M", label: "M", note: "15% recovery · good default" },
  { value: "Q", label: "Q", note: "25% recovery · sticker-friendly" },
  { value: "H", label: "H", note: "30% recovery · logo-proof, largest" },
];

const SIZES = [256, 512, 1024];

const PRESETS: Array<{ label: string; fg: string; bg: string }> = [
  { label: "Ink on paper", fg: "#0c100f", bg: "#f4f1e6" },
  { label: "Black on white", fg: "#000000", bg: "#ffffff" },
  { label: "Paper on ink", fg: "#f4f1e6", bg: "#0c100f" },
  { label: "Flame on paper", fg: "#ff5a36", bg: "#f4f1e6" },
];

interface Preview {
  png: string;
  svg: string;
}

export default function QrTool() {
  const [kind, setKind] = useState<QrKind>("link");
  const [text, setText] = useState("");
  const [link, setLink] = useState("");
  const [ssid, setSsid] = useState("");
  const [password, setPassword] = useState("");
  const [security, setSecurity] = useState<WifiSecurity>("WPA");
  const [hidden, setHidden] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [level, setLevel] = useState<Level>("M");
  const [margin, setMargin] = useState(4);
  const [size, setSize] = useState(512);
  const [fgInput, setFgInput] = useState("#0c100f");
  const [bgInput, setBgInput] = useState("#f4f1e6");
  const [result, setResult] = useState<{ key: string; png: string; svg: string; error: string | null } | null>(null);
  const renderRunRef = useRef<ToolRun | null>(null);

  const payload = useMemo(
    () => buildQrPayload({ kind, text, link, wifi: { ssid, password, security, hidden } }),
    [hidden, kind, link, password, security, ssid, text],
  );
  const deferredPayload = useDeferredValue(payload);

  const fg = normaliseHex(fgInput);
  const bg = normaliseHex(bgInput);
  const fgValid = fg !== null;
  const bgValid = bg !== null;
  const dark = fg ?? "#0c100f";
  const light = bg ?? "#f4f1e6";

  // Everything that changes the rendered image is folded into a key, so a
  // result is only shown while it still matches the controls on screen.
  const renderKey =
    deferredPayload.length === 0
      ? ""
      : `${deferredPayload}|${level}|${margin}|${size}|${dark}|${light}`;

  useEffect(() => {
    // A new key supersedes any earlier render; leaving the tool (unmount) is
    // handled by the route runtime, which cancels the active run.
    renderRunRef.current?.finish();
    renderRunRef.current = null;
    if (renderKey === "") return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const run = startToolRun(meta.slug, "rendering the QR code");
      renderRunRef.current = run;
      void (async () => {
        try {
          const { default: QRCode } = await import("qrcode");
          run.guard();
          if (cancelled) return;
          const options = {
            errorCorrectionLevel: level,
            margin,
            width: size,
            color: { dark: `${dark}ff`, light: `${light}ff` },
          };
          const [png, svg] = await Promise.all([
            QRCode.toDataURL(deferredPayload, { ...options, type: "image/png" }),
            QRCode.toString(deferredPayload, { ...options, type: "svg" }),
          ]);
          run.guard();
          if (cancelled) return;
          setResult({ key: renderKey, png, svg, error: null });
        } catch (caught) {
          if (cancelled || isRunCancelled(caught) || run.cancelled) return;
          const message = caught instanceof Error ? caught.message : "";
          setResult({
            key: renderKey,
            png: "",
            svg: "",
            error: /too (?:big|long|large)|amount of data/i.test(message)
              ? `That's too much data for one QR code at level ${level}. Shorten the content, or drop the error correction to L.`
              : "Couldn't build that QR code. Try shortening the content.",
          });
        } finally {
          if (renderRunRef.current === run) renderRunRef.current = null;
          run.finish();
        }
      })();
    }, 110);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [dark, deferredPayload, level, light, margin, renderKey, size]);

  const current = result !== null && result.key === renderKey ? result : null;
  const preview: Preview | null = current && current.png.length > 0 ? { png: current.png, svg: current.svg } : null;
  const qrError = current?.error ?? null;
  const rendering = renderKey !== "" && current === null;
  const stale = payload !== deferredPayload;

  const darkRgb = hexToRgb(dark);
  const lightRgb = hexToRgb(light);
  const contrast = darkRgb && lightRgb ? contrastRatio(darkRgb, lightRgb) : 0;
  const inverted = darkRgb !== null && lightRgb !== null && relativeLuminance(darkRgb) > relativeLuminance(lightRgb);
  const safeForScan = contrast >= 4.5 && !inverted;
  const payloadBytes = new Blob([payload]).size;

  const downloadPng = () => {
    if (!preview) return;
    const parsed = parseDataUrl(preview.png);
    if (!parsed) return;
    downloadBytes(parsed.bytes, `allforone-qr-${kind}.png`, "image/png");
  };

  const downloadSvg = () => {
    if (!preview) return;
    downloadText(preview.svg, `allforone-qr-${kind}.svg`, "image/svg+xml");
  };

  const kindButtons: Array<{ value: QrKind; label: string; icon: typeof Type }> = [
    { value: "text", label: "Text", icon: Type },
    { value: "link", label: "Link", icon: Link2 },
    { value: "wifi", label: "Wi-Fi", icon: Wifi },
  ];

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(300px,0.95fr)]">
        <div className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="QR content">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="field-label">What should the code say?</p>
                <div className="seg mt-2 grid-cols-3" role="group" aria-label="QR content type">
                  {kindButtons.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        className="seg-btn"
                        aria-pressed={kind === item.value}
                        onClick={() => setKind(item.value)}
                      >
                        <Icon size={13} aria-hidden="true" />
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {kind === "text" && (
              <div className="mt-4">
                <label htmlFor="qr-text" className="field-label block">
                  Text
                </label>
                <textarea
                  id="qr-text"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder="Any text: a note, a code, an address…"
                  spellCheck={false}
                  rows={4}
                  className="textarea-dark mt-2 min-h-[7rem]"
                />
              </div>
            )}

            {kind === "link" && (
              <div className="mt-4">
                <label htmlFor="qr-link" className="field-label block">
                  Link
                </label>
                <input
                  id="qr-link"
                  type="text"
                  inputMode="url"
                  value={link}
                  onChange={(event) => setLink(event.target.value)}
                  placeholder="example.com or https://example.com/page"
                  spellCheck={false}
                  autoComplete="off"
                  className="input-dark mt-2 font-mono text-[13px]"
                />
                <p className="hint">If there is no scheme, https:// is added automatically. mailto: and tel: links work too.</p>
              </div>
            )}

            {kind === "wifi" && (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label htmlFor="qr-wifi-ssid" className="field-label block">
                    Network name (SSID)
                  </label>
                  <input
                    id="qr-wifi-ssid"
                    type="text"
                    value={ssid}
                    onChange={(event) => setSsid(event.target.value)}
                    placeholder="Cafe Guest"
                    spellCheck={false}
                    autoComplete="off"
                    className="input-dark mt-2"
                  />
                </div>
                <div>
                  <p className="field-label">Security</p>
                  <div className="seg mt-2 grid-cols-3" role="group" aria-label="Wi-Fi security">
                    {(
                      [
                        ["WPA", "WPA"],
                        ["WEP", "WEP"],
                        ["nopass", "Open"],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        className="seg-btn"
                        aria-pressed={security === value}
                        onClick={() => setSecurity(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <p className="hint">WPA covers WPA2/WPA3 networks too.</p>
                </div>
                <div>
                  <label htmlFor="qr-wifi-pass" className="field-label block">
                    Password
                  </label>
                  <div className="relative mt-2">
                    <input
                      id="qr-wifi-pass"
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      disabled={security === "nopass"}
                      placeholder={security === "nopass" ? "No password" : "Network password"}
                      spellCheck={false}
                      autoComplete="off"
                      className="input-dark pr-10 font-mono text-[13px]"
                    />
                    <button
                      type="button"
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-[2px] p-1.5 text-mute transition hover:text-paper disabled:opacity-40"
                      onClick={() => setShowPassword((value) => !value)}
                      disabled={security === "nopass"}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      title={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                    </button>
                  </div>
                  <label className="mt-3 flex items-center gap-2 text-[12.5px] text-paper-dim">
                    <input
                      type="checkbox"
                      className="checkbox"
                      checked={hidden}
                      onChange={(event) => setHidden(event.target.checked)}
                    />
                    Hidden network
                  </label>
                </div>
                <p className="hint sm:col-span-2">
                  The password is written into the QR pattern itself, so anyone who can scan the code can join the network.
                  Treat a printed code like a written-down password.
                </p>
              </div>
            )}

            <div className="mt-4">
              <p className="field-label">Encoded payload</p>
              <div className="mt-2 min-h-[2.4rem] break-all rounded-[3px] border border-rule-soft bg-[#070a09] px-3 py-2 font-mono text-[11.5px] leading-relaxed text-paper-dim">
                {payload.length > 0 ? payload : <span className="text-mute">Nothing to encode yet…</span>}
              </div>
            </div>
          </section>

          <section className="panel p-4 sm:p-5" aria-label="QR style">
            <p className="field-label">Style &amp; output</p>

            <div className="mt-3">
              <p className="text-[12px] text-paper-dim">Colour presets</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className="chip inline-flex items-center gap-1.5"
                    aria-pressed={dark === preset.fg && light === preset.bg}
                    onClick={() => {
                      setFgInput(preset.fg);
                      setBgInput(preset.bg);
                    }}
                  >
                    <span
                      className="inline-block h-3 w-3 rounded-[1px] border border-paper/40"
                      style={{ background: `linear-gradient(135deg, ${preset.bg} 0 50%, ${preset.fg} 50% 100%)` }}
                      aria-hidden="true"
                    />
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="qr-fg" className="text-[12px] text-paper-dim">
                  Modules (dark)
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    id="qr-fg"
                    type="color"
                    value={fg ?? "#0c100f"}
                    onChange={(event) => setFgInput(event.target.value)}
                    className="h-9 w-11 shrink-0 cursor-pointer rounded-[3px] border border-rule bg-ink p-1"
                  />
                  <input
                    type="text"
                    value={fgInput}
                    onChange={(event) => setFgInput(event.target.value)}
                    aria-label="Module colour hex"
                    spellCheck={false}
                    className="input-dark font-mono text-[12.5px] uppercase"
                  />
                </div>
                {!fgValid && <p className="hint text-amber">Enter a 6-digit hex colour like #0c100f.</p>}
              </div>
              <div>
                <label htmlFor="qr-bg" className="text-[12px] text-paper-dim">
                  Background (light)
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    id="qr-bg"
                    type="color"
                    value={bg ?? "#f4f1e6"}
                    onChange={(event) => setBgInput(event.target.value)}
                    className="h-9 w-11 shrink-0 cursor-pointer rounded-[3px] border border-rule bg-ink p-1"
                  />
                  <input
                    type="text"
                    value={bgInput}
                    onChange={(event) => setBgInput(event.target.value)}
                    aria-label="Background colour hex"
                    spellCheck={false}
                    className="input-dark font-mono text-[12.5px] uppercase"
                  />
                </div>
                {!bgValid && <p className="hint text-amber">Enter a 6-digit hex colour like #f4f1e6.</p>}
              </div>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <p className="field-label">Error correction</p>
                <div className="seg mt-2 grid-cols-4" role="group" aria-label="Error correction level">
                  {LEVELS.map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      className="seg-btn"
                      aria-pressed={level === item.value}
                      onClick={() => setLevel(item.value)}
                      title={item.note}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <p className="hint">{LEVELS.find((item) => item.value === level)?.note}</p>
              </div>
              <div>
                <p className="field-label">PNG size</p>
                <div className="seg mt-2 grid-cols-3" role="group" aria-label="PNG size">
                  {SIZES.map((value) => (
                    <button
                      key={value}
                      type="button"
                      className="seg-btn"
                      aria-pressed={size === value}
                      onClick={() => setSize(value)}
                    >
                      {value}
                    </button>
                  ))}
                </div>
                <p className="hint">Pixels per side. SVG scales to anything.</p>
              </div>
            </div>

            <div className="mt-4">
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor="qr-margin" className="text-[12px] text-paper-dim">
                  Quiet zone (margin)
                </label>
                <span className="font-mono text-[12px] tabular-nums text-paper">{margin} modules</span>
              </div>
              <input
                id="qr-margin"
                type="range"
                min={0}
                max={8}
                step={1}
                value={margin}
                onChange={(event) => setMargin(Number(event.target.value))}
                className="range mt-1"
              />
              <p className="hint">Keep at least 2 modules so scanners can find the edges.</p>
            </div>
          </section>
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-6 lg:self-start">
          <section className="panel overflow-hidden" aria-label="QR preview">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-3">
              <div>
                <p className="field-label">Preview</p>
                <p className="mt-1 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {payload.length === 0 ? "Waiting for content" : `${payloadBytes.toLocaleString("en-US")} bytes · level ${level}`}
                </p>
              </div>
              {(rendering || stale) && (
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                  <LoaderCircle size={12} className="animate-spin text-flame" aria-hidden="true" />
                  Drawing
                </span>
              )}
            </div>

            <div className="flex items-center justify-center bg-[#070a09] p-5 sm:p-7">
              {preview ? (
                <img loading="lazy" decoding="async"
                  src={preview.png}
                  alt={`QR code for ${kind === "wifi" ? "Wi-Fi network" : kind === "link" ? "link" : "text"}`}
                  width={size}
                  height={size}
                  className="h-auto w-full max-w-[280px] rounded-[3px] shadow-[0_22px_50px_-24px_rgba(0,0,0,0.95)]"
                  style={{ imageRendering: "pixelated" }}
                />
              ) : (
                <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 text-center">
                  <span className="grid h-12 w-12 place-items-center rounded-full border border-rule bg-ink text-flame">
                    {rendering ? (
                      <LoaderCircle size={20} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <QrCode size={20} aria-hidden="true" />
                    )}
                  </span>
                  <p className="max-w-[15rem] text-[13px] leading-relaxed text-mute">
                    {qrError
                      ? "The QR code couldn't be drawn — see the message below."
                      : "Pick Text, Link or Wi-Fi on the left and the code appears here as you type."}
                  </p>
                </div>
              )}
            </div>

            <div className="grid gap-2 border-t border-rule-soft p-4 sm:grid-cols-2">
              <button type="button" className="btn btn-primary" onClick={downloadPng} disabled={!preview}>
                <ImageDown size={16} strokeWidth={2.2} aria-hidden="true" />
                PNG · {size}px
              </button>
              <button type="button" className="btn btn-secondary" onClick={downloadSvg} disabled={!preview}>
                <FileCode2 size={16} strokeWidth={2.2} aria-hidden="true" />
                SVG · vector
              </button>
              <p className="hint text-center sm:col-span-2">
                <Download size={11} className="mr-1 inline" aria-hidden="true" />
                Files are generated on this device; nothing is uploaded or tracked.
              </p>
            </div>
          </section>

          {qrError && <Notice tone="error">{qrError}</Notice>}

          {payload.length > 0 && !qrError && (
            <Notice tone={safeForScan ? "info" : "warn"}>
              {safeForScan ? (
                <>
                  <p className="font-medium">Contrast {contrast.toFixed(1)} : 1</p>
                  <p className="mt-1 text-paper-dim">
                    Dark modules on a light background with a comfortable margin — test-scan it with your phone before
                    printing or sticking it up.
                  </p>
                </>
              ) : (
                <>
                  <p className="font-medium">
                    {inverted ? "Light modules on a dark background" : `Low contrast (${contrast.toFixed(1)} : 1)`}
                  </p>
                  <p className="mt-1 text-paper-dim">
                    {inverted
                      ? "Inverted QR codes look striking, but not every scanner app reads them. Use dark modules on a light background for anything public."
                      : "Scanners need strong contrast. Aim for at least 4.5 : 1 between modules and background, or use a darker module colour or lighter background."}
                  </p>
                </>
              )}
            </Notice>
          )}

          <Notice tone="info">
            QR codes are generated entirely in your browser and saved as files — there is no shortener, redirect or
            tracking in between. A longer payload makes a denser pattern; keep links short and error correction at M for
            the best balance.
          </Notice>
        </aside>
      </div>
    </ToolFrame>
  );
}
