import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { applyFormValues, fillPdfForm, hasFormFields, readFormFields, type FormValues } from "../src/lib/pdfForms";

async function makeFormPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 500]);
  const form = doc.getForm();
  const name = form.createTextField("full_name");
  name.setText("Ada");
  name.addToPage(page, { x: 20, y: 440, width: 200, height: 22 });
  const notes = form.createTextField("notes");
  notes.enableMultiline();
  notes.setMaxLength(40);
  notes.addToPage(page, { x: 20, y: 380, width: 200, height: 50 });
  const agree = form.createCheckBox("agree");
  agree.addToPage(page, { x: 20, y: 350, width: 14, height: 14 });
  const country = form.createDropdown("country");
  country.addOptions(["UK", "France", "Japan"]);
  country.select("UK");
  country.addToPage(page, { x: 20, y: 310, width: 120, height: 22 });
  const choice = form.createRadioGroup("choice");
  choice.addOptionToPage("A", page, { x: 20, y: 270, width: 14, height: 14 });
  choice.addOptionToPage("B", page, { x: 60, y: 270, width: 14, height: 14 });
  choice.select("B");
  const interests = form.createOptionList("interests");
  interests.addOptions(["x", "y", "z"]);
  interests.enableMultiselect();
  interests.select("x");
  interests.addToPage(page, { x: 20, y: 200, width: 120, height: 44 });
  const single = form.createOptionList("single_pick");
  single.addOptions(["one", "two", "three"]);
  single.select("one");
  single.addToPage(page, { x: 160, y: 200, width: 100, height: 44 });
  const locked = form.createTextField("locked");
  locked.setText("fixed");
  locked.enableReadOnly();
  locked.addToPage(page, { x: 20, y: 160, width: 120, height: 20 });
  return doc.save({ useObjectStreams: false });
}

describe("readFormFields", () => {
  it("lists text, multiline, checkbox, dropdown, radio, option list and read-only fields with their values", async () => {
    const doc = await PDFDocument.load(await makeFormPdf(), { updateMetadata: false });
    expect(hasFormFields(doc)).toBe(true);
    const fields = readFormFields(doc);
    const byName = Object.fromEntries(fields.map((field) => [field.name, field]));
    expect(byName.full_name).toMatchObject({ kind: "text", value: "Ada", multiline: false, readOnly: false });
    expect(byName.notes).toMatchObject({ kind: "text", multiline: true, maxLength: 40 });
    expect(byName.agree).toMatchObject({ kind: "checkbox", value: "false" });
    expect(byName.country).toMatchObject({ kind: "dropdown", value: "UK", options: ["UK", "France", "Japan"] });
    expect(byName.choice).toMatchObject({ kind: "radio", value: "B", options: ["A", "B"] });
    expect(byName.interests).toMatchObject({ kind: "optionlist", value: "x", options: ["x", "y", "z"] });
    expect(byName.interests!.note).toMatch(/multi-select/i);
    expect(byName.single_pick).toMatchObject({ kind: "optionlist", value: "one", options: ["one", "two", "three"] });
    expect(byName.single_pick!.note).toBeUndefined();
    expect(byName.locked).toMatchObject({ kind: "text", value: "fixed", readOnly: true });
    expect(byName.full_name!.typeName).toBe("PDFTextField");
  });

  it("returns an empty list for a PDF without fields", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([200, 200]);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    page.drawText("no fields", { x: 10, y: 10, size: 12, font });
    const reloaded = await PDFDocument.load(await doc.save(), { updateMetadata: false });
    expect(hasFormFields(reloaded)).toBe(false);
    expect(readFormFields(reloaded)).toEqual([]);
  });
});

