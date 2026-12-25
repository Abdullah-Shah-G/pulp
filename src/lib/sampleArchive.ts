/**
 * Locally generated sample files for the ZIP tools (create + extract demos).
 * All content is plain text written here, so nothing is fetched or bundled as
 * a binary fixture.
 */
import { createArchive, type ArchiveInputFile } from "./archive";

const encoder = new TextEncoder();

/** Three small text files with the `allforone-sample-` name prefix. */
export function sampleArchiveFiles(): ArchiveInputFile[] {
  const notes = `All For One — sample notes
================================

This text file lives only in your browser tab.
Drop files into the ZIP tools page to bundle them, or open a ZIP to list
and extract what is inside.

- No uploads
- No account
- Works offline after first visit
`;
  const table = `item,quantity,price
notebook,2,3.50
pencil,12,0.40
mug,1,8.00
`;
  const readme = `# Sample README

This is the third sample file (Markdown).
It shows that ZIP entries can carry paths and text of any kind.
`;
  return [
    { name: "allforone-sample-notes.txt", bytes: encoder.encode(notes) },
    { name: "allforone-sample-table.csv", bytes: encoder.encode(table) },
    { name: "docs/allforone-sample-readme.md", bytes: encoder.encode(readme) },
  ];
}

/** A ready-made ZIP archive containing the sample files, for the extract demo. */
export function createSampleZip(): Uint8Array {
  return createArchive(sampleArchiveFiles(), 6);
}
