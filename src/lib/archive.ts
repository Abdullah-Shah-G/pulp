/**
 * Local ZIP creation and extraction on top of fflate. Everything happens in
 * memory in the tab: archives are listed from their central directory without
 * decompressing everything, and only the selected entries are extracted.
 */
import { unzipSync, zipSync } from "fflate";
import { uniqueNames } from "./zip";

export const MAX_ARCHIVE_INPUT_BYTES = 200 * 1024 * 1024;
export const MAX_ARCHIVE_ENTRIES = 1000;
export const MAX_EXTRACTED_BYTES = 200 * 1024 * 1024;
export const MAX_ARCHIVE_FILE_BYTES = 100 * 1024 * 1024;

export type ArchiveLevel = 0 | 6 | 9;

export interface ArchiveInputFile {
  name: string;
  bytes: Uint8Array;
}

export interface ArchiveEntryInfo {
  name: string;
  /** Uncompressed size declared in the archive. */
  size: number;
  /** Compressed bytes stored in the archive. */
  compressedSize: number;
}

/**
 * Normalise an archive member name: forward slashes, no leading slash, no `.`
 * or `..` segments and no control characters. Used both when creating archives
 * and before offering extracted files for download (zip-slip protection).
 */
export function sanitiseArchiveName(raw: string): string {
  const parts: string[] = [];
  for (const rawPart of raw.replaceAll("\\", "/").split("/")) {
    // Strip control characters along with anything Windows forbids in file names.
    // eslint-disable-next-line no-control-regex
    const part = rawPart.replace(/[<>:"|?*\u0000-\u001f]/g, "-").trim();
    if (part.length === 0 || part === ".") continue;
    if (part === "..") {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return parts.join("/") || "file";
}

/** Build a ZIP from in-memory files. Duplicate names get " (2)", " (3)"… */
export function createArchive(files: ArchiveInputFile[], level: ArchiveLevel = 6): Uint8Array {
  if (files.length === 0) throw new Error("Add at least one file to build a ZIP.");
  if (files.length > MAX_ARCHIVE_ENTRIES) {
    throw new Error(`A ZIP built here can hold up to ${MAX_ARCHIVE_ENTRIES} files.`);
  }
  let total = 0;
  for (const file of files) {
    if (file.bytes.byteLength > MAX_ARCHIVE_FILE_BYTES) {
      throw new Error("One of those files is over 100 MB — ZIP tools here cap a single file at 100 MB.");
    }
    total += file.bytes.byteLength;
  }
  if (total > MAX_ARCHIVE_INPUT_BYTES) {
    throw new Error("Those files add up to more than 200 MB — keep a ZIP under 200 MB in this tab.");
  }
  const names = uniqueNames(files.map((file) => sanitiseArchiveName(file.name)));
  const entries: Record<string, [Uint8Array, { level: ArchiveLevel }]> = {};
  for (const [index, file] of files.entries()) {
    entries[names[index] as string] = [file.bytes, { level }];
  }
  return zipSync(entries);
}

function friendlyFflateError(error: unknown): Error {
  const message = error instanceof Error ? error.message : "";
  if (/encrypt/i.test(message)) {
    return new Error("This ZIP is password-protected. All For One can't ask for or guess a ZIP password.");
  }
  if (/invalid|central|unexpected|compression|corrupt|truncated|signature|eof/i.test(message)) {
    return new Error("This isn't a readable ZIP archive — it may be damaged, or a RAR/7z file renamed to .zip.");
  }
  return error instanceof Error ? error : new Error("Couldn't read that ZIP archive.");
}

/** List the files in a ZIP from its central directory without extracting them. */
export function listArchive(bytes: Uint8Array): ArchiveEntryInfo[] {
  if (bytes.byteLength === 0) throw new Error("That file is empty.");
  const entries: ArchiveEntryInfo[] = [];
  try {
    unzipSync(bytes, {
      filter: (file) => {
        if (!file.name.endsWith("/")) {
          entries.push({ name: file.name, size: file.originalSize, compressedSize: file.size });
        }
        return false;
      },
    });
  } catch (error) {
    throw friendlyFflateError(error);
  }
  if (entries.length > MAX_ARCHIVE_ENTRIES) {
    throw new Error(`This ZIP holds ${entries.length} files — the extractor here lists up to ${MAX_ARCHIVE_ENTRIES}.`);
  }
  return entries;
}

/** Extract only the named entries (names must come from `listArchive`). */
export function extractArchiveEntries(bytes: Uint8Array, names: Iterable<string>): ArchiveInputFile[] {
  const listing = listArchive(bytes);
  const wanted = new Set(names);
  const selected = listing.filter((entry) => wanted.has(entry.name));
  if (selected.length === 0) throw new Error("Select at least one file from the ZIP to extract.");
  const declared = selected.reduce((sum, entry) => sum + entry.size, 0);
  if (declared > MAX_EXTRACTED_BYTES) {
    throw new Error("Those files expand to more than 200 MB — extract fewer files at a time.");
  }
  let extracted: Record<string, Uint8Array>;
  try {
    extracted = unzipSync(bytes, { filter: (file) => wanted.has(file.name) });
  } catch (error) {
    throw friendlyFflateError(error);
  }
  return selected.map((entry) => ({
    name: sanitiseArchiveName(entry.name),
    bytes: extracted[entry.name] as Uint8Array,
  }));
}

/** Plain-text listing for copy/download. */
export function formatArchiveListing(archiveName: string, entries: ArchiveEntryInfo[]): string {
  const total = entries.reduce((sum, entry) => sum + entry.size, 0);
  const compressed = entries.reduce((sum, entry) => sum + entry.compressedSize, 0);
  const lines = [
    `Archive: ${archiveName}`,
    `Files: ${entries.length} · ${total.toLocaleString("en-GB")} bytes uncompressed · ${compressed.toLocaleString("en-GB")} bytes stored`,
    "",
    ...entries.map((entry) => `${entry.name}\t${entry.size}\t${entry.compressedSize}`),
  ];
  return `${lines.join("\n")}\n`;
}
