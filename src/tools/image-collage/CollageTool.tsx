import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Grid2x2, LoaderCircle, Sparkles, Trash2, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import {
  COLLAGE_MAX_IMAGES,
  COLLAGE_MAX_SIDE,
  DEFAULT_COLLAGE_OPTIONS,
  fitCollageImage,
  planCollage,
  type CollageFit,
  type CollageLayout,
  type CollageOptions,
  type CollagePlan,
} from "../../lib/collage";
import { decodeImage, type DecodedImage } from "../../lib/decode";
import { downloadBlob } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import {
  ACCEPT_IMAGE_FILES,
  EXPORT_FORMATS,
  createCanvas,
  encodeCanvas,
  exportFormat,
  type ExportMime,
} from "../../lib/imageOps";
import { createSampleCollageImages } from "../../lib/sample";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("image-collage")!;

const LAYOUTS: Array<{ id: CollageLayout; label: string }> = [
  { id: "grid", label: "Grid" },
  { id: "row", label: "Row" },
  { id: "column", label: "Column" },
];

const FITS: Array<{ id: CollageFit; label: string }> = [
  { id: "cover", label: "Cover · fill cell" },
  { id: "contain", label: "Contain · show all" },
];

interface CollageItem {
  id: number;
  name: string;
  size: number;
  width: number;
  height: number;
  image: DecodedImage;
}

interface CollageResult {
  blob: Blob;
  name: string;
  width: number;
  height: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong while building the collage.";
}

function isImageFile(file: File): boolean {
  return file.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|bmp|avif|svg)$/i.test(file.name);
}

