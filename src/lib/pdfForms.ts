/**
 * AcroForm inspection and filling on top of pdf-lib. Pure functions over
 * pdf-lib documents so the field mapping can be tested without a browser.
 */

import {
  PDFCheckBox,
  PDFDropdown,
  PDFOptionList,
  PDFRadioGroup,
  PDFTextField,
  type PDFDocument,
} from "pdf-lib";
import { loadPdfDocument, savePdfDocument } from "./pdf";

export type FormFieldKind = "text" | "checkbox" | "dropdown" | "radio" | "optionlist" | "unsupported";

export interface FormFieldInfo {
  name: string;
  kind: FormFieldKind;
  /** Current value: text, checked ("true"/"false"), or the selected option(s). */
  value: string;
  /** Checkbox: true when checked. Radio: selected option or "". */
  options?: string[];
  multiline?: boolean;
  maxLength?: number;
  readOnly?: boolean;
  required?: boolean;
  /** Plain-language type label from pdf-lib, e.g. PDFTextField. */
  typeName: string;
  note?: string;
}

export type FormValues = Record<string, string>;

export interface FillFormResult {
  bytes: Uint8Array;
  fields: FormFieldInfo[];
  filled: number;
  flattened: boolean;
  notices: string[];
}

function safeRead<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

/** Inspect every AcroForm field in the document. */
export function readFormFields(doc: PDFDocument): FormFieldInfo[] {
  const form = doc.getForm();
  const fields = safeRead(() => form.getFields(), []);
  const out: FormFieldInfo[] = [];
  for (const field of fields) {
    const name = safeRead(() => field.getName(), "");
    if (!name) continue;
    const base = {
      name,
      readOnly: safeRead(() => field.isReadOnly(), false),
      required: safeRead(() => field.isRequired(), false),
      typeName: field.constructor.name,
    };
    if (field instanceof PDFTextField) {
      let note: string | undefined;
      const maxLength = safeRead(() => field.getMaxLength(), undefined);
      const value = safeRead(() => field.getText() ?? "", "");
      if (/[\u0080-\uffff]/.test(value)) {
        note = "Contains characters beyond Latin-1; pdf-lib may substitute or reject some of them for standard form fonts.";
      }
      out.push({
        ...base,
        kind: "text",
        value,
        multiline: safeRead(() => field.isMultiline(), false),
        maxLength,
        note,
      });
    } else if (field instanceof PDFCheckBox) {
      out.push({ ...base, kind: "checkbox", value: safeRead(() => (field.isChecked() ? "true" : "false"), "false") });
    } else if (field instanceof PDFDropdown) {
      const selected = safeRead(() => field.getSelected(), []);
      const options = safeRead(() => field.getOptions(), []);
      out.push({
        ...base,
        kind: "dropdown",
        value: selected[0] ?? "",
        options,
        note: safeRead(() => field.isEditable(), false) ? "Editable dropdown — you can type a value that isn't in the list." : undefined,
      });
    } else if (field instanceof PDFRadioGroup) {
      out.push({
        ...base,
        kind: "radio",
        value: safeRead(() => field.getSelected() ?? "", ""),
        options: safeRead(() => field.getOptions(), []),
      });
    } else if (field instanceof PDFOptionList) {
      const selected = safeRead(() => field.getSelected(), []);
      out.push({
        ...base,
        kind: "optionlist",
        value: selected.join("\n"),
        options: safeRead(() => field.getOptions(), []),
        note: safeRead(() => field.isMultiselect(), false) ? "Multi-select list — hold Ctrl/Cmd to pick more than one option." : undefined,
      });
    } else {
      out.push({
        ...base,
        kind: "unsupported",
        value: "",
        note: `${base.typeName} fields aren't edited here (signature and button fields are left untouched).`,
      });
    }
  }
  return out;
}

/** Does the document carry a form at all? */
export function hasFormFields(doc: PDFDocument): boolean {
  return safeRead(() => doc.getForm().getFields().length > 0, false);
}

/**
 * Apply edited values to the document's AcroForm fields. Only fields whose
 * value actually differs from the loaded document are touched. Text values are
 * trimmed; checkbox values are "true"/"false"; dropdown and radio values must
 * match an option (or any text for editable dropdowns); option lists accept
 * newline-separated selections.
 */
