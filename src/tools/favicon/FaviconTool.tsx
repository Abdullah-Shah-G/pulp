import { useCallback, useEffect, useRef, useState } from "react";
import { Download, FileArchive, LoaderCircle, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { decodeImage, type DecodedImage } from "../../lib/decode";
import { downloadBlob, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { buildIco } from "../../lib/ico";
import { ACCEPT_IMAGE_FILES, createCanvas } from "../../lib/imageOps";
import { createSamplePhoto } from "../../lib/sample";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { buildZip, type ZipInput } from "../../lib/zip";
import { getTool } from "../registry";

const meta = getTool("favicon-generator")!;

interface SourceState {
  name: string;
  size: number;
  image: DecodedImage;
  width: number;
  height: number;
}

interface IconPlanItem {
  name: string;
  size: number;
  /** Fill the square with this colour first (Apple touch icon / maskable). */
  background?: "theme";
  /** Fraction of the edge left empty on every side. */
  inset?: number;
}

const PLAN: IconPlanItem[] = [
  { name: "favicon-16x16.png", size: 16 },
  { name: "favicon-32x32.png", size: 32 },
  { name: "favicon-48x48.png", size: 48 },
  { name: "apple-touch-icon.png", size: 180, background: "theme" },
  { name: "icon-192.png", size: 192 },
  { name: "icon-512.png", size: 512 },
  { name: "icon-maskable-512.png", size: 512, background: "theme", inset: 0.1 },
];

interface PackResult {
  url: string;
  blob: Blob;
  files: Array<{ name: string; size: number }>;
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("The browser could not encode a PNG icon."));
    }, "image/png");
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong while reading this image.";
}

