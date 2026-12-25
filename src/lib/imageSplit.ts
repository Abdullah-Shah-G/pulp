/**
 * Pure tile planning for the image splitter: divide an image into a grid of
 * columns × rows (or fixed-size tiles) with an optional overlap, and name each
 * tile. No DOM APIs so the geometry is unit-tested in Node.
 */

export interface SplitOptions {
  /** Grid columns (>= 1) — ignored when `tileWidth` is set. */
  columns: number;
  /** Grid rows (>= 1) — ignored when `tileHeight` is set. */
  rows: number;
  /** Fixed tile width in pixels; 0 or unset uses the column grid. */
  tileWidth?: number;
  /** Fixed tile height in pixels; 0 or unset uses the row grid. */
  tileHeight?: number;
  /** Overlap between neighbouring tiles in pixels (>= 0). */
  overlap?: number;
}

export interface Tile {
  index: number;
  column: number;
  row: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export const MAX_TILES = 200;
const MIN_TILE = 8;

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

/** Work out the grid positions and sizes of every tile. */
export function planTiles(imageWidth: number, imageHeight: number, options: SplitOptions): Tile[] {
  const width = Math.max(1, Math.floor(imageWidth));
  const height = Math.max(1, Math.floor(imageHeight));
  const overlap = Math.max(0, Math.min(clampInt(options.overlap ?? 0, 0, 100_000), Math.floor(Math.min(width, height) / 2)));

  const fixedX = Boolean(options.tileWidth && options.tileWidth > 0);
  const fixedY = Boolean(options.tileHeight && options.tileHeight > 0);
  const gridColumns = clampInt(options.columns || 1, 1, 64);
  const gridRows = clampInt(options.rows || 1, 1, 64);

  // Tile size: fixed pixels when given, otherwise the grid cell size (rounded up so the grid covers the image).
  const tileWidth = fixedX ? clampInt(options.tileWidth!, MIN_TILE, width) : Math.max(MIN_TILE, Math.ceil(width / gridColumns));
  const tileHeight = fixedY ? clampInt(options.tileHeight!, MIN_TILE, height) : Math.max(MIN_TILE, Math.ceil(height / gridRows));

  // Axis breakdown: fixed tiles step by (tile − overlap); grid cells split the
  // image evenly at rounded boundaries (no overlap unless the caller adds it).
  const axis = (length: number, fixed: boolean, tile: number, cells: number) => {
    if (!fixed) {
      if (overlap === 0) {
        const starts = Array.from({ length: cells }, (_, index) => Math.round((index * length) / cells));
        const ends = Array.from({ length: cells }, (_, index) => Math.round(((index + 1) * length) / cells));
        return { count: cells, start: (index: number) => starts[index]!, size: (index: number) => Math.max(1, ends[index]! - starts[index]!) };
      }
      // Grid with overlap: step shrinks by the overlap.
      const step = Math.max(1, Math.ceil(length / cells) - overlap);
      const count = Math.max(1, Math.ceil((length - overlap) / step));
      const cell = Math.max(MIN_TILE, Math.ceil(length / cells));
      return { count, start: (index: number) => Math.min(index * step, Math.max(0, length - cell)), size: (index: number) => Math.min(cell, length - Math.min(index * step, Math.max(0, length - cell))) };
    }
    const step = Math.max(1, tile - overlap);
    const count = Math.max(1, Math.ceil((length - overlap) / step));
    const start = (index: number) => Math.min(index * step, Math.max(0, length - Math.min(tile, length)));
    const size = (index: number) => Math.min(tile, length - start(index));
    return { count, start, size };
  };

  const cols = axis(width, fixedX, tileWidth, gridColumns);
  const rows = axis(height, fixedY, tileHeight, gridRows);

  const tiles: Tile[] = [];
  for (let row = 0; row < rows.count; row += 1) {
    for (let column = 0; column < cols.count; column += 1) {
      if (tiles.length >= MAX_TILES) return tiles;
      const w = cols.size(column);
      const h = rows.size(row);
      tiles.push({ index: tiles.length + 1, column, row, x: cols.start(column), y: rows.start(row), width: w, height: h });
    }
  }
  return tiles;
}

/** Human summary of the grid, e.g. "3 × 2 grid · 6 tiles · 1000 × 1125 px each". */
export function describeTiles(tiles: Tile[]): string {
  if (tiles.length === 0) return "No tiles";
  const columns = Math.max(...tiles.map((tile) => tile.column)) + 1;
  const rows = Math.max(...tiles.map((tile) => tile.row)) + 1;
  const widths = tiles.map((tile) => tile.width);
  const heights = tiles.map((tile) => tile.height);
  const minW = Math.min(...widths);
  const maxW = Math.max(...widths);
  const minH = Math.min(...heights);
  const maxH = Math.max(...heights);
  const w = minW === maxW ? `${maxW}` : `${minW}–${maxW}`;
  const h = minH === maxH ? `${maxH}` : `${minH}–${maxH}`;
  const size = minW === maxW && minH === maxH ? `${maxW} × ${maxH} px each` : `${w} × ${h} px`;
  return `${columns} × ${rows} grid · ${tiles.length} tile${tiles.length === 1 ? "" : "s"} · ${size}`;
}

/** Zero-padded tile name, e.g. `photo-r2-c3.png` (1-based row/column). */
export function tileName(stem: string, tile: Tile, extension: string, total: number): string {
  const pad = total >= 100 ? 3 : 2;
  return `${stem}-r${String(tile.row + 1).padStart(pad, "0")}-c${String(tile.column + 1).padStart(pad, "0")}.${extension}`;
}

/** Source rectangle for drawing one tile onto a canvas. */
export function tileRect(tile: Tile): { sx: number; sy: number; sw: number; sh: number } {
  return { sx: tile.x, sy: tile.y, sw: tile.width, sh: tile.height };
}