/** Draw the planned collage at `scale` (1 = full export size). */
function renderCollage(
  plan: CollagePlan,
  items: CollageItem[],
  options: CollageOptions,
  background: string,
  scale: number,
): HTMLCanvasElement {
  const canvas = createCanvas(Math.max(1, Math.round(plan.width * scale)), Math.max(1, Math.round(plan.height * scale)));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser did not provide a 2D canvas context.");
  const factor = canvas.width / plan.width;
  context.scale(factor, factor);
  context.fillStyle = background;
  context.fillRect(0, 0, plan.width, plan.height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  for (const [index, item] of items.entries()) {
    const cell = plan.cells[index];
    if (!cell) continue;
    const rect = fitCollageImage(item.width, item.height, cell.width, cell.height, options.fit);
    context.save();
    context.beginPath();
    context.rect(cell.x, cell.y, cell.width, cell.height);
    context.clip();
    context.drawImage(item.image.source, cell.x + rect.x, cell.y + rect.y, rect.width, rect.height);
    context.restore();
  }
  return canvas;
}

function disposeItems(items: CollageItem[]): void {
  for (const item of items) item.image.release();
}

export default function CollageTool() {
  const [items, setItems] = useState<CollageItem[]>([]);
  const [options, setOptions] = useState<CollageOptions>(DEFAULT_COLLAGE_OPTIONS);
  const [background, setBackground] = useState("#0c100f");
  const [format, setFormat] = useState<ExportMime>("image/png");
  const [quality, setQuality] = useState(0.9);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CollageResult | null>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const itemsRef = useRef<CollageItem[]>([]);
  const nextId = useRef(1);

  // Release decoded bitmaps when the tool unmounts.
  useEffect(
    () => () => {
      disposeItems(itemsRef.current);
      itemsRef.current = [];
    },
    [],
  );

  const commitItems = useCallback((next: CollageItem[]) => {
    const previous = itemsRef.current;
    itemsRef.current = next;
    setItems(next);
    // Release images from the outgoing list that are not part of the new one.
    const keep = new Set(next.map((item) => item.id));
    for (const item of previous) {
      if (!keep.has(item.id)) item.image.release();
    }
    return previous;
  }, []);

  const loadFiles = useCallback(
    async (files: File[], replace: boolean) => {
      const imageFiles = files.filter(isImageFile);
      if (imageFiles.length === 0) {
        setError("Choose image files — JPEG, PNG, WebP, GIF, BMP, AVIF or SVG.");
        return;
      }
      const current = replace ? [] : itemsRef.current;
      if (current.length + imageFiles.length > COLLAGE_MAX_IMAGES) {
        setError(
          `A collage holds up to ${COLLAGE_MAX_IMAGES} images. ${
            replace ? `Pick ${COLLAGE_MAX_IMAGES} or fewer.` : `Remove some or add only ${Math.max(0, COLLAGE_MAX_IMAGES - current.length)} more.`
          }`,
        );
        return;
      }

      const run = startToolRun(meta.slug, "decoding collage images");
      const decoded: CollageItem[] = [];
      const releaseDecoded = () => {
        for (const item of decoded) item.image.release();
      };
      run.onCancel(releaseDecoded);
      setError(null);
      try {
        for (const file of imageFiles) {
          const image = await decodeImage(file);
          run.guard();
          decoded.push({
            id: nextId.current++,
            name: file.name,
            size: file.size,
            width: image.width,
            height: image.height,
            image,
          });
        }
        run.guard();
        const keepBack = replace ? [] : itemsRef.current;
        commitItems([...keepBack, ...decoded]);
        decoded.length = 0;
        setResult(null);
      } catch (caught) {
        releaseDecoded();
        if (isRunCancelled(caught) || run.cancelled) return;
        setError(errorMessage(caught));
      } finally {
        run.finish();
      }
    },
    [commitItems],
  );

  const handleSample = async () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "preparing sample images");
    setSampleBusy(true);
    setError(null);
    try {
      const files = await createSampleCollageImages();
      run.guard();
      await loadFiles(files, true);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  const removeItem = (id: number) => {
    commitItems(itemsRef.current.filter((item) => item.id !== id));
    setResult(null);
  };

  const clearAll = () => {
    commitItems([]);
    setResult(null);
    setError(null);
  };

  const planResult = useMemo(() => {
    if (items.length === 0) return { plan: null as CollagePlan | null, message: null as string | null };
    try {
      return {
        plan: planCollage(
          items.map((item) => ({ width: item.width, height: item.height })),
          options,
        ),
        message: null,
      };
    } catch (caught) {
      return { plan: null, message: errorMessage(caught) };
    }
  }, [items, options]);

  const plan = planResult.plan;

  // Live preview at a comfortable size; avoids re-encoding until export.
  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas) return;
    if (!plan || items.length === 0) {
      const context = canvas.getContext("2d");
      context?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    const scale = Math.min(1, 760 / plan.width, 560 / plan.height);
    const rendered = renderCollage(plan, items, options, background, scale);
    canvas.width = rendered.width;
    canvas.height = rendered.height;
    const context = canvas.getContext("2d");
    context?.clearRect(0, 0, canvas.width, canvas.height);
    context?.drawImage(rendered, 0, 0);
  }, [plan, items, options, background]);

  const exportCollage = async () => {
    if (!plan || busy) return;
    const run = startToolRun(meta.slug, "exporting the collage");
    setBusy(true);
    setError(null);
    try {
      const canvas = renderCollage(plan, items, options, background, 1);
      run.guard();
      const blob = await encodeCanvas(canvas, format, quality);
      run.guard();
      const name = `allforone-collage.${exportFormat(format).extension}`;
      setResult({ blob, name, width: canvas.width, height: canvas.height });
      downloadBlob(blob, name);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  const selectedFormat = exportFormat(format);
  const remaining = COLLAGE_MAX_IMAGES - items.length;

  return (
    <ToolFrame meta={meta}>
      {items.length === 0 ? (
        <div className="mx-auto max-w-2xl">
          <ToolDrop
            accept={ACCEPT_IMAGE_FILES}
            multiple
            onFiles={(files) => void loadFiles(files, true)}
            title="Drop images to collage"
            hint={`Up to ${COLLAGE_MAX_IMAGES} images · JPEG · PNG · WebP · GIF · BMP · AVIF · SVG`}
            onSample={() => void handleSample()}
            sampleLabel="Try four sample pictures"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            Arrange them into a grid, a row or a column, then export one PNG, JPEG or WebP — up to{" "}
            {COLLAGE_MAX_SIDE.toLocaleString("en-GB")} px on the longest side.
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
            <section className="panel overflow-hidden" aria-label="Collage preview">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-8 w-8 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                    <Grid2x2 size={15} aria-hidden="true" />
                  </span>
                  <div>
                    <p className="field-label">Collage preview</p>
                    <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                      {items.length} of {COLLAGE_MAX_IMAGES} images
                      {plan ? ` · ${plan.width} × ${plan.height} px` : ""}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost px-2.5 py-1.5 text-[12px]"
                  onClick={clearAll}
                >
                  <Trash2 size={13} aria-hidden="true" />
                  Clear all
                </button>
              </div>
              {plan ? (
                <div className="flex items-center justify-center bg-[#050807] p-4 sm:p-6">
                  <canvas
                    ref={previewRef}
                    data-testid="collage-preview"
                    className="block h-auto max-h-[560px] w-auto max-w-full rounded-[2px] shadow-[0_18px_40px_-20px_rgba(0,0,0,0.9)]"
                    aria-label={`Collage preview, ${plan.width} by ${plan.height} pixels`}
                  />
                </div>
              ) : (
                <div className="px-4 py-6 sm:px-5">
                  <Notice tone="error">{planResult.message ?? "Couldn't lay out this collage."}</Notice>
                </div>
              )}
            </section>

            <section className="panel overflow-hidden" aria-label="Images in this collage">
              <div className="flex items-center justify-between gap-3 border-b border-rule-soft px-4 py-2.5">
                <p className="field-label">Images</p>
                <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {remaining > 0 ? `${remaining} more allowed` : "Limit reached"}
                </span>
              </div>
              <ul className="max-h-[230px] divide-y divide-rule-soft overflow-y-auto">
                {items.map((item, index) => (
                  <li
                    key={item.id}
                    className="flex items-center gap-3 px-4 py-2.5"
                    data-collage-item={index}
                  >
                    <span className="w-5 shrink-0 text-right font-mono text-[10px] tabular-nums text-mute" aria-hidden="true">
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-paper" title={item.name}>
                        {item.name}
                      </p>
                      <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                        {item.width} × {item.height} px · {formatBytes(item.size)}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost shrink-0 px-2 py-1.5"
                      onClick={() => removeItem(item.id)}
                      aria-label={`Remove ${item.name}`}
                      title={`Remove ${item.name}`}
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            <ToolDrop
              accept={ACCEPT_IMAGE_FILES}
              multiple
              compact
              onFiles={(files) => void loadFiles(files, false)}
              title="Add more images"
              hint={remaining > 0 ? `Drop them here · ${remaining} more allowed` : "Remove an image first to add another"}
              icon={<Sparkles size={17} aria-hidden="true" />}
            />
          </div>

          <aside className="flex flex-col gap-4">
            <section className="panel p-4 sm:p-5">
              <p className="field-label">Layout</p>
              <div className="seg mt-2 grid-cols-3" role="group" aria-label="Collage layout">
                {LAYOUTS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className="seg-btn"
                    aria-pressed={options.layout === option.id}
                    onClick={() => setOptions((current) => ({ ...current, layout: option.id }))}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <p className="hint">
                {options.layout === "grid"
                  ? "Square cells in rows; cover crops to fill, contain pads with the background colour."
                  : options.layout === "row"
                    ? "Every image shares one height, side by side, keeping its own aspect ratio."
                    : "Every image shares one width, stacked top to bottom, keeping its own aspect ratio."}
              </p>

              {options.layout === "grid" && (
                <>
                  <div className="mt-4 flex items-baseline justify-between gap-3">
                    <label htmlFor="collage-columns" className="field-label">
                      Columns
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-mute">{options.columns}</span>
                  </div>
                  <input
                    id="collage-columns"
                    type="range"
                    min={1}
                    max={6}
                    step={1}
                    value={options.columns}
                    onChange={(event) =>
                      setOptions((current) => ({ ...current, columns: Number(event.target.value) }))
                    }
                    className="range mt-1.5"
                  />
                  <div className="mt-3 flex items-baseline justify-between gap-3">
                    <label htmlFor="collage-cell" className="field-label">
                      Cell size
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-mute">{options.cell} px</span>
                  </div>
                  <input
                    id="collage-cell"
                    type="range"
                    min={160}
                    max={1200}
                    step={20}
                    value={options.cell}
                    onChange={(event) => setOptions((current) => ({ ...current, cell: Number(event.target.value) }))}
                    className="range mt-1.5"
                  />

                  <p className="field-label mt-4">Cell fit</p>
                  <div className="seg mt-2 grid-cols-2" role="group" aria-label="Cell fit">
                    {FITS.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        className="seg-btn"
                        aria-pressed={options.fit === option.id}
                        onClick={() => setOptions((current) => ({ ...current, fit: option.id }))}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </>
              )}

              {options.layout === "row" && (
                <>
                  <div className="mt-4 flex items-baseline justify-between gap-3">
                    <label htmlFor="collage-join" className="field-label">
                      Common height
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-mute">{options.join} px</span>
                  </div>
                  <input
                    id="collage-join"
                    type="range"
                    min={160}
                    max={1600}
                    step={20}
                    value={options.join}
                    onChange={(event) => setOptions((current) => ({ ...current, join: Number(event.target.value) }))}
                    className="range mt-1.5"
                  />
                </>
              )}

              {options.layout === "column" && (
                <>
                  <div className="mt-4 flex items-baseline justify-between gap-3">
                    <label htmlFor="collage-join" className="field-label">
                      Common width
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-mute">{options.join} px</span>
                  </div>
                  <input
                    id="collage-join"
                    type="range"
                    min={160}
                    max={1600}
                    step={20}
                    value={options.join}
                    onChange={(event) => setOptions((current) => ({ ...current, join: Number(event.target.value) }))}
                    className="range mt-1.5"
                  />
                </>
              )}

              <div className="mt-4 grid grid-cols-2 gap-4">
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor="collage-gap" className="field-label">
                      Gap
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-mute">{options.gap} px</span>
                  </div>
                  <input
                    id="collage-gap"
                    type="range"
                    min={0}
                    max={96}
                    step={2}
                    value={options.gap}
                    onChange={(event) => setOptions((current) => ({ ...current, gap: Number(event.target.value) }))}
                    className="range mt-1.5"
                  />
                </div>
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor="collage-padding" className="field-label">
                      Padding
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-mute">{options.padding} px</span>
                  </div>
                  <input
                    id="collage-padding"
                    type="range"
                    min={0}
                    max={96}
                    step={2}
                    value={options.padding}
                    onChange={(event) =>
                      setOptions((current) => ({ ...current, padding: Number(event.target.value) }))
                    }
                    className="range mt-1.5"
                  />
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between gap-3">
                <div>
                  <label htmlFor="collage-background" className="field-label">
                    Background
                  </label>
                  <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.1em] text-mute">{background}</p>
                </div>
                <input
                  id="collage-background"
                  type="color"
                  value={background}
                  onChange={(event) => setBackground(event.target.value)}
                  className="h-9 w-12 cursor-pointer rounded-[3px] border border-rule bg-ink p-1"
                />
              </div>

              <p className="field-label mt-5">Export format</p>
              <div className="seg mt-2 grid-cols-3" role="group" aria-label="Export format">
                {EXPORT_FORMATS.map((option) => (
                  <button
                    key={option.mime}
                    type="button"
                    className="seg-btn"
                    aria-pressed={format === option.mime}
                    onClick={() => setFormat(option.mime)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              {!selectedFormat.lossless && (
                <>
                  <div className="mt-3 flex items-baseline justify-between gap-3">
                    <label htmlFor="collage-quality" className="field-label">
                      Quality
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-mute">
                      {Math.round(quality * 100)}
                    </span>
                  </div>
                  <input
                    id="collage-quality"
                    type="range"
                    min={0.4}
                    max={1}
                    step={0.01}
                    value={quality}
                    onChange={(event) => setQuality(Number(event.target.value))}
                    className="range mt-1.5"
                  />
                </>
              )}

              <button
                type="button"
                className="btn btn-primary mt-5 w-full"
                onClick={() => void exportCollage()}
                disabled={busy || !plan}
              >
                {busy ? (
                  <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Download size={16} strokeWidth={2.3} aria-hidden="true" />
                )}
                {busy ? "Rendering the collage…" : `Export collage (.${selectedFormat.extension})`}
              </button>
              <p className="mt-2 text-center font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                {plan ? `${plan.width} × ${plan.height} px · runs on your device` : "Adjust the layout to continue"}
              </p>
            </section>

            {result && (
              <section className="panel overflow-hidden" aria-label="Saved collage">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="field-label">Last export</p>
                    <p className="mt-1 break-all font-mono text-[11.5px] text-paper-dim">
                      {result.name} · {result.width} × {result.height} px · {formatBytes(result.blob.size)}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary shrink-0 px-3 py-2 text-[12.5px]"
                    onClick={() => downloadBlob(result.blob, result.name)}
                  >
                    <Download size={14} aria-hidden="true" />
                    Save again
                  </button>
                </div>
              </section>
            )}

            {error && <Notice tone="error">{error}</Notice>}

            <Notice tone="info">
              <p className="font-medium">Stays in this tab</p>
              <p className="mt-1 text-paper-dim">
                Images are decoded locally and drawn onto a canvas; nothing is uploaded. Output is capped at{" "}
                {COLLAGE_MAX_SIDE.toLocaleString("en-GB")} px on the longest side, so very wide rows or columns are
                scaled down to fit. JPEG and WebP are lossy; PNG keeps crisp edges.
              </p>
            </Notice>
          </aside>
        </div>
      )}
    </ToolFrame>
  );
}