export default function FaviconTool() {
  const [source, setSource] = useState<SourceState | null>(null);
  const [fit, setFit] = useState<"fill" | "pad">("fill");
  const [paddingColor, setPaddingColor] = useState("#0c100f");
  const [themeColor, setThemeColor] = useState("#0c100f");
  const [appName, setAppName] = useState("My All For One Tool app");
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PackResult | null>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const sourceRef = useRef<SourceState | null>(null);
  const resultRef = useRef<PackResult | null>(null);

  const clearResult = useCallback(() => {
    if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    resultRef.current = null;
    setResult(null);
  }, []);

  useEffect(
    () => () => {
      sourceRef.current?.image.release();
      if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    },
    [],
  );

  const loadFile = useCallback(
    async (file: Blob & { name?: string }) => {
      const run = startToolRun(meta.slug, "reading an image");
      setError(null);
      clearResult();
      let decoded: DecodedImage | undefined;
      try {
        decoded = await decodeImage(file);
        run.guard();
        sourceRef.current?.image.release();
        const next: SourceState = {
          name: file.name ?? "image",
          size: file.size,
          image: decoded,
          width: decoded.width,
          height: decoded.height,
        };
        decoded = undefined;
        sourceRef.current = next;
        setSource(next);
      } catch (caught) {
        decoded?.release();
        if (isRunCancelled(caught) || run.cancelled) return;
        setError(errorMessage(caught));
      } finally {
        run.finish();
      }
    },
    [clearResult],
  );

  const handleSample = async () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "preparing a sample photo");
    setSampleBusy(true);
    try {
      const file = await createSamplePhoto();
      run.guard();
      await loadFile(file);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  /** Draw the source into a square canvas using the chosen fill/pad mode. */
  const renderSquare = useCallback(
    (size: number, src: SourceState): HTMLCanvasElement => {
      const canvas = createCanvas(size, size);
      const context = canvas.getContext("2d");
      if (!context) return canvas;
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      if (fit === "pad") {
        context.fillStyle = paddingColor;
        context.fillRect(0, 0, size, size);
        const scale = Math.min(size / src.width, size / src.height);
        const drawWidth = src.width * scale;
        const drawHeight = src.height * scale;
        context.drawImage(src.image.source, (size - drawWidth) / 2, (size - drawHeight) / 2, drawWidth, drawHeight);
      } else {
        const scale = Math.max(size / src.width, size / src.height);
        const drawWidth = src.width * scale;
        const drawHeight = src.height * scale;
        context.drawImage(src.image.source, (size - drawWidth) / 2, (size - drawHeight) / 2, drawWidth, drawHeight);
      }
      return canvas;
    },
    [fit, paddingColor],
  );

  // Live square preview.
  useEffect(() => {
    const preview = previewRef.current;
    if (!preview || !source) return;
    const master = renderSquare(192, source);
    preview.width = 192;
    preview.height = 192;
    const context = preview.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, 192, 192);
    context.drawImage(master, 0, 0);
  }, [source, renderSquare]);

  const buildPack = async () => {
    if (!source || busy) return;
    if (!/^#[0-9a-fA-F]{6}$/.test(themeColor)) {
      setError("Theme colour must be a 6-digit hex value like #0c100f.");
      return;
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(paddingColor)) {
      setError("Padding colour must be a 6-digit hex value like #0c100f.");
      return;
    }
    const run = startToolRun(meta.slug, "building the icon pack");
    setBusy(true);
    setError(null);
    try {
      const master = renderSquare(512, source);
      const entries: ZipInput[] = [];
      const icoSources: Array<{ size: number; png: Uint8Array }> = [];

      for (const item of PLAN) {
        run.guard();
        const canvas = createCanvas(item.size, item.size);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("The browser did not provide a 2D canvas context.");
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = "high";
        if (item.background === "theme") {
          context.fillStyle = themeColor;
          context.fillRect(0, 0, item.size, item.size);
        }
        const inset = item.inset ?? 0;
        const inner = Math.round(item.size * (1 - inset * 2));
        const offset = Math.round((item.size - inner) / 2);
        context.drawImage(master, offset, offset, inner, inner);
        const png = await canvasToPng(canvas);
        run.guard();
        entries.push({ name: item.name, blob: png });
        if (item.size === 16 || item.size === 32 || item.size === 48) {
          const bytes = new Uint8Array(await png.arrayBuffer());
          run.guard();
          icoSources.push({ size: item.size, png: bytes });
        }
      }

      const ico = buildIco(icoSources);
      entries.push({
        name: "favicon.ico",
        blob: new Blob([new Uint8Array(ico)], { type: "image/x-icon" }),
      });

      const name = appName.trim() || "My app";
      const manifest = {
        name,
        short_name: name.split(/\s+/).slice(0, 2).join(" ").slice(0, 16),
        start_url: "./",
        display: "standalone",
        background_color: themeColor,
        theme_color: themeColor,
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      };
      entries.push({
        name: "site.webmanifest",
        blob: new Blob([JSON.stringify(manifest, null, 2) + "\n"], { type: "application/manifest+json" }),
      });

      const snippet = `<!-- Paste inside <head>, then serve the files from your site root (or change the paths). -->
<link rel="icon" href="/favicon.ico" sizes="any" />
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
<link rel="manifest" href="/site.webmanifest" />
<meta name="theme-color" content="${themeColor}" />
`;
      entries.push({ name: "head-snippet.html", blob: new Blob([snippet], { type: "text/html;charset=utf-8" }) });

      const readme = `All For One Tool favicon pack for "${name}"
==============================================

favicon-16x16.png, favicon-32x32.png, favicon-48x48.png   Browser tabs & bookmarks
favicon.ico                                              Multi-size icon (16, 32 and 48 px) for legacy browsers
apple-touch-icon.png                                     iOS home screen (180 px, on ${themeColor})
icon-192.png, icon-512.png                               PWA / Android icons
icon-maskable-512.png                                    Adaptive icon with 10% padding on ${themeColor}
site.webmanifest                                         Web app manifest (name, theme colour, icons)
head-snippet.html                                        <link> tags ready to paste into <head>

Everything was rendered in your browser. Nothing was uploaded.
`;
      entries.push({ name: "README.txt", blob: new Blob([readme], { type: "text/plain;charset=utf-8" }) });

      const zip = await buildZip(entries);
      run.guard();
      clearResult();
      const next: PackResult = {
        url: URL.createObjectURL(zip),
        blob: zip,
        files: entries.map((entry) => ({ name: entry.name, size: entry.blob.size })),
      };
      resultRef.current = next;
      setResult(next);
      downloadBlob(zip, `${safeStem(name, "app")}-favicons.zip`);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  const clearSource = () => {
    sourceRef.current?.image.release();
    sourceRef.current = null;
    setSource(null);
    setError(null);
    clearResult();
  };

  return (
    <ToolFrame meta={meta}>
      {!source ? (
        <div className="mx-auto max-w-2xl">
          <ToolDrop
            accept={ACCEPT_IMAGE_FILES}
            onFiles={(files) => {
              const file = files[0];
              if (file) void loadFile(file);
            }}
            title="Drop an image for your icon"
            hint="Square works best · JPEG · PNG · WebP · up to 100 MP"
            onSample={() => void handleSample()}
            sampleLabel="Try it with the sample photo"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            You&apos;ll get 7 PNGs, a multi-size favicon.ico, a web manifest, a ready-to-paste HTML snippet and a ZIP
            with everything.
          </p>
          {error && (
            <Notice tone="error" className="mt-4">
              {error}
            </Notice>
          )}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(300px,0.85fr)]">
          <div className="flex flex-col gap-4">
            <section className="panel overflow-hidden" aria-label="Icon preview">
              <div className="flex items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-semibold text-paper" title={source.name}>
                    {source.name}
                  </p>
                  <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                    {source.width} × {source.height} px · {formatBytes(source.size)}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost px-2.5 py-1.5"
                  onClick={clearSource}
                  aria-label="Choose a different image"
                  title="Choose a different image"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-6 bg-[#050807] px-6 py-8">
                <div className="flex flex-col items-center gap-2">
                  <div className="rounded-[16px] border border-rule bg-ink-2 p-2 shadow-[0_18px_40px_-20px_rgba(0,0,0,0.9)]">
                    <canvas ref={previewRef} className="block h-[192px] w-[192px] rounded-[12px]" aria-label="Icon preview" />
                  </div>
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-mute">512 px master</span>
                </div>
                <div className="flex items-end gap-3">
                  <div className="flex flex-col items-center gap-2">
                    <div className="rounded-[7px] border border-rule bg-ink-2 p-1.5">
                      <canvas ref={(node) => { if (node && source) { node.width = 48; node.height = 48; const ctx = node.getContext("2d"); ctx?.drawImage(renderSquare(48, source), 0, 0); } }} className="block h-12 w-12 rounded-[5px]" aria-hidden="true" />
                    </div>
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-mute">48 px</span>
                  </div>
                  <div className="flex flex-col items-center gap-2">
                    <div className="rounded-[5px] border border-rule bg-ink-2 p-1.5">
                      <canvas ref={(node) => { if (node && source) { node.width = 32; node.height = 32; const ctx = node.getContext("2d"); ctx?.drawImage(renderSquare(32, source), 0, 0); } }} className="block h-8 w-8 rounded-[4px]" aria-hidden="true" />
                    </div>
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-mute">32 px</span>
                  </div>
                </div>
              </div>
            </section>

            {result && (
              <section className="panel overflow-hidden" aria-label="Favicon pack">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
                  <div>
                    <p className="field-label">Pack ready</p>
                    <p className="mt-1 font-mono text-[12px] text-paper-dim">
                      {result.files.length} files · {formatBytes(result.blob.size)} zip
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary px-3.5 py-2 text-[13px]"
                    onClick={() => downloadBlob(result.blob, `${safeStem(appName, "app")}-favicons.zip`)}
                  >
                    <FileArchive size={15} aria-hidden="true" />
                    Save ZIP again
                  </button>
                </div>
                <ul className="grid grid-cols-1 gap-x-6 gap-y-1.5 px-4 py-3 font-mono text-[11.5px] text-paper-dim sm:grid-cols-2">
                  {result.files.map((file) => (
                    <li key={file.name} className="flex items-baseline justify-between gap-3">
                      <span className="truncate">{file.name}</span>
                      <span className="shrink-0 text-mute">{formatBytes(file.size)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          <aside className="flex flex-col gap-4">
            <section className="panel p-4 sm:p-5">
              <p className="field-label">Square fit</p>
              <div className="seg mt-2 grid-cols-2" role="group" aria-label="Square fit">
                <button type="button" className="seg-btn" aria-pressed={fit === "fill"} onClick={() => setFit("fill")}>
                  Fill · crop edges
                </button>
                <button type="button" className="seg-btn" aria-pressed={fit === "pad"} onClick={() => setFit("pad")}>
                  Fit · add padding
                </button>
              </div>
              <p className="hint">
                {fit === "fill"
                  ? "The image covers the whole square; anything outside the centre is cropped."
                  : "The whole image stays visible, centred on the padding colour."}
              </p>

              {fit === "pad" && (
                <div className="mt-3 flex items-center gap-2.5">
                  <input
                    type="color"
                    value={paddingColor}
                    onChange={(event) => setPaddingColor(event.target.value)}
                    aria-label="Padding colour"
                    className="h-9 w-12 cursor-pointer rounded-[3px] border border-rule bg-ink p-1"
                  />
                  <input
                    type="text"
                    value={paddingColor}
                    onChange={(event) => setPaddingColor(event.target.value)}
                    aria-label="Padding colour hex"
                    className="input-dark font-mono uppercase"
                    spellCheck={false}
                  />
                </div>
              )}

              <p className="field-label mt-5">App name</p>
              <input
                type="text"
                value={appName}
                onChange={(event) => setAppName(event.target.value)}
                maxLength={40}
                placeholder="My All For One Tool app"
                className="input-dark mt-2"
                aria-label="App name for the manifest"
              />

              <p className="field-label mt-5">Theme colour</p>
              <div className="mt-2 flex items-center gap-2.5">
                <input
                  type="color"
                  value={themeColor}
                  onChange={(event) => setThemeColor(event.target.value)}
                  aria-label="Theme colour"
                  className="h-9 w-12 cursor-pointer rounded-[3px] border border-rule bg-ink p-1"
                />
                <input
                  type="text"
                  value={themeColor}
                  onChange={(event) => setThemeColor(event.target.value)}
                  aria-label="Theme colour hex"
                  className="input-dark font-mono uppercase"
                  spellCheck={false}
                />
              </div>
              <p className="hint">Used for the manifest, Apple touch icon background and the maskable icon padding.</p>

              <button
                type="button"
                className="btn btn-primary mt-5 w-full"
                onClick={() => void buildPack()}
                disabled={busy}
              >
                {busy ? (
                  <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Download size={16} strokeWidth={2.3} aria-hidden="true" />
                )}
                {busy ? "Rendering icons…" : "Build icon pack (.zip)"}
              </button>
              <p className="mt-2 text-center font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                7 PNGs · favicon.ico · manifest · snippet
              </p>
            </section>

            {error && <Notice tone="error">{error}</Notice>}
          </aside>
        </div>
      )}
    </ToolFrame>
  );
}
