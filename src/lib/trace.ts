/**
 * Best-effort raster → SVG tracing: quantise the pixels to a small palette,
 * then trace the pixel boundaries of each colour into closed vector paths.
 * The output is flat colour shapes that scale cleanly; it is a trace, not a
 * reconstruction of curves, fonts or layers.
 */

export interface TraceOptions {
  /** Palette size, clamped to 2..32. */
  colors?: number;
  /** Alpha below this is treated as transparent and left unpainted (0..255). */
  alphaThreshold?: number;
}

export interface TraceResult {
  svg: string;
  palette: string[];
  width: number;
  height: number;
  /** Number of closed sub-paths across all colour layers. */
  paths: number;
  /** Number of coloured pixels drawn (excludes transparent ones). */
  opaquePixels: number;
}

interface ColorCount {
  rgb: number;
  count: number;
}

interface Box {
  entries: ColorCount[];
  minR: number;
  maxR: number;
  minG: number;
  maxG: number;
  minB: number;
  maxB: number;
}

function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function boxOf(entries: ColorCount[]): Box {
  let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0;
  for (const entry of entries) {
    const r = (entry.rgb >> 16) & 255;
    const g = (entry.rgb >> 8) & 255;
    const b = entry.rgb & 255;
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
    if (g < minG) minG = g;
    if (g > maxG) maxG = g;
    if (b < minB) minB = b;
    if (b > maxB) maxB = b;
  }
  return { entries, minR, maxR, minG, maxG, minB, maxB };
}

function widestChannel(box: Box): { shift: number; range: number } {
  const ranges: Array<[number, number]> = [
    [16, box.maxR - box.minR],
    [8, box.maxG - box.minG],
    [0, box.maxB - box.minB],
  ];
  ranges.sort((a, b) => b[1] - a[1]);
  return { shift: ranges[0]![0], range: ranges[0]![1] };
}

function medianCut(histogram: Map<number, number>, maxColors: number): number[] {
  const entries: ColorCount[] = [...histogram.entries()].map(([rgb, count]) => ({ rgb, count }));
  if (entries.length === 0) return [];
  let boxes: Box[] = [boxOf(entries)];

  while (boxes.length < maxColors) {
    let bestIndex = -1;
    let bestScore = 0;
    let bestShift = 16;
    for (let index = 0; index < boxes.length; index += 1) {
      const box = boxes[index]!;
      if (box.entries.length < 2) continue;
      const { shift, range } = widestChannel(box);
      const score = range * Math.sqrt(box.entries.length);
      if (range > 0 && score > bestScore) {
        bestScore = score;
        bestIndex = index;
        bestShift = shift;
      }
    }
    if (bestIndex < 0) break;

    const box = boxes[bestIndex]!;
    const sorted = [...box.entries].sort((a, b) => ((a.rgb >> bestShift) & 255) - ((b.rgb >> bestShift) & 255));
    const total = sorted.reduce((sum, entry) => sum + entry.count, 0);
    let running = 0;
    let splitAt = 1;
    for (let index = 0; index < sorted.length - 1; index += 1) {
      running += sorted[index]!.count;
      splitAt = index + 1;
      if (running >= total / 2) break;
    }
    const left = sorted.slice(0, splitAt);
    const right = sorted.slice(splitAt);
    if (left.length === 0 || right.length === 0) break;
    boxes = [...boxes.slice(0, bestIndex), boxOf(left), boxOf(right), ...boxes.slice(bestIndex + 1)];
  }

  return boxes.map((box) => {
    let r = 0, g = 0, b = 0, count = 0;
    for (const entry of box.entries) {
      r += ((entry.rgb >> 16) & 255) * entry.count;
      g += ((entry.rgb >> 8) & 255) * entry.count;
      b += (entry.rgb & 255) * entry.count;
      count += entry.count;
    }
    const red = Math.round(r / count);
    const green = Math.round(g / count);
    const blue = Math.round(b / count);
    return (red << 16) | (green << 8) | blue;
  });
}

