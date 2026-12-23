export interface SvgInfo {
  /** width / height ratio derived from width/height or the viewBox. */
  aspect: number;
  intrinsicWidth: number;
  intrinsicHeight: number;
  hasViewBox: boolean;
  hasFixedSize: boolean;
}

function parseLength(value: string | null): number | null {
  if (!value) return null;
  const match = /^\s*([0-9]*\.?[0-9]+)\s*(px)?\s*$/i.exec(value);
  if (!match) return null;
  const number = Number(match[1]);
  return Number.isFinite(number) && number > 0 ? number : null;
}

/**
 * Read the outer <svg> tag's size hints. Works in Node and the browser (plain
 * regex over the opening tag — no DOM needed, and no SVG is ever executed).
 */
export function parseSvgInfo(markup: string): SvgInfo | null {
  const tagMatch = /<svg\b[^>]*>/i.exec(markup);
  if (!tagMatch) return null;
  const tag = tagMatch[0];

  const attr = (name: string): string | null => {
    const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
    return match ? (match[1] ?? match[2] ?? null) : null;
  };

  const width = parseLength(attr("width"));
  const height = parseLength(attr("height"));
  const viewBoxRaw = attr("viewBox");
  let viewBoxWidth: number | null = null;
  let viewBoxHeight: number | null = null;
  if (viewBoxRaw) {
    const parts = viewBoxRaw.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every((value) => Number.isFinite(value)) && parts[2]! > 0 && parts[3]! > 0) {
      viewBoxWidth = parts[2]!;
      viewBoxHeight = parts[3]!;
    }
  }

  if (width && height) {
    return {
      aspect: width / height,
      intrinsicWidth: width,
      intrinsicHeight: height,
      hasViewBox: viewBoxWidth !== null,
      hasFixedSize: true,
    };
  }
  if (viewBoxWidth && viewBoxHeight) {
    const aspect = viewBoxWidth / viewBoxHeight;
    const intrinsicWidth = width ?? (height ? height * aspect : viewBoxWidth);
    const intrinsicHeight = height ?? intrinsicWidth / aspect;
    return {
      aspect,
      intrinsicWidth,
      intrinsicHeight,
      hasViewBox: true,
      hasFixedSize: width !== null || height !== null,
    };
  }
  if (width || height) {
    const intrinsicWidth = width ?? height ?? 512;
    const intrinsicHeight = height ?? width ?? 512;
    return {
      aspect: intrinsicWidth / intrinsicHeight,
      intrinsicWidth,
      intrinsicHeight,
      hasViewBox: false,
      hasFixedSize: true,
    };
  }
  return { aspect: 1, intrinsicWidth: 512, intrinsicHeight: 512, hasViewBox: false, hasFixedSize: false };
}