describe("applyFormValues", () => {
  it("fills text, checkbox, dropdown, radio and option-list values", async () => {
    const doc = await PDFDocument.load(await makeFormPdf(), { updateMetadata: false });
    const original = readFormFields(doc);
    const values: FormValues = {
      full_name: "Grace Hopper",
      notes: "First line\nSecond line",
      agree: "true",
      country: "Japan",
      choice: "A",
      interests: "y\nz",
    };
    const result = applyFormValues(doc, values, original);
    expect(result.changed).toBe(6);
    expect(result.warnings).toEqual([]);
    const reloaded = await PDFDocument.load(await doc.save(), { updateMetadata: false });
    const after = Object.fromEntries(readFormFields(reloaded).map((field) => [field.name, field]));
    expect(after.full_name!.value).toBe("Grace Hopper");
    expect(after.notes!.value).toBe("First line\nSecond line");
    expect(after.agree!.value).toBe("true");
    expect(after.country!.value).toBe("Japan");
    expect(after.choice!.value).toBe("A");
    expect(after.interests!.value).toBe("y\nz");
  });

  it("ignores unchanged values and reports read-only fields", async () => {
    const doc = await PDFDocument.load(await makeFormPdf(), { updateMetadata: false });
    const original = readFormFields(doc);
    const result = applyFormValues(doc, { full_name: "Ada", locked: "changed", agree: "false" }, original);
    expect(result.changed).toBe(0);
    expect(result.warnings).toEqual([expect.stringMatching(/read-only/i)]);
  });

  it("rejects unknown options for dropdowns, radios and option lists without changing them", async () => {
    const doc = await PDFDocument.load(await makeFormPdf(), { updateMetadata: false });
    const original = readFormFields(doc);
    const result = applyFormValues(doc, { country: "Atlantis", choice: "Z", interests: "x\nnope" }, original);
    expect(result.changed).toBe(0);
    expect(result.warnings).toHaveLength(3);
    expect(result.warnings[0]).toMatch(/only accepts/i);
    expect(result.warnings[2]).toMatch(/no option/i);
    const still = Object.fromEntries(readFormFields(await PDFDocument.load(await doc.save(), { updateMetadata: false })).map((field) => [field.name, field]));
    expect(still.country!.value).toBe("UK");
    expect(still.choice!.value).toBe("B");
    expect(still.interests!.value).toBe("x");
  });

  it("handles single-line breaks, combined max length, clearing dropdowns and radios, and single-select lists", async () => {
    const doc = await PDFDocument.load(await makeFormPdf(), { updateMetadata: false });
    const original = readFormFields(doc);
    const result = applyFormValues(
      doc,
      {
        full_name: "Multi\nline",
        notes: "This note is far too long to fit into the forty character limit of the field.",
        agree: "true",
        country: "",
        choice: "",
        interests: "x\ny",
        single_pick: "two\nthree",
      },
      original,
    );
    const after = Object.fromEntries(readFormFields(await PDFDocument.load(await doc.save(), { updateMetadata: false })).map((field) => [field.name, field]));
    expect(after.full_name!.value).toBe("Multi line");
    expect(after.notes!.value.length).toBeLessThanOrEqual(40);
    expect(after.agree!.value).toBe("true");
    expect(after.country!.value).toBe("");
    expect(after.choice!.value).toBe("");
    expect(after.interests!.value).toBe("x\ny");
    expect(after.single_pick!.value).toBe("two");
    expect(result.warnings.some((warning) => /single-line/i.test(warning))).toBe(true);
    expect(result.warnings.some((warning) => /limited to 40 characters/i.test(warning))).toBe(true);
    expect(result.warnings.some((warning) => /one selection only/i.test(warning))).toBe(true);
  });

  it("reports warnings for editable-only and unsupported field types gracefully", async () => {
    const doc = await PDFDocument.load(await makeFormPdf(), { updateMetadata: false });
    const original = readFormFields(doc);
    const fake = [...original, { name: "sig", kind: "unsupported" as const, value: "", typeName: "PDFSignature" }];
    const result = applyFormValues(doc, { sig: "anything" }, fake);
    expect(result.changed).toBe(0);
    expect(result.warnings[0]).toMatch(/isn't editable here/i);
  });
});

describe("fillPdfForm", () => {
  it("fills values, saves and optionally flattens the form", async () => {
    const pdf = await makeFormPdf();
    const filled = await fillPdfForm(pdf, { full_name: "Grace Hopper", agree: "true", choice: "A" }, { flatten: false });
    expect(filled.filled).toBe(3);
    expect(filled.flattened).toBe(false);
    const open = await PDFDocument.load(filled.bytes, { updateMetadata: false });
    expect(open.getForm().getFields().length).toBeGreaterThan(0);
    expect(open.getForm().getTextField("full_name").getText()).toBe("Grace Hopper");

    const flat = await fillPdfForm(pdf, { full_name: "Grace Hopper", agree: "true", choice: "A" }, { flatten: true });
    expect(flat.flattened).toBe(true);
    const flatDoc = await PDFDocument.load(flat.bytes, { updateMetadata: false });
    expect(flatDoc.getForm().getFields().length).toBe(0);
    expect(flatDoc.getPageCount()).toBe(1);
  });

  it("refuses PDFs without form fields", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]);
    const pdf = await doc.save();
    await expect(fillPdfForm(pdf, {}, { flatten: false })).rejects.toThrow(/no fillable form fields/i);
  });

  it("refuses a PDF whose only fields were flattened away", async () => {
    const pdf = await makeFormPdf();
    const doc = await PDFDocument.load(pdf, { updateMetadata: false });
    doc.getForm().flatten();
    const flat = await doc.save();
    await expect(fillPdfForm(flat, {}, { flatten: false })).rejects.toThrow(/no fillable form fields/i);
  });
});