function nearestPaletteIndex(rgb: number, palette: number[]): number {
  const r = (rgb >> 16) & 255;
  const g = (rgb >> 8) & 255;
  const b = rgb & 255;
  let best = 0;
  let bestDistance = Infinity;
  for (let index = 0; index < palette.length; index += 1) {
    const candidate = palette[index]!;
    const dr = r - ((candidate >> 16) & 255);
    const dg = g - ((candidate >> 8) & 255);
    const db = b - (candidate & 255);
    const distance = dr * dr * 3 + dg * dg * 4 + db * db * 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  }
  return best;
}

function hexColor(rgb: number): string {
  return `#${rgb.toString(16).padStart(6, "0")}`;
}

interface Edge {
  endKey: number;
  dir: number;
  used: boolean;
}

interface Point {
  x: number;
  y: number;
}

/** Remove duplicate and collinear points so straight pixel runs become one segment. */
function simplifyLoop(points: Point[]): Point[] {
  const deduped: Point[] = [];
  for (const point of points) {
    const last = deduped[deduped.length - 1];
    if (!last || last.x !== point.x || last.y !== point.y) deduped.push(point);
  }
  // Drop a duplicated closing point.
  if (deduped.length > 1) {
    const first = deduped[0]!;
    const last = deduped[deduped.length - 1]!;
    if (first.x === last.x && first.y === last.y) deduped.pop();
  }
  if (deduped.length <= 3) return deduped;
  const result: Point[] = [];
  const count = deduped.length;
  for (let index = 0; index < count; index += 1) {
    const prev = deduped[(index - 1 + count) % count]!;
    const current = deduped[index]!;
    const next = deduped[(index + 1) % count]!;
    const cross = (current.x - prev.x) * (next.y - current.y) - (current.y - prev.y) * (next.x - current.x);
    if (cross !== 0) result.push(current);
  }
  return result.length > 0 ? result : deduped;
}

function traceMask(
  mask: Uint8Array,
  width: number,
  height: number,
): { loops: Point[][]; edges: number } {
  const stride = width + 1;
  const outgoing = new Map<number, Edge[]>();
  const allEdges: Array<{ startKey: number; edge: Edge }> = [];
  const keyOf = (x: number, y: number) => y * stride + x;

  const addEdge = (x0: number, y0: number, x1: number, y1: number, dir: number) => {
    const startKey = keyOf(x0, y0);
    const edge: Edge = { endKey: keyOf(x1, y1), dir, used: false };
    const list = outgoing.get(startKey);
    if (list) list.push(edge);
    else outgoing.set(startKey, [edge]);
    allEdges.push({ startKey, edge });
  };

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (mask[y * width + x] === 0) continue;
      if (y === 0 || mask[(y - 1) * width + x] === 0) addEdge(x, y, x + 1, y, 0);
      if (x === width - 1 || mask[y * width + x + 1] === 0) addEdge(x + 1, y, x + 1, y + 1, 1);
      if (y === height - 1 || mask[(y + 1) * width + x] === 0) addEdge(x + 1, y + 1, x, y + 1, 2);
      if (x === 0 || mask[y * width + x - 1] === 0) addEdge(x, y + 1, x, y, 3);
    }
  }

  const loops: Point[][] = [];
  let edgeCount = 0;
  const pointOf = (key: number): Point => ({ x: key % stride, y: Math.floor(key / stride) });

  for (const { startKey, edge: firstEdge } of allEdges) {
    if (firstEdge.used) continue;
    firstEdge.used = true;
    edgeCount += 1;
    const points: Point[] = [pointOf(startKey)];
    let currentKey = firstEdge.endKey;
    let currentDir = firstEdge.dir;
    let guard = allEdges.length + 4;

    while (currentKey !== startKey && guard > 0) {
      guard -= 1;
      points.push(pointOf(currentKey));
      const candidates = outgoing.get(currentKey);
      if (!candidates) break;
      const order = [(currentDir + 1) & 3, currentDir, (currentDir + 3) & 3, (currentDir + 2) & 3];
      let nextEdge: Edge | undefined;
      for (const direction of order) {
        nextEdge = candidates.find((candidate) => !candidate.used && candidate.dir === direction);
        if (nextEdge) break;
      }
      if (!nextEdge) break;
      nextEdge.used = true;
      edgeCount += 1;
      currentKey = nextEdge.endKey;
      currentDir = nextEdge.dir;
    }

    const loop = simplifyLoop(points);
    if (loop.length >= 3) loops.push(loop);
  }

  return { loops, edges: edgeCount };
}

