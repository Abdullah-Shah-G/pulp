import { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileArchive, LoaderCircle, ScanBarcode, Sparkles } from "lucide-react";
import { zipSync } from "fflate";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolFrame from "../../components/ToolFrame";
import {
  BARCODE_FORMATS,
  DEFAULT_RENDER_OPTIONS,
  barcodeCanvasPlan,
  barcodeFileName,
  encodeBarcode,
  parseBulkLines,
  renderBarcodeSvg,
  type BarcodeFormat,
  type BarcodeRenderOptions,
} from "../../lib/barcode";
import { downloadBlob, downloadText } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("barcode-generator")!;
const MAX_BULK = 200;

function canvasToPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          reject(new Error("Couldn't encode this barcode as a PNG in this browser."));
          return;
        }
        const buffer = await blob.arrayBuffer();
        const out = new Uint8Array(buffer.byteLength);
        out.set(new Uint8Array(buffer));
        resolve(out);
      },
      "image/png",
    );
  });
}

/** Draw one encoded barcode to a canvas using the shared plan (1× = 1 px per module at moduleWidth 2). */
function drawBarcode(canvas: HTMLCanvasElement, text: string, bits: string, format: BarcodeFormat, displayText: string, options: BarcodeRenderOptions, scale: number): void {
  const result = { format, text, displayText, bits, moduleCount: bits.length, error: null };
  const plan = barcodeCanvasPlan(result, options, scale);
  if (!plan) throw new Error("Couldn't lay out this barcode.");
  canvas.width = plan.width;
  canvas.height = plan.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available in this browser.");
  if (plan.options.background !== "transparent") {
    ctx.fillStyle = plan.options.background;
    ctx.fillRect(0, 0, plan.width, plan.height);
  } else {
    ctx.clearRect(0, 0, plan.width, plan.height);
  }
  ctx.fillStyle = plan.options.color;
  for (const bar of plan.bars) ctx.fillRect(bar.x, 0, bar.width, plan.options.barHeight);
  if (plan.options.showText) {
    ctx.fillStyle = plan.options.color;
    const fontSize = Math.max(9, Math.round(plan.options.fontSize * scale));
    ctx.font = `600 ${fontSize}px ui-monospace, "DM Mono", Menlo, Consolas, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(displayText, plan.width / 2, plan.options.barHeight + fontSize + 2);
  }
}

export default function BarcodeTool() {
  const [format, setFormat] = useState<BarcodeFormat>("code128");
  const [value, setValue] = useState("ALLFORONE-2026");
  const [code39Check, setCode39Check] = useState(false);
  const [moduleWidth, setModuleWidth] = useState(DEFAULT_RENDER_OPTIONS.moduleWidth);
  const [barHeight, setBarHeight] = useState(DEFAULT_RENDER_OPTIONS.barHeight);
  const [quietModules, setQuietModules] = useState(DEFAULT_RENDER_OPTIONS.quietModules);
  const [color, setColor] = useState(DEFAULT_RENDER_OPTIONS.color);
  const [background, setBackground] = useState(DEFAULT_RENDER_OPTIONS.background);
  const [transparent, setTransparent] = useState(false);
  const [showText, setShowText] = useState(true);
  const [fontSize, setFontSize] = useState(DEFAULT_RENDER_OPTIONS.fontSize);
  const [bulkText, setBulkText] = useState("Order 1042, ALLFORONE-1042\nOrder 1043, ALLFORONE-1043\nOrder 1044, ALLFORONE-1044");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [bulkResult, setBulkResult] = useState<string | null>(null);
  const previewRef = useRef<HTMLCanvasElement | null>(null);

  const info = BARCODE_FORMATS.find((entry) => entry.id === format) ?? BARCODE_FORMATS[0]!;
  const render: BarcodeRenderOptions = useMemo(
    () => ({
      moduleWidth,
      barHeight,
      quietModules,
      color,
      background: transparent ? "transparent" : background,
      showText,
      fontSize,
    }),
    [background, barHeight, color, fontSize, moduleWidth, quietModules, showText, transparent],
  );

  const encoded = useMemo(() => encodeBarcode(format, value, { code39CheckDigit: code39Check }), [code39Check, format, value]);
  const svg = useMemo(() => renderBarcodeSvg(encoded, render), [encoded, render]);

  // Repaint the canvas preview whenever the encoded bars or options change.
  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !encoded.bits) return;
    try {
      drawBarcode(canvas, encoded.text, encoded.bits, format, encoded.displayText, render, 1);
    } catch {
      // drawBarcode only throws when the browser has no 2D canvas; the status pill already flags invalid data.
    }
  }, [encoded.bits, encoded.displayText, encoded.text, format, render]);

  const selectFormat = (next: BarcodeFormat) => {
    const preset = BARCODE_FORMATS.find((entry) => entry.id === next);
    setFormat(next);
    setValue(preset?.sample ?? "");
    setSaved(null);
    setError(null);
    setBulkResult(null);
  };

  const resetSample = () => {
    setValue(info.sample);
    setSaved(null);
    setError(null);
  };

  const downloadSvg = () => {
    if (!svg || !encoded.bits) return;
    const name = barcodeFileName(value === info.sample ? "" : "", encoded.text, "svg");
    downloadText(svg.svg, name, "image/svg+xml");
    setSaved(name);
  };

  const downloadPng = async (scale: number) => {
    if (!encoded.bits || busy) return;
    const run = startToolRun(meta.slug, "rendering a PNG barcode");
    setBusy(true);
    setError(null);
    try {
      const canvas = document.createElement("canvas");
      drawBarcode(canvas, encoded.text, encoded.bits, format, encoded.displayText, render, scale);
      run.guard();
      const bytes = await canvasToPng(canvas);
      run.guard();
      canvas.width = 0;
      canvas.height = 0;
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const name = barcodeFileName("", encoded.text, "png").replace(".png", scale > 1 ? `-${scale}x.png` : ".png");
      downloadBlob(new Blob([copy], { type: "image/png" }), name);
      setSaved(name);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(caught instanceof Error ? caught.message : "Couldn't save the PNG barcode.");
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  const makeBulkZip = async () => {
    if (busy) return;
    const entries = parseBulkLines(bulkText);
    if (entries.length === 0) {
      setError("Add at least one code (one per line) to build a bulk ZIP.");
      return;
    }
    if (entries.length > MAX_BULK) {
      setError(`That's ${entries.length} lines — the bulk cap is ${MAX_BULK} barcodes per ZIP.`);
      return;
    }
    const run = startToolRun(meta.slug, "rendering bulk barcodes");
    setBusy(true);
    setError(null);
    setBulkResult(null);
    setSaved(null);
    try {
      const files: Record<string, Uint8Array> = {};
      const manifest: Array<Record<string, string | number>> = [];
      const used = new Set<string>();
      let index = 0;
      for (const entry of entries) {
        run.guard();
        const result = encodeBarcode(format, entry.value, { code39CheckDigit: code39Check });
        if (result.error) throw new Error(`Line ${index + 1} (${entry.value}): ${result.error}`);
        const canvas = document.createElement("canvas");
        drawBarcode(canvas, result.text, result.bits, format, result.displayText, render, 2);
        run.guard();
        const png = await canvasToPng(canvas);
        canvas.width = 0;
        canvas.height = 0;
        run.guard();
        let name = barcodeFileName(entry.label, result.text, "png");
        let counter = 2;
        while (used.has(name.toLowerCase())) {
          name = barcodeFileName(entry.label, `${result.text}-${counter}`, "png");
          counter += 1;
        }
        used.add(name.toLowerCase());
        files[name] = png;
        manifest.push({ file: name, label: entry.label || "", value: entry.value, encoded: result.text, format: format, modules: result.moduleCount });
        index += 1;
        if (index % 10 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
      }
      run.guard();
      files["barcodes.json"] = new TextEncoder().encode(`${JSON.stringify({ format, count: manifest.length, barcodes: manifest }, null, 2)}\n`);
      const zipped = zipSync(files, { level: 0 });
      const copy = new Uint8Array(zipped.length);
      copy.set(zipped);
      const zipBlob = new Blob([copy], { type: "application/zip" });
      const zipName = `allforone-barcodes-${format}-${manifest.length}.zip`;
      downloadBlob(zipBlob, zipName);
      setBulkResult(`${zipName} · ${manifest.length} PNG barcodes + barcodes.json · ${formatBytes(zipBlob.size)}`);
      setSaved(zipName);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(caught instanceof Error ? caught.message : "Couldn't build the bulk ZIP.");
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.08fr)_minmax(310px,0.92fr)]">
        <div className="flex flex-col gap-4">
          <section className="panel overflow-hidden" aria-label="Barcode">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                  <ScanBarcode size={15} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="field-label">Barcode</p>
                  <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                    {info.label} · {encoded.bits ? `${encoded.moduleCount} modules` : "waiting for valid data"}
                  </p>
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-[2px] border px-2 py-1 font-mono text-[10px] uppercase tracking-[0.08em] ${
                  encoded.error ? "border-flame/50 bg-flame/10 text-flame" : "border-mint/40 bg-mint/10 text-mint"
                }`}
                data-testid="barcode-status"
              >
                {encoded.error ? "Needs fixing" : "Valid"}
              </span>
            </div>

            <div className="flex flex-col gap-4 p-4">
              <div>
                <p className="field-label">Format</p>
                <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Barcode format">
                  {BARCODE_FORMATS.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      aria-pressed={format === entry.id}
                      onClick={() => selectFormat(entry.id)}
                      data-testid={`barcode-format-${entry.id}`}
                      className={`rounded-[3px] border px-2.5 py-1.5 text-[11.5px] transition ${
                        format === entry.id ? "border-flame bg-flame/10 text-paper" : "border-rule bg-ink-2/50 text-paper-dim hover:border-mute"
                      }`}
                    >
                      {entry.label}
                    </button>
                  ))}
                </div>
                <p className="hint mt-1.5">{info.hint}</p>
              </div>

              <div>
                <label htmlFor="barcode-value" className="field-label block">
                  Data to encode
                </label>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  <input
                    id="barcode-value"
                    type="text"
                    value={value}
                    onChange={(event) => {
                      setValue(event.target.value);
                      setSaved(null);
                      setError(null);
                    }}
                    spellCheck={false}
                    autoComplete="off"
                    placeholder={info.placeholder}
                    className={`input-dark min-w-0 flex-1 font-mono text-[14px] ${encoded.error ? "border-flame" : ""}`}
                    data-testid="barcode-value"
                  />
                  <button type="button" className="btn btn-ghost px-2.5 py-2 text-[12px]" onClick={resetSample} data-testid="barcode-sample">
                    Use sample
                  </button>
                </div>
                {format === "code39" && (
                  <label className="mt-2 flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                    <input type="checkbox" className="checkbox" checked={code39Check} onChange={(event) => setCode39Check(event.target.checked)} data-testid="barcode-code39-check" />
                    Append mod-43 check digit
                  </label>
                )}
              </div>

              {encoded.error ? (
                <Notice tone="error">
                  <span data-testid="barcode-error">{encoded.error}</span>
                </Notice>
              ) : (
                <div className="rounded-[3px] border border-rule bg-white p-4" data-testid="barcode-preview-box">
                  <div className="flex justify-center overflow-auto">
                    <canvas ref={previewRef} data-testid="barcode-preview" className="block max-w-full" aria-label={`${info.label} preview for ${encoded.text}`} />
                  </div>
                  <p className="mt-2 text-center font-mono text-[10px] uppercase tracking-[0.1em] text-[#5a625e]">
                    {encoded.displayText}
                    {encoded.text !== value ? " · check digit added" : ""}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="btn btn-primary px-3 py-2.5 text-[13px] disabled:opacity-50" onClick={() => void downloadPng(1)} disabled={!encoded.bits || busy} data-testid="barcode-download-png">
                  {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
                  Download PNG
                </button>
                <button type="button" className="btn btn-secondary px-3 py-2.5 text-[13px] disabled:opacity-50" onClick={() => void downloadPng(3)} disabled={!encoded.bits || busy} data-testid="barcode-download-png3x">
                  <Download size={14} aria-hidden="true" /> PNG @3× (print)
                </button>
                <button type="button" className="btn btn-secondary px-3 py-2.5 text-[13px] disabled:opacity-50" onClick={downloadSvg} disabled={!svg || !encoded.bits} data-testid="barcode-download-svg">
                  <Download size={14} aria-hidden="true" /> Download SVG
                </button>
                <CopyButton text={svg?.svg ?? ""} label="Copy SVG" className="btn btn-ghost px-2.5 py-2 text-[12px]" />
              </div>
              {saved && (
                <p className="break-all font-mono text-[10.5px] text-mint" data-testid="barcode-saved">
                  Saved {saved}
                </p>
              )}
            </div>
          </section>

          <section className="panel overflow-hidden" aria-label="Bulk barcodes">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-2.5">
              <p className="field-label">
                <FileArchive size={12} className="mr-1 inline" aria-hidden="true" /> Bulk from lines
              </p>
              <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-mute">one per line · optional “label, code” · up to {MAX_BULK}</span>
            </div>
            <div className="flex flex-col gap-3 p-4">
              <textarea
                value={bulkText}
                onChange={(event) => setBulkText(event.target.value)}
                rows={5}
                spellCheck={false}
                aria-label="Bulk barcode lines"
                className="input-dark w-full resize-y font-mono text-[12.5px] leading-relaxed"
                data-testid="barcode-bulk"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="btn btn-secondary px-3 py-2 text-[12.5px] disabled:opacity-50" onClick={() => void makeBulkZip()} disabled={busy} data-testid="barcode-bulk-zip">
                  {busy ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : <FileArchive size={14} aria-hidden="true" />}
                  Build ZIP of {info.label} PNGs
                </button>
                <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-mute">{parseBulkLines(bulkText).length} lines ready</span>
              </div>
              {bulkResult && (
                <p className="break-all font-mono text-[10.5px] text-mint" data-testid="barcode-bulk-saved">
                  Saved {bulkResult}
                </p>
              )}
            </div>
          </section>

          <Notice tone="info">
            <p className="font-medium">How barcodes are made</p>
            <p className="mt-1 text-paper-dim">
              Every format is encoded in JavaScript from scratch — no barcode library and no network. <strong className="font-semibold text-paper">Code 128</strong> uses
              auto mode B/C switching with modulo-103 checksum; <strong className="font-semibold text-paper">EAN-13</strong>,{" "}
              <strong className="font-semibold text-paper">UPC-A</strong>, <strong className="font-semibold text-paper">EAN-8</strong> and{" "}
              <strong className="font-semibold text-paper">ITF-14</strong> compute or verify the standard check digit (enter the payload without it
              and it is added); <strong className="font-semibold text-paper">Code 39</strong> upper-cases A–Z, 0–9 and - . $ / + % and can append its mod-43 check digit. SVGs are
              vector with a quiet zone, so they stay crisp at any print size; PNGs are rasterised at the chosen module width (the 3× button is
              suitable for labels at 300 dpi). Verify a scan with your own reader before printing a production run.
            </p>
          </Notice>
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="Barcode appearance">
            <div className="flex items-center gap-2">
              <ScanBarcode size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Appearance</p>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-4">
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="barcode-module" className="field-label">
                    Module width
                  </label>
                  <span className="font-mono text-[10.5px] tabular-nums text-mute" data-testid="barcode-module-value">
                    {moduleWidth} px
                  </span>
                </div>
                <input
                  id="barcode-module"
                  type="range"
                  min={1}
                  max={8}
                  step={1}
                  value={moduleWidth}
                  onChange={(event) => setModuleWidth(Number(event.currentTarget.value))}
                  className="range mt-1.5"
                  data-testid="barcode-module"
                />
              </div>
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="barcode-height" className="field-label">
                    Bar height
                  </label>
                  <span className="font-mono text-[10.5px] tabular-nums text-mute">{barHeight} px</span>
                </div>
                <input
                  id="barcode-height"
                  type="range"
                  min={30}
                  max={240}
                  step={10}
                  value={barHeight}
                  onChange={(event) => setBarHeight(Number(event.currentTarget.value))}
                  className="range mt-1.5"
                  data-testid="barcode-height"
                />
              </div>
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="barcode-quiet" className="field-label">
                    Quiet zone
                  </label>
                  <span className="font-mono text-[10.5px] tabular-nums text-mute">{quietModules} modules</span>
                </div>
                <input
                  id="barcode-quiet"
                  type="range"
                  min={2}
                  max={24}
                  step={1}
                  value={quietModules}
                  onChange={(event) => setQuietModules(Number(event.currentTarget.value))}
                  className="range mt-1.5"
                  data-testid="barcode-quiet"
                />
              </div>
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="barcode-font" className="field-label">
                    Label size
                  </label>
                  <span className="font-mono text-[10.5px] tabular-nums text-mute">{fontSize} px</span>
                </div>
                <input
                  id="barcode-font"
                  type="range"
                  min={8}
                  max={28}
                  step={1}
                  value={fontSize}
                  onChange={(event) => setFontSize(Number(event.currentTarget.value))}
                  className="range mt-1.5"
                  data-testid="barcode-font"
                />
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="barcode-colour" className="field-label">
                  Bar colour
                </label>
                <input
                  id="barcode-colour"
                  type="color"
                  value={color}
                  onChange={(event) => setColor(event.currentTarget.value)}
                  className="mt-1.5 block h-9 w-full cursor-pointer rounded-[3px] border border-rule bg-ink p-1"
                  data-testid="barcode-colour"
                />
              </div>
              <div>
                <label htmlFor="barcode-background" className="field-label">
                  Background
                </label>
                <input
                  id="barcode-background"
                  type="color"
                  value={background}
                  disabled={transparent}
                  onChange={(event) => setBackground(event.currentTarget.value)}
                  className="mt-1.5 block h-9 w-full cursor-pointer rounded-[3px] border border-rule bg-ink p-1 disabled:opacity-40"
                  data-testid="barcode-background"
                />
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
              <label className="flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                <input type="checkbox" className="checkbox" checked={transparent} onChange={(event) => setTransparent(event.target.checked)} data-testid="barcode-transparent" />
                Transparent background
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                <input type="checkbox" className="checkbox" checked={showText} onChange={(event) => setShowText(event.target.checked)} data-testid="barcode-show-text" />
                Show label under bars
              </label>
            </div>

            <div className="mt-4 rounded-[3px] border border-rule bg-ink-2/50 px-3 py-2.5 text-[12px] leading-relaxed text-paper-dim" data-testid="barcode-summary">
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">Summary</p>
              {encoded.error ? (
                <p className="mt-1 text-flame">Fix the data to see the barcode.</p>
              ) : (
                <p className="mt-1">
                  <span className="font-semibold text-paper">{info.label}</span> encoding{" "}
                  <span className="font-mono text-[11.5px] text-mint">{encoded.displayText}</span> — {encoded.moduleCount} modules
                  {svg ? ` · ${Math.round(svg.widthPx)} × ${Math.round(svg.heightPx)} px at ${moduleWidth} px/module` : ""}.
                </p>
              )}
            </div>

            {error && (
              <Notice tone="error" className="mt-3">
                <span data-testid="barcode-error-generic">{error}</span>
              </Notice>
            )}
          </section>

          <Notice tone="warn">
            <p className="font-medium">Scanning &amp; print notes</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
              <li>Keep the quiet zone white (or transparent on a white label) — scanners need it; don&apos;t crop it off.</li>
              <li>Barcodes need high contrast. Dark bars on a light background scan reliably; inverted colours (light bars on dark) often fail.</li>
              <li>Small modules can blur when printed or scaled down. For product labels, print the SVG or the 3× PNG at 100% and test with a real scanner.</li>
              <li>EAN/UPC codes are validated by their check digit; the check digit isn&apos;t proof the number is registered with GS1.</li>
            </ul>
          </Notice>

          <div className="flex items-center justify-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-mute">
            <Sparkles size={12} aria-hidden="true" />
            Encoded and rendered on this device
          </div>
        </aside>
      </div>
    </ToolFrame>
  );
}
