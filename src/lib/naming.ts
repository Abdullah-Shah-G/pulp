import type { OutputFormat } from "./types";

const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function isSupportedInputMime(mime: string): boolean {
  return mime in EXTENSION_BY_MIME;
}

export function outputMimeFor(sourceMime: string, format: OutputFormat): string {
  switch (format) {
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "keep":
      return sourceMime in EXTENSION_BY_MIME ? sourceMime : "image/jpeg";
  }
}

export function extensionForMime(mime: string): string {
  return EXTENSION_BY_MIME[mime] ?? "jpg";
}

/** Turn "Holiday Photo.PNG" into "Holiday Photo-allforone.png" for the chosen output type. */
export function compressedFileName(originalName: string, mime: string): string {
  const base = originalName.split(/[\\/]/).pop() ?? "";
  const withoutExtension = base.replace(/\.[^./\\]+$/, "");
  const cleaned = withoutExtension
    // Strip control characters along with the characters Windows forbids in file names.
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 90);
  const stem = cleaned.length > 0 ? cleaned : "image";
  return `${stem}-allforone.${extensionForMime(mime)}`;
}