/** Trace RGBA pixels into an SVG string. Width/height are in pixels, row-major. */
export function traceImageToSvg(
  rgba: Uint8ClampedArray | Uint8Array | number[],
  width: number,
  height: number,
  options: TraceOptions = {},
): TraceResult {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error("Image dimensions must be positive whole numbers.");
  }
  if (rgba.length < width * height * 4) {
    throw new Error("Pixel data is smaller than the image dimensions.");
  }
  const maxColors = clampInt(options.colors ?? 8, 2, 32, 8);
  const alphaThreshold = clampInt(options.alphaThreshold ?? 128, 0, 255, 128);

  const histogram = new Map<number, number>();
  const pixelCount = width * height;
  const opaque = new Uint8Array(pixelCount);
  const packed = new Uint32Array(pixelCount);
  let opaquePixels = 0;
  for (let index = 0; index < pixelCount; index += 1) {
    const offset = index * 4;
    if (rgba[offset + 3]! < alphaThreshold) continue;
    const rgb = (rgba[offset]! << 16) | (rgba[offset + 1]! << 8) | rgba[offset + 2]!;
    packed[index] = rgb;
    opaque[index] = 1;
    opaquePixels += 1;
    histogram.set(rgb, (histogram.get(rgb) ?? 0) + 1);
  }
  if (opaquePixels === 0) {
    throw new Error("The image is fully transparent, so there's nothing to trace.");
  }

  const palette = medianCut(histogram, maxColors);
  const lookupCache = new Map<number, number>();
  for (const rgb of histogram.keys()) {
    lookupCache.set(rgb, nearestPaletteIndex(rgb, palette));
  }
  const indices = new Uint8Array(pixelCount);
  indices.fill(255);
  for (let index = 0; index < pixelCount; index += 1) {
    if (opaque[index] === 1) indices[index] = lookupCache.get(packed[index]!)!;
  }

  const layers: Array<{ color: string; loops: Point[][] }> = [];
  let totalPaths = 0;
  const mask = new Uint8Array(pixelCount);
  for (let colorIndex = 0; colorIndex < palette.length; colorIndex += 1) {
    let hasPixels = false;
    for (let index = 0; index < pixelCount; index += 1) {
      const value = indices[index] === colorIndex ? 1 : 0;
      mask[index] = value;
      if (value === 1) hasPixels = true;
    }
    if (!hasPixels) continue;
    const { loops } = traceMask(mask, width, height);
    if (loops.length === 0) continue;
    totalPaths += loops.length;
    layers.push({ color: hexColor(palette[colorIndex]!), loops });
  }

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" shape-rendering="crispEdges">`,
  );
  for (const layer of layers) {
    const d = layer.loops
      .map((loop) => `M${loop.map((point) => `${point.x} ${point.y}`).join("L")}Z`)
      .join("");
    parts.push(`<path fill="${layer.color}" fill-rule="evenodd" d="${d}"/>`);
  }
  parts.push("</svg>");
  const svg = parts.join("");

  return {
    svg,
    palette: layers.map((layer) => layer.color),
    width,
    height,
    paths: totalPaths,
    opaquePixels,
  };
}

/** Scale a width/height pair so the longest side matches `maxSide` (never upscales). */
export function traceGridSize(
  width: number,
  height: number,
  maxSide: number,
): { width: number; height: number; scale: number } {
  const limit = clampInt(maxSide, 16, 512, 128);
  const longest = Math.max(width, height);
  const scale = longest > limit ? limit / longest : 1;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scale,
  };
}
