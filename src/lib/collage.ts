/**
 * Layout maths for the local image collage tool. Pure geometry: where each
 * image sits in grid / row / column layouts, and how an image is fitted into
 * its cell (cover crops, contain pads).
 */

export type CollageLayout = "grid" | "row" | "column";
export type CollageFit = "cover" | "contain";

export interface CollageSource {
  width: number;
  height: number;
}

export interface CollageOptions {
  layout: CollageLayout;
  /** Grid columns (1–6). */
  columns: number;
  /** Grid cell size in pixels (square cells). */
  cell: number;
  /** Common height for a row, or common width for a column. */
  join: number;
  gap: number;
  padding: number;
  fit: CollageFit;
}

export interface CollageCell {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CollagePlan {
  width: number;
  height: number;
  cells: CollageCell[];
}

export interface DrawRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const COLLAGE_MAX_SIDE = 6000;
export const COLLAGE_MAX_IMAGES = 12;

export const DEFAULT_COLLAGE_OPTIONS: CollageOptions = {
  layout: "grid",
  columns: 2,
  cell: 640,
  join: 900,
  gap: 24,
  padding: 24,
  fit: "cover",
};

/** Plan the canvas and cell rectangles for a set of image dimensions. */
export function planCollage(sources: CollageSource[], options: CollageOptions): CollagePlan {
  if (sources.length === 0) throw new Error("Add at least one image to build a collage.");
  if (sources.length > COLLAGE_MAX_IMAGES) {
    throw new Error(`Use up to ${COLLAGE_MAX_IMAGES} images in one collage — split bigger batches.`);
  }
  for (const source of sources) {
    if (!(source.width > 0) || !(source.height > 0)) throw new Error("An image has an invalid size.");
  }
  const gap = Math.max(0, Math.round(options.gap));
  const padding = Math.max(0, Math.round(options.padding));
  const cells: CollageCell[] = [];
  let width: number;
  let height: number;

  if (options.layout === "grid") {
    const columns = Math.max(1, Math.min(6, Math.floor(options.columns)));
    const cell = Math.max(16, Math.round(options.cell));
    const rows = Math.ceil(sources.length / columns);
    for (let index = 0; index < sources.length; index += 1) {
      const column = index % columns;
      const row = Math.floor(index / columns);
      cells.push({
        x: padding + column * (cell + gap),
        y: padding + row * (cell + gap),
        width: cell,
        height: cell,
      });
    }
    width = padding * 2 + columns * cell + (columns - 1) * gap;
    height = padding * 2 + rows * cell + (rows - 1) * gap;
  } else if (options.layout === "row") {
    const commonHeight = Math.max(16, Math.round(options.join));
    let x = padding;
    for (const source of sources) {
      const cellWidth = Math.max(1, Math.round((commonHeight * source.width) / source.height));
      cells.push({ x, y: padding, width: cellWidth, height: commonHeight });
      x += cellWidth + gap;
    }
    width = padding * 2 + cells.reduce((sum, cell) => sum + cell.width, 0) + (sources.length - 1) * gap;
    height = padding * 2 + commonHeight;
  } else {
    const commonWidth = Math.max(16, Math.round(options.join));
    let y = padding;
    for (const source of sources) {
      const cellHeight = Math.max(1, Math.round((commonWidth * source.height) / source.width));
      cells.push({ x: padding, y, width: commonWidth, height: cellHeight });
      y += cellHeight + gap;
    }
    width = padding * 2 + commonWidth;
    height = padding * 2 + cells.reduce((sum, cell) => sum + cell.height, 0) + (sources.length - 1) * gap;
  }

  // Keep the output within the canvas limit by scaling the whole plan down.
  const scale = Math.min(1, COLLAGE_MAX_SIDE / width, COLLAGE_MAX_SIDE / height);
  if (scale < 1) {
    return {
      width: Math.max(1, Math.floor(width * scale)),
      height: Math.max(1, Math.floor(height * scale)),
      cells: cells.map((cell) => ({
        x: Math.floor(cell.x * scale),
        y: Math.floor(cell.y * scale),
        width: Math.max(1, Math.floor(cell.width * scale)),
        height: Math.max(1, Math.floor(cell.height * scale)),
      })),
    };
  }
  return { width, height, cells };
}

/** Where to draw an image inside a cell: cover fills (crops overflow), contain fits all of it. */
export function fitCollageImage(
  imageWidth: number,
  imageHeight: number,
  boxWidth: number,
  boxHeight: number,
  fit: CollageFit,
): DrawRect {
  if (!(imageWidth > 0) || !(imageHeight > 0) || !(boxWidth > 0) || !(boxHeight > 0)) {
    throw new Error("Image and cell sizes must be positive.");
  }
  const scale =
    fit === "cover"
      ? Math.max(boxWidth / imageWidth, boxHeight / imageHeight)
      : Math.min(boxWidth / imageWidth, boxHeight / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return { x: (boxWidth - width) / 2, y: (boxHeight - height) / 2, width, height };
}
