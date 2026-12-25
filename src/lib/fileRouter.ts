/**
 * Drop-anywhere file routing: work out what a file is from its name/type and
 * suggest the on-device tools that can open it. Nothing is read or uploaded —
 * this only looks at the name and MIME type.
 */

export type FileKind =
  | "pdf"
  | "image"
  | "svg"
  | "spreadsheet"
  | "csv"
  | "archive"
  | "office"
  | "epub"
  | "json"
  | "text"
  | "code"
  | "audio"
  | "video"
  | "other";

export interface FileLike {
  name: string;
  type: string;
}

const KIND_LABELS: Record<FileKind, string> = {
  pdf: "PDF document",
  image: "Image",
  svg: "SVG vector image",
  spreadsheet: "Excel workbook",
  csv: "CSV / TSV table",
  archive: "ZIP archive",
  office: "Presentation (PPTX / ODP)",
  epub: "EPUB book",
  json: "JSON data",
  text: "Text",
  code: "Code / markup",
  audio: "Audio",
  video: "Video",
  other: "File",
};

const KIND_TOOLS: Record<FileKind, string[]> = {
  pdf: [
    "merge-pdf",
    "split-pdf",
    "organize-pdf",
    "pdf-to-images",
    "pdf-to-text",
    "pdf-to-excel",
    "watermark-pdf",
    "pdf-page-numbers",
    "pdf-metadata",
    "pdf-page-crop",
    "pdf-extract-images",
    "compare-pdf",
    "compress-pdf",
    "sign-pdf",
    "fill-pdf-form",
    "pdf-convert",
    "merge-pdf-images",
  ],
  office: ["office-to-pdf"],
  epub: ["office-to-pdf"],
  image: [
    "image-press",
    "crop-rotate",
    "photo-editor",
    "image-gray",
    "image-upscale",
    "image-split",
    "image-circle",
    "image-converter",
    "image-collage",
    "image-watermark",
    "favicon-generator",
    "image-trace",
    "social-card",
    "meme",
    "exif-meta",
    "id-photo",
    "gif-maker",
    "frame-extract",
    "base64-encoder",
  ],
  svg: ["svg-to-png"],
  spreadsheet: ["excel-to-pdf", "spreadsheet-converter"],
  csv: ["excel-to-pdf", "spreadsheet-converter", "csv-viewer"],
  archive: ["zip-tools"],
  json: ["json-formatter", "spreadsheet-converter", "text-diff"],
  text: ["text-toolkit", "text-diff", "hash-checksum", "zip-tools"],
  code: ["text-toolkit", "text-diff", "hash-checksum", "zip-tools"],
  audio: [],
  video: [],
  other: ["hash-checksum", "zip-tools"],
};

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function detectFileKind(file: FileLike): FileKind {
  const ext = extensionOf(file.name);
  const type = (file.type || "").toLowerCase();

  if (ext === "pdf" || type === "application/pdf") return "pdf";
  if (ext === "svg" || type === "image/svg+xml") return "svg";
  if (["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif", "jfif"].includes(ext)) return "image";
  if (type.startsWith("image/")) return "image";
  if (ext === "xlsx" || type.includes("spreadsheetml")) return "spreadsheet";
  if (["csv", "tsv"].includes(ext) || type === "text/csv" || type === "text/tab-separated-values") return "csv";
  if (ext === "pptx" || ext === "odp" || type.includes("presentationml") || type === "application/vnd.oasis.opendocument.presentation") return "office";
  if (ext === "epub" || type === "application/epub+zip") return "epub";
  if (ext === "zip" || type === "application/zip" || type === "application/x-zip-compressed") return "archive";
  if (ext === "json" || type === "application/json") return "json";
  if (["mp3", "wav", "ogg", "m4a", "flac", "aac", "opus"].includes(ext) || type.startsWith("audio/")) return "audio";
  if (["mp4", "webm", "mov", "mkv", "avi", "m4v"].includes(ext) || type.startsWith("video/")) return "video";
  if (["md", "markdown", "txt", "log", "rtf"].includes(ext) || type.startsWith("text/plain")) return "text";
  if (
    ["html", "htm", "css", "js", "mjs", "cjs", "ts", "tsx", "jsx", "xml", "yaml", "yml", "toml", "ini", "sh", "py", "sql"].includes(ext) ||
    type.startsWith("text/")
  ) {
    return "code";
  }
  return "other";
}

export function kindLabel(kind: FileKind): string {
  return KIND_LABELS[kind];
}

export interface FileRouteResult {
  /** Tool slugs in the order they should be offered. */
  slugs: string[];
  /** Human labels for each distinct kind in the drop. */
  kinds: FileKind[];
  /** Extra honest note when a kind has no tools yet. */
  notes: string[];
}

/** Suggest tools for a batch of dropped or pasted files, preserving registry-agnostic order. */
export function routeFiles(files: FileLike[]): FileRouteResult {
  const kinds: FileKind[] = [];
  const slugs: string[] = [];
  const notes: string[] = [];
  for (const file of files) {
    const kind = detectFileKind(file);
    if (!kinds.includes(kind)) kinds.push(kind);
    for (const slug of KIND_TOOLS[kind]) {
      if (!slugs.includes(slug)) slugs.push(slug);
    }
  }
  const sortedKinds = kinds.sort((a, b) => {
    const order: FileKind[] = ["pdf", "image", "svg", "spreadsheet", "office", "epub", "csv", "archive", "json", "text", "code", "audio", "video", "other"];
    return order.indexOf(a) - order.indexOf(b);
  });
  if (kinds.includes("audio") || kinds.includes("video")) {
    notes.push("Audio and video tools aren't built yet — nothing was uploaded.");
  }
  if (kinds.includes("other")) {
    notes.push("Unknown file types can still be hashed or bundled into a ZIP.");
  }
  return { slugs, kinds: sortedKinds, notes };
}

/** Remove any slugs that are not present in the live registry. */
export function knownSlugs(slugs: string[], available: string[]): string[] {
  const set = new Set(available);
  return slugs.filter((slug) => set.has(slug));
}