export function applyFormValues(doc: PDFDocument, values: FormValues, original: FormFieldInfo[]): { changed: number; warnings: string[] } {
  const form = doc.getForm();
  const warnings: string[] = [];
  let changed = 0;
  for (const field of original) {
    const next = values[field.name];
    if (next === undefined || next === field.value) continue;
    if (field.readOnly) {
      warnings.push(`"${field.name}" is read-only and was left as it was.`);
      continue;
    }
    try {
      if (field.kind === "text") {
        const target = form.getTextField(field.name);
        const text = next.replace(/\r\n?/g, "\n");
        const max = safeRead(() => target.getMaxLength(), undefined);
        if (max !== undefined && text.length > max) {
          warnings.push(`"${field.name}" is limited to ${max} characters; the text was cut to fit.`);
        }
        const finalText = max !== undefined ? text.slice(0, max) : text;
        const multiline = safeRead(() => target.isMultiline(), false);
        if (!multiline) {
          const single = finalText.replace(/\n+/g, " ");
          if (single !== finalText) warnings.push(`"${field.name}" is a single-line field; line breaks were replaced with spaces.`);
          target.setText(single);
        } else {
          target.setText(finalText);
        }
        changed += 1;
      } else if (field.kind === "checkbox") {
        const target = form.getCheckBox(field.name);
        if (next === "true") target.check();
        else target.uncheck();
        changed += 1;
      } else if (field.kind === "dropdown") {
        const target = form.getDropdown(field.name);
        if (!next) {
          target.clear();
        } else {
          const options = safeRead(() => target.getOptions(), []);
          const editable = safeRead(() => target.isEditable(), false);
          if (!options.includes(next) && !editable) {
            warnings.push(`"${field.name}" only accepts one of: ${options.join(", ") || "no options"}. It was left as it was.`);
            continue;
          }
          try {
            target.select(next);
          } catch (caught) {
            warnings.push(`"${field.name}" couldn't be set to "${next}": ${caught instanceof Error ? caught.message : "invalid option"}.`);
            continue;
          }
        }
        changed += 1;
      } else if (field.kind === "radio") {
        const target = form.getRadioGroup(field.name);
        if (!next) {
          target.clear();
        } else {
          const options = safeRead(() => target.getOptions(), []);
          if (!options.includes(next)) {
            warnings.push(`"${field.name}" only accepts one of: ${options.join(", ") || "no options"}. It was left as it was.`);
            continue;
          }
          target.select(next);
        }
        changed += 1;
      } else if (field.kind === "optionlist") {
        const target = form.getOptionList(field.name);
        const picks = next.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        const options = safeRead(() => target.getOptions(), []);
        const unknown = picks.filter((pick) => !options.includes(pick));
        if (unknown.length > 0) {
          warnings.push(`"${field.name}" has no option(s) ${unknown.join(", ")}. It was left as it was.`);
          continue;
        }
        target.clear();
        if (picks.length > 0) {
          if (picks.length > 1 && !safeRead(() => target.isMultiselect(), false)) {
            warnings.push(`"${field.name}" allows one selection only; kept "${picks[0]}".`);
            target.select(picks[0]!);
          } else {
            target.select(picks.length === 1 ? picks[0]! : picks);
          }
        }
        changed += 1;
      } else if (field.kind === "unsupported") {
        warnings.push(`"${field.name}" (${field.typeName}) isn't editable here and was left untouched.`);
      }
    } catch (caught) {
      warnings.push(`"${field.name}" couldn't be updated: ${caught instanceof Error ? caught.message : "unknown error"}.`);
    }
  }
  return { changed, warnings };
}

/** Read, fill and optionally flatten an AcroForm PDF. */
export async function fillPdfForm(bytes: Uint8Array, values: FormValues, options: { flatten: boolean }): Promise<FillFormResult> {
  const doc = await loadPdfDocument(bytes);
  const fields = readFormFields(doc);
  if (fields.length === 0) throw new Error("This PDF has no fillable form fields (no AcroForm text boxes, checkboxes or lists).");
  const xfa = safeRead(() => doc.getForm().hasXFA(), false);
  const { changed, warnings } = applyFormValues(doc, values, fields);
  const notices = [...warnings];
  if (xfa) notices.push("This PDF carries an XFA form; fields were filled in the AcroForm layer only. Some viewers show the XFA copy instead.");
  let flattened = false;
  if (options.flatten) {
    try {
      doc.getForm().flatten();
      flattened = true;
    } catch (caught) {
      notices.push(`Flattening failed (${caught instanceof Error ? caught.message : "unknown error"}); the form fields were left editable.`);
    }
  }
  const out = await savePdfDocument(doc);
  return { bytes: out, fields, filled: changed, flattened, notices };
}
