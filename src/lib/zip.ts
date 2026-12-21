import { zipSync } from "fflate";

export interface ZipInput {
  name: string;
  blob: Blob;
}

/** Add " (2)", " (3)"… before the extension when names collide. */
export function uniqueNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    if (!used.has(name)) {
      used.add(name);
      return name;
    }
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const extension = dot > 0 ? name.slice(dot) : "";
    let counter = 2;
    let candidate = `${stem} (${counter})${extension}`;
    while (used.has(candidate)) {
      counter += 1;
      candidate = `${stem} (${counter})${extension}`;
    }
    used.add(candidate);
    return candidate;
  });
}

/** Bundle already-compressed images into a store-only ZIP (no CPU spent re-deflating JPEGs). */
export async function buildZip(files: ZipInput[]): Promise<Blob> {
  const names = uniqueNames(files.map((file) => file.name));
  const entries: Record<string, [Uint8Array, { level: 0 }]> = {};
  for (const [index, file] of files.entries()) {
    const data = new Uint8Array(await file.blob.arrayBuffer());
    entries[names[index] as string] = [data, { level: 0 }];
  }
  const zipped = zipSync(entries);
  const copy = new Uint8Array(zipped.byteLength);
  copy.set(zipped);
  return new Blob([copy], { type: "application/zip" });
}

/** Trigger a client-side download for a Blob URL. */
export function clickDownload(url: string, name: string): void {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}
