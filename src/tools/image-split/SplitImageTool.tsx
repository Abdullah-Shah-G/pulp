import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Grid2x2, LoaderCircle, RotateCcw, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { decodeImage, type DecodedImage } from "../../lib/decode";
import { downloadBlob, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { ACCEPT_IMAGE_FILES, EXPORT_FORMATS, createCanvas, encodeCanvas, exportFormat, type ExportMime } from "../../lib/imageOps";
import { MAX_TILES, describeTiles, planTiles, tileName, tileRect } from "../../lib/imageSplit";
import { createSamplePhoto } from "../../lib/sample";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { buildZip } from "../../lib/zip";
import { getTool } from "../registry";

const meta = getTool("image-split")!;

interface SourceState {
  name: string;
  size: number;
  image: DecodedImage;
  width: number;
  height: number;
}

const GRID_PRESETS = [
  { columns: 2, rows: 2, label: "2 × 2" },
  { columns: 3, rows: 3, label: "3 × 3" },
  { columns: 3, rows: 2, label: "3 × 2" },
  { columns: 4, rows: 4, label: "4 × 4" },
] as const;

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong while reading this image.";
}

export default function SplitImageTool() {
  const [source, setSource] = useState<SourceState | null>(null);
  const [columns, setColumns] = useState(3);
  const [rows, setRows] = useState(3);
  const [fixedSize, setFixedSize] = useState(false);
  const [tileWidth, setTileWidth] = useState(800);
  const [tileHeight, setTileHeight] = useState(800);
  const [overlap, setOverlap] = useState(0);
  const [mime, setMime] = useState<ExportMime>("image/png");
  const [quality, setQuality] = useState(0.92);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ name: string; size: number; tiles: number } | null>(null);

  const overlayRef = useRef<HTMLCanvasElement>(null);
  const sourceRef = useRef<SourceState | null>(null);

  useEffect(
    () => () => {
      sourceRef.current?.image.release();
    },
    [],
  );

  const loadFile = useCallback(async (file: Blob & { name?: string }) => {
    const run = startToolRun(meta.slug, "reading an image");
    setError(null);
    setSaved(null);
    let decoded: DecodedImage | undefined;
    try {
      decoded = await decodeImage(file);
      run.guard();
      if (decoded.width * decoded.height > 100_000_000) throw new Error("This image is larger than 100 megapixels. Resize it first, then split it.");
      sourceRef.current?.image.release();
      const next: SourceState = { name: file.name ?? "image", size: file.size, image: decoded, width: decoded.width, height: decoded.height };
      decoded = undefined;
      sourceRef.current = next;
      setSource(next);
      setFixedSize(false);
      setOverlap(0);
    } catch (caught) {
      decoded?.release();
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
    }
  }, []);

  const handleFiles = useCallback(
    (files: File[]) => {
      const file = files[0];
      if (file) void loadFile(file);
    },
    [loadFile],
  );

  const handleSample = useCallback(async () => {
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
  }, [loadFile, sampleBusy]);

  const options = fixedSize ? { columns: 1, rows: 1, tileWidth, tileHeight, overlap } : { columns, rows, overlap };
  const tiles = useMemo(() => (source ? planTiles(source.width, source.height, options) : []), [source, columns, rows, fixedSize, tileWidth, tileHeight, overlap]); // eslint-disable-line react-hooks/exhaustive-deps
  const truncated = tiles.length >= MAX_TILES && source !== null && planTiles(source.width, source.height, { ...options, overlap: 0 }).length > MAX_TILES;

  // Draw the photo with a grid overlay showing the tile boundaries.
  useEffect(() => {
    const canvas = overlayRef.current;
    if (!canvas || !source) return;
    const maxWidth = 900;
    const maxHeight = 600;
    const scale = Math.min(1, maxWidth / source.width, maxHeight / source.height);
    const width = Math.max(1, Math.round(source.width * scale));
    const height = Math.max(1, Math.round(source.height * scale));
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, width, height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(source.image.source, 0, 0, width, height);
    // Dim everything outside the tile rects only when there's overlap (so the overlap areas stay visible).
    context.save();
    context.lineWidth = 1.5;
    context.strokeStyle = "#ff5a36";
    context.fillStyle = "rgba(255, 90, 54, 0.14)";
    for (const tile of tiles) {
      const x = tile.x * scale;
      const y = tile.y * scale;
      const w = tile.width * scale;
      const h = tile.height * scale;
      if (overlap > 0) context.fillRect(x, y, w, h);
      context.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
    }
    context.restore();
  }, [source, tiles, overlap]);

  const renderTile = (state: SourceState, tile: ReturnType<typeof planTiles>[number]): HTMLCanvasElement => {
    const canvas = createCanvas(tile.width, tile.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The browser did not provide a 2D canvas context.");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    const rect = tileRect(tile);
    context.drawImage(state.image.source, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, tile.width, tile.height);
    return canvas;
  };

  const handleSplit = async () => {
    if (!source || busy || tiles.length === 0) return;
    const run = startToolRun(meta.slug, "splitting the image into tiles");
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const stem = safeStem(source.name, "image");
      const extension = exportFormat(mime).extension;
      if (tiles.length === 1) {
        setProgress("Rendering the single tile…");
        await new Promise((resolve) => setTimeout(resolve, 0));
        run.guard();
        const canvas = renderTile(source, tiles[0]!);
        if (mime === "image/jpeg") {
          const flat = createCanvas(canvas.width, canvas.height);
          const context = flat.getContext("2d");
          if (!context) throw new Error("The browser did not provide a 2D canvas context.");
          context.fillStyle = "#ffffff";
          context.fillRect(0, 0, flat.width, flat.height);
          context.drawImage(canvas, 0, 0);
          const blob = await encodeCanvas(flat, mime, quality);
          run.guard();
          const name = tileName(stem, tiles[0]!, extension, 1);
          downloadBlob(blob, name);
          setSaved({ name, size: blob.size, tiles: 1 });
          return;
        }
        const blob = await encodeCanvas(canvas, mime, quality);
        run.guard();
        const name = tileName(stem, tiles[0]!, extension, 1);
        downloadBlob(blob, name);
        setSaved({ name, size: blob.size, tiles: 1 });
        return;
      }
      const entries: Array<{ name: string; blob: Blob }> = [];
      for (let index = 0; index < tiles.length; index += 1) {
        run.guard();
        const tile = tiles[index]!;
        setProgress(`Rendering tile ${index + 1} of ${tiles.length}…`);
        if (index % 4 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
        run.guard();
        const canvas = renderTile(source, tile);
        let output = canvas;
        if (mime === "image/jpeg") {
          output = createCanvas(canvas.width, canvas.height);
          const context = output.getContext("2d");
          if (!context) throw new Error("The browser did not provide a 2D canvas context.");
          context.fillStyle = "#ffffff";
          context.fillRect(0, 0, output.width, output.height);
          context.drawImage(canvas, 0, 0);
        }
        const blob = await encodeCanvas(output, mime, quality);
        run.guard();
        entries.push({ name: tileName(stem, tile, extension, tiles.length), blob });
        canvas.width = 0;
        canvas.height = 0;
        output.width = 0;
      }
      setProgress("Zipping the tiles…");
      await new Promise((resolve) => setTimeout(resolve, 0));
      run.guard();
      const zip = await buildZip(entries);
      run.guard();
      const name = `${stem}-tiles-${tiles.length}.zip`;
      downloadBlob(zip, name);
      setSaved({ name, size: zip.size, tiles: tiles.length });
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(errorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) {
        setBusy(false);
        setProgress(null);
      }
    }
  };

  const clearSource = () => {
    sourceRef.current?.image.release();
    sourceRef.current = null;
    setSource(null);
    setError(null);
    setSaved(null);
  };

  const format = exportFormat(mime);

  return (
    <ToolFrame meta={meta}>
      {!source ? (
        <div className="mx-auto max-w-2xl">
          <ToolDrop
            accept={ACCEPT_IMAGE_FILES}
            onFiles={handleFiles}
            title="Drop a photo to split into tiles"
            hint="Grid 2×2 to 8×8 · fixed pixel tiles · overlap · PNG/JPEG/WebP · ZIP download · up to 100 MP"
            onSample={() => void handleSample()}
            sampleLabel="Try it with a sample photo"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            A preview grid marks every tile before you split; tiles are rendered at full resolution and bundled into a ZIP. Nothing is uploaded.
          </p>
          {error && (
            <Notice tone="error" className="mt-4">
              {error}
            </Notice>
          )}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(300px,0.8fr)]">
          <section className="panel overflow-hidden" aria-label="Split preview">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-semibold text-paper" title={source.name}>
                  {source.name}
                </p>
                <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {source.width} × {source.height} px · {formatBytes(source.size)}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="btn btn-ghost px-2.5 py-1.5"
                  onClick={() => {
                    setColumns(3);
                    setRows(3);
                    setFixedSize(false);
                    setTileWidth(800);
                    setTileHeight(800);
                    setOverlap(0);
                    setSaved(null);
                  }}
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  Reset
                </button>
                <button type="button" className="btn btn-ghost px-2.5 py-1.5" onClick={clearSource} aria-label="Choose a different photo" title="Choose a different photo" data-testid="split-reset">
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="flex min-h-[300px] items-center justify-center bg-[#050807] p-4 sm:p-6">
              <canvas ref={overlayRef} className="block h-auto max-h-[600px] w-auto max-w-full rounded-[3px]" aria-label="Split preview with tile grid" data-testid="split-preview" />
            </div>
            <p className="border-t border-rule-soft px-4 py-2.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-mute" data-testid="split-summary">
              {describeTiles(tiles)}
              {truncated ? ` — capped at the first ${MAX_TILES} tiles` : ""}
            </p>
          </section>

          <aside className="flex flex-col gap-4">
            <section className="panel p-4 sm:p-5">
              <div className="flex items-center gap-2">
                <Grid2x2 size={15} className="text-flame" aria-hidden="true" />
                <p className="field-label">Split grid</p>
              </div>

              <p className="field-label mt-3">Preset</p>
              <div className="seg mt-2 grid-cols-4" role="group" aria-label="Grid preset">
                {GRID_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className="seg-btn"
                    aria-pressed={!fixedSize && columns === preset.columns && rows === preset.rows}
                    onClick={() => {
                      setFixedSize(false);
                      setColumns(preset.columns);
                      setRows(preset.rows);
                      setSaved(null);
                    }}
                    data-testid={`split-preset-${preset.columns}x${preset.rows}`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="mt-3">
                <button
                  type="button"
                  className={`btn w-full px-3 py-2 text-[12.5px] ${fixedSize ? "btn-primary" : "btn-secondary"}`}
                  aria-pressed={fixedSize}
                  onClick={() => {
                    setFixedSize((value) => !value);
                    setSaved(null);
                  }}
                  data-testid="split-fixed-toggle"
                >
                  {fixedSize ? "Using fixed pixel tiles — switch to grid" : `Switch to fixed pixel tiles (${tileWidth} × ${tileHeight} px)`}
                </button>
              </div>

              {!fixedSize ? (
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="split-columns" className="field-label block">
                      Columns
                    </label>
                    <input
                      id="split-columns"
                      type="number"
                      min={1}
                      max={16}
                      value={columns}
                      onChange={(event) => {
                        setColumns(Math.max(1, Math.min(16, Math.round(Number(event.target.value) || 1))));
                        setSaved(null);
                      }}
                      className="input-dark mt-1.5 w-full font-mono text-[13px]"
                      data-testid="split-columns"
                    />
                  </div>
                  <div>
                    <label htmlFor="split-rows" className="field-label block">
                      Rows
                    </label>
                    <input
                      id="split-rows"
                      type="number"
                      min={1}
                      max={16}
                      value={rows}
                      onChange={(event) => {
                        setRows(Math.max(1, Math.min(16, Math.round(Number(event.target.value) || 1))));
                        setSaved(null);
                      }}
                      className="input-dark mt-1.5 w-full font-mono text-[13px]"
                      data-testid="split-rows"
                    />
                  </div>
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="split-tile-width" className="field-label block">
                      Tile width (px)
                    </label>
                    <input
                      id="split-tile-width"
                      type="number"
                      min={8}
                      value={tileWidth}
                      onChange={(event) => {
                        setTileWidth(Math.max(8, Math.round(Number(event.target.value) || 8)));
                        setSaved(null);
                      }}
                      className="input-dark mt-1.5 w-full font-mono text-[13px]"
                      data-testid="split-tile-width"
                    />
                  </div>
                  <div>
                    <label htmlFor="split-tile-height" className="field-label block">
                      Tile height (px)
                    </label>
                    <input
                      id="split-tile-height"
                      type="number"
                      min={8}
                      value={tileHeight}
                      onChange={(event) => {
                        setTileHeight(Math.max(8, Math.round(Number(event.target.value) || 8)));
                        setSaved(null);
                      }}
                      className="input-dark mt-1.5 w-full font-mono text-[13px]"
                      data-testid="split-tile-height"
                    />
                  </div>
                </div>
              )}

              <div className="mt-4">
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor="split-overlap" className="text-[12.5px] text-paper-dim">
                    Overlap between tiles
                  </label>
                  <span className="font-mono text-[12px] tabular-nums text-paper">{overlap} px</span>
                </div>
                <input
                  id="split-overlap"
                  type="range"
                  min={0}
                  max={Math.max(10, Math.min(400, Math.floor(Math.min(source.width, source.height) / 2)))}
                  step={10}
                  value={Math.min(overlap, Math.max(10, Math.min(400, Math.floor(Math.min(source.width, source.height) / 2))))}
                  onChange={(event) => {
                    setOverlap(Number(event.currentTarget.value));
                    setSaved(null);
                  }}
                  className="range mt-1"
                  data-testid="split-overlap"
                />
                <p className="hint mt-1">Adds a shared strip to neighbouring tiles (for trimming errors in print) — 0 leaves clean cuts.</p>
              </div>

              <div className="mt-4 rounded-[3px] border border-rule bg-ink-2/50 px-3 py-2.5 text-[12px] leading-relaxed text-paper-dim" data-testid="split-plan">
                <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">Output</p>
                <p className="mt-1 text-paper">{describeTiles(tiles)}</p>
                <p className="mt-0.5 font-mono text-[10.5px] text-mute">
                  {tiles.length === 1 ? "One tile downloads as an image" : `${tiles.length} tiles download together as one ZIP`}
                </p>
                {truncated && <p className="mt-1.5 text-amber">The grid would produce more than {MAX_TILES} tiles; only the first {MAX_TILES} are kept. Raise the tile size or lower the grid.</p>}
              </div>

              <p className="field-label mt-5">Export format</p>
              <div className="seg mt-2 grid-cols-3" role="group" aria-label="Export format">
                {EXPORT_FORMATS.map((entry) => (
                  <button key={entry.mime} type="button" className="seg-btn" aria-pressed={mime === entry.mime} onClick={() => setMime(entry.mime)} data-testid={`split-format-${entry.mime.split("/")[1]}`}>
                    {entry.label}
                  </button>
                ))}
              </div>
              <div className="mt-4">
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor="split-quality" className="text-[12px] text-paper-dim">
                    Quality
                  </label>
                  <span className="font-mono text-[12px] tabular-nums text-paper">{format.lossless ? "Lossless" : `${Math.round(quality * 100)} / 100`}</span>
                </div>
                <input id="split-quality" type="range" min={10} max={100} step={1} value={Math.round(quality * 100)} disabled={format.lossless} onChange={(event) => setQuality(Number(event.target.value) / 100)} className={`range mt-1 ${format.lossless ? "opacity-40" : ""}`} />
              </div>

              <button type="button" className="btn btn-primary mt-5 w-full" onClick={() => void handleSplit()} disabled={busy || tiles.length === 0} data-testid="split-run">
                {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <Download size={16} strokeWidth={2.3} aria-hidden="true" />}
                {busy ? "Rendering tiles…" : tiles.length === 1 ? "Download tile" : `Split & download ${tiles.length} tiles (ZIP)`}
              </button>
              {progress && (
                <p className="mt-2 text-center font-mono text-[10.5px] uppercase tracking-[0.1em] text-amber" data-testid="split-progress">
                  {progress}
                </p>
              )}
              {saved && (
                <div className="mt-3 rounded-[3px] border border-mint/35 bg-mint/5 px-3 py-2 text-[11.5px] text-mint" data-testid="split-saved">
                  Saved {saved.name} · {formatBytes(saved.size)} · {saved.tiles} tile{saved.tiles === 1 ? "" : "s"}
                </div>
              )}
            </section>

            {error && <Notice tone="error">{error}</Notice>}

            <Notice tone="warn">
              <p className="font-medium">Honest notes</p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
                <li>Grid boundaries are rounded to whole pixels; when the size doesn&apos;t divide evenly the edge tiles differ by one pixel. Fixed-size tiles crop the last row/column at the image edge.</li>
                <li>The preview is a scaled-down copy — the tiles are cut from the full-resolution image.</li>
                <li>One tile downloads as a single image; two or more are bundled into a ZIP named <code className="font-mono text-[11px]">…-tiles-N.zip</code>. JPEG flattens transparency onto white.</li>
                <li>Caps: {MAX_TILES} tiles, 16 × 16 grid, 100 MP input. Everything runs in this tab.</li>
              </ul>
            </Notice>
          </aside>
        </div>
      )}
    </ToolFrame>
  );
}
