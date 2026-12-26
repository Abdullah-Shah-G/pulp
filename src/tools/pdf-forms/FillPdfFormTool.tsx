import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, FileText, FormInput, LoaderCircle, Save, X } from "lucide-react";
import Notice from "../../components/Notice";
import ToolDrop from "../../components/ToolDrop";
import ToolFrame from "../../components/ToolFrame";
import { downloadBlob, readBytes, safeStem } from "../../lib/files";
import { formatBytes } from "../../lib/format";
import { pdfErrorMessage } from "../../lib/pdf";
import { fillPdfForm, readFormFields, type FormFieldInfo, type FormValues } from "../../lib/pdfForms";
import { openPdfDocument, closePdfDocument } from "../../lib/pdfjs";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("fill-pdf-form")!;
const MAX_BYTES = 150 * 1024 * 1024;

interface PdfSource {
  name: string;
  size: number;
  bytes: Uint8Array;
  pageCount: number;
  fields: FormFieldInfo[];
  xfa: boolean;
}

interface FillOutcome {
  blob: Blob;
  url: string;
  name: string;
  size: number;
  filled: number;
  flattened: boolean;
  notices: string[];
}

function kindLabel(kind: FormFieldInfo["kind"]): string {
  if (kind === "text") return "Text";
  if (kind === "checkbox") return "Checkbox";
  if (kind === "dropdown") return "Dropdown";
  if (kind === "radio") return "Radio group";
  if (kind === "optionlist") return "List";
  return "Unsupported";
}

/** Build a local sample PDF with a small AcroForm so filling can be tried without a form file. */
async function createSampleFormPdf(): Promise<File> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([595.28, 841.89]);
  page.drawRectangle({ x: 0, y: 0, width: 595.28, height: 841.89, color: rgb(0.96, 0.95, 0.9) });
  page.drawText("ALL FOR ONE PRESS  /  SAMPLE FORM", { x: 48, y: 795, size: 10, font: bold, color: rgb(0.95, 0.35, 0.2) });
  page.drawText("Field report sign-off", { x: 48, y: 730, size: 30, font: bold, color: rgb(0.09, 0.12, 0.11) });
  page.drawText("Fill the fields below, then download or flatten the form.", { x: 48, y: 700, size: 11, font, color: rgb(0.3, 0.34, 0.32) });
  const form = doc.getForm();
  const prepared = form.createTextField("prepared_by");
  prepared.addToPage(page, { x: 48, y: 630, width: 300, height: 26, borderWidth: 1, borderColor: rgb(0.5, 0.52, 0.5), backgroundColor: rgb(1, 1, 1) });
  page.drawText("Prepared by", { x: 48, y: 666, size: 10, font: bold, color: rgb(0.09, 0.12, 0.11) });
  const lead = form.createTextField("crew_lead");
  lead.addToPage(page, { x: 48, y: 560, width: 300, height: 26, borderWidth: 1, borderColor: rgb(0.5, 0.52, 0.5), backgroundColor: rgb(1, 1, 1) });
  page.drawText("Crew lead", { x: 48, y: 596, size: 10, font: bold, color: rgb(0.09, 0.12, 0.11) });
  const season = form.createDropdown("season");
  season.addOptions(["Spring", "Summer", "Autumn", "Winter"]);
  season.select("Spring");
  season.addToPage(page, { x: 48, y: 490, width: 180, height: 26, borderWidth: 1, borderColor: rgb(0.5, 0.52, 0.5), backgroundColor: rgb(1, 1, 1) });
  page.drawText("Season", { x: 48, y: 526, size: 10, font: bold, color: rgb(0.09, 0.12, 0.11) });
  const confirmed = form.createCheckBox("confirmed");
  confirmed.addToPage(page, { x: 48, y: 440, width: 16, height: 16, borderWidth: 1, borderColor: rgb(0.2, 0.24, 0.22), backgroundColor: rgb(1, 1, 1) });
  page.drawText("Figures confirmed against the ledger", { x: 74, y: 444, size: 11, font, color: rgb(0.09, 0.12, 0.11) });
  doc.setTitle("All For One sample form");
  doc.setAuthor("All For One");
  const bytes = await doc.save({ useObjectStreams: false });
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy], "allforone-sample-form.pdf", { type: "application/pdf", lastModified: Date.now() });
}

function initialValues(fields: FormFieldInfo[]): FormValues {
  const out: FormValues = {};
  for (const field of fields) out[field.name] = field.value;
  return out;
}

export default function FillPdfFormTool() {
  const [source, setSource] = useState<PdfSource | null>(null);
  const [values, setValues] = useState<FormValues>({});
  const [flatten, setFlatten] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<FillOutcome | null>(null);
  const outcomeUrlRef = useRef<string | null>(null);

  const clearOutcome = useCallback(() => {
    if (outcomeUrlRef.current) URL.revokeObjectURL(outcomeUrlRef.current);
    outcomeUrlRef.current = null;
    setOutcome(null);
    setError(null);
  }, []);

  useEffect(
    () => () => {
      if (outcomeUrlRef.current) URL.revokeObjectURL(outcomeUrlRef.current);
    },
    [],
  );

  const loadFile = useCallback(
    async (file: File) => {
      setLoadError(null);
      clearOutcome();
      if (file.size > MAX_BYTES) {
        setLoadError("That PDF is larger than 150 MB. Try splitting it first.");
        return;
      }
      const run = startToolRun(meta.slug, "reading a PDF");
      setBusy(true);
      let doc: Awaited<ReturnType<typeof openPdfDocument>> | null = null;
      try {
        const bytes = await readBytes(file);
        run.guard();
        doc = await openPdfDocument(bytes, run);
        run.guard();
        const pageCount = doc.numPages;
        await closePdfDocument(doc);
        doc = null;
        run.guard();
        const { PDFDocument } = await import("pdf-lib");
        let fields: FormFieldInfo[] = [];
        let xfa = false;
        try {
          const libDoc = await PDFDocument.load(bytes, { updateMetadata: false });
          run.guard();
          fields = readFormFields(libDoc);
          try {
            xfa = libDoc.getForm().hasXFA();
          } catch {
            xfa = false;
          }
        } catch {
          // A PDF with no AcroForm at all is fine: the screen shows the "no fields" state.
          fields = [];
        }
        setSource({ name: file.name, size: file.size, bytes, pageCount, fields, xfa });
        setValues(initialValues(fields));
      } catch (caught) {
        if (isRunCancelled(caught) || run.cancelled) return;
        setLoadError(pdfErrorMessage(caught));
      } finally {
        await closePdfDocument(doc);
        run.finish();
        if (!run.cancelled) setBusy(false);
      }
    },
    [clearOutcome],
  );

  const loadSample = async () => {
    if (sampleBusy || busy) return;
    const run = startToolRun(meta.slug, "preparing a sample form PDF");
    setSampleBusy(true);
    setLoadError(null);
    try {
      const file = await createSampleFormPdf();
      run.guard();
      run.finish();
      await loadFile(file);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setLoadError(caught instanceof Error ? caught.message : "Couldn't prepare the sample form.");
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  const resetSource = () => {
    clearOutcome();
    setSource(null);
    setLoadError(null);
    setValues({});
    setFlatten(false);
  };

  const fields = useMemo(() => source?.fields ?? [], [source]);
  const editableFields = useMemo(() => fields.filter((field) => field.kind !== "unsupported"), [fields]);
  const unsupportedFields = useMemo(() => fields.filter((field) => field.kind === "unsupported"), [fields]);
  const changed = useMemo(() => fields.some((field) => (values[field.name] ?? "") !== field.value), [fields, values]);

  const setValue = (name: string, value: string) => {
    setValues((current) => ({ ...current, [name]: value }));
    clearOutcome();
  };

  const fill = async () => {
    if (!source || busy) return;
    const run = startToolRun(meta.slug, "filling the PDF form");
    setBusy(true);
    setError(null);
    clearOutcome();
    try {
      const result = await fillPdfForm(source.bytes, values, { flatten });
      run.guard();
      const copy = new Uint8Array(result.bytes.byteLength);
      copy.set(result.bytes);
      const blob = new Blob([copy], { type: "application/pdf" });
      const name = `${safeStem(source.name, "document")}${flatten ? "-flattened" : "-filled"}.pdf`;
      const url = URL.createObjectURL(blob);
      outcomeUrlRef.current = url;
      downloadBlob(blob, name);
      setOutcome({
        blob,
        url,
        name,
        size: blob.size,
        filled: result.filled,
        flattened: result.flattened,
        notices: result.notices,
      });
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setError(pdfErrorMessage(caught));
    } finally {
      run.finish();
      if (!run.cancelled) setBusy(false);
    }
  };

  if (!source) {
    return (
      <ToolFrame meta={meta}>
        <div className="mx-auto max-w-2xl">
          <ToolDrop
            accept="application/pdf,.pdf"
            onFiles={(files) => {
              const file = files[0];
              if (file) void loadFile(file);
            }}
            title="Drop a PDF with a fillable form"
            hint=".pdf with text boxes, checkboxes, dropdowns or radio buttons · up to 150 MB · stays on this device"
            icon={<FormInput size={18} strokeWidth={2.2} aria-hidden="true" />}
            onSample={() => void loadSample()}
            sampleLabel="Try it with a sample form PDF"
            sampleBusy={sampleBusy}
          />
          <p className="mt-4 text-center font-mono text-[11px] leading-relaxed text-mute">
            All For One detects the PDF&apos;s AcroForm fields, lets you fill them in, and saves the filled form — optionally
            flattening the fields into the page so nothing can be edited afterwards.
          </p>
          {loadError && (
            <Notice tone="error" className="mt-4">
              {loadError}
            </Notice>
          )}
        </div>
      </ToolFrame>
    );
  }

  if (fields.length === 0) {
    return (
      <ToolFrame meta={meta}>
        <div className="mx-auto max-w-2xl">
          <div className="panel p-6 text-center" data-testid="forms-empty">
            <FormInput size={26} className="mx-auto text-amber" aria-hidden="true" />
            <p className="mt-3 text-[15px] font-semibold text-paper">No fillable form fields were found in this PDF</p>
            <p className="mx-auto mt-2 max-w-md text-[12.5px] leading-relaxed text-paper-dim">
              It may be a flat/scanned PDF, a form whose fields were already flattened, or an XFA-only form that pdf-lib can&apos;t
              read. You can still read or annotate it with another All For One PDF tool.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button type="button" className="btn btn-secondary px-3 py-2 text-[12.5px]" onClick={resetSource}>
                Choose a different PDF
              </button>
            </div>
          </div>
        </div>
      </ToolFrame>
    );
  }

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.12fr)_minmax(310px,0.88fr)]">
        <div className="flex flex-col gap-4">
          <section className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[3px] border border-rule bg-[#050807] text-paper-dim">
                <FileText size={16} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-semibold text-paper" title={source.name}>
                  {source.name}
                </p>
                <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {source.pageCount} {source.pageCount === 1 ? "page" : "pages"} · {fields.length} form {fields.length === 1 ? "field" : "fields"} · {formatBytes(source.size)}
                </p>
              </div>
            </div>
            <button type="button" className="btn btn-ghost shrink-0 px-2.5 py-1.5 text-[12px]" onClick={resetSource} disabled={busy}>
              <X size={13} aria-hidden="true" /> Different PDF
            </button>
          </section>

          <section className="panel overflow-hidden" aria-label="Form fields">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-2.5">
              <p className="field-label">Fill the form</p>
              <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                {editableFields.length} editable{unsupportedFields.length > 0 ? ` · ${unsupportedFields.length} not editable` : ""}
              </span>
            </div>
            <div className="flex flex-col gap-4 p-4">
              {source.xfa && (
                <Notice tone="warn">
                  <span data-testid="forms-xfa-note">
                    This PDF carries an XFA form. Fields are filled in the AcroForm layer only — some viewers show the XFA copy instead.
                  </span>
                </Notice>
              )}
              {editableFields.map((field, index) => {
                const value = values[field.name] ?? "";
                const id = `form-field-${index}`;
                const disabled = busy || field.readOnly === true;
                return (
                  <div key={field.name} className="rounded-[3px] border border-rule bg-ink-2/35 px-3 py-3" data-testid={`form-field-${field.name}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor={id} className="text-[12.5px] font-semibold text-paper">
                        {field.name}
                      </label>
                      <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-mute">
                        {kindLabel(field.kind)}
                        {field.required ? " · required" : ""}
                        {field.readOnly ? " · read-only" : ""}
                      </span>
                    </div>

                    {field.kind === "text" && (
                      <textarea
                        id={id}
                        value={value}
                        rows={field.multiline ? 3 : 1}
                        maxLength={field.maxLength}
                        disabled={disabled}
                        onChange={(event) => setValue(field.name, event.target.value)}
                        className="input-dark mt-2 w-full resize-y text-[13px]"
                        data-testid={`form-input-${field.name}`}
                      />
                    )}
                    {(field.kind === "text" && (field.maxLength !== undefined || field.multiline)) && (
                      <p className="mt-1 font-mono text-[9.5px] uppercase tracking-[0.08em] text-mute">
                        {field.multiline ? "Multi-line" : "Single-line"}
                        {field.maxLength !== undefined ? ` · max ${field.maxLength} characters (${value.length}/${field.maxLength})` : ""}
                      </p>
                    )}

                    {field.kind === "checkbox" && (
                      <label className="mt-2 flex cursor-pointer items-center gap-2 text-[12.5px] text-paper-dim">
                        <input
                          id={id}
                          type="checkbox"
                          className="checkbox"
                          checked={value === "true"}
                          disabled={disabled}
                          onChange={(event) => setValue(field.name, event.target.checked ? "true" : "false")}
                          data-testid={`form-input-${field.name}`}
                        />
                        <span>{value === "true" ? "Checked" : "Not checked"}</span>
                      </label>
                    )}

                    {field.kind === "dropdown" && (
                      <select
                        id={id}
                        value={(field.options ?? []).includes(value) ? value : ""}
                        disabled={disabled}
                        onChange={(event) => setValue(field.name, event.target.value)}
                        className="input-dark mt-2 w-full text-[13px]"
                        data-testid={`form-input-${field.name}`}
                      >
                        <option value="">— blank —</option>
                        {(field.options ?? []).map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    )}

                    {field.kind === "radio" && (
                      <div className="mt-2 flex flex-wrap gap-3" role="radiogroup" aria-label={field.name}>
                        {(field.options ?? []).map((option) => (
                          <label key={option} className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-paper-dim">
                            <input
                              type="radio"
                              name={`radio-${field.name}`}
                              className="accent-flame"
                              checked={value === option}
                              disabled={disabled}
                              onChange={() => setValue(field.name, option)}
                              data-testid={`form-input-${field.name}-${option}`}
                            />
                            {option}
                          </label>
                        ))}
                        {value && (
                          <button type="button" className="btn btn-ghost px-2 py-1 text-[11px]" onClick={() => setValue(field.name, "")} disabled={disabled}>
                            Clear
                          </button>
                        )}
                      </div>
                    )}

                    {field.kind === "optionlist" && (
                      <select
                        id={id}
                        multiple
                        size={Math.min(5, Math.max(2, (field.options ?? []).length))}
                        value={value.split(/\r?\n/).filter(Boolean)}
                        disabled={disabled}
                        onChange={(event) => setValue(field.name, Array.from(event.target.selectedOptions).map((option) => option.value).join("\n"))}
                        className="input-dark mt-2 w-full text-[13px]"
                        data-testid={`form-input-${field.name}`}
                      >
                        {(field.options ?? []).map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    )}

                    {field.note && <p className="mt-1.5 text-[11.5px] leading-relaxed text-amber">{field.note}</p>}
                  </div>
                );
              })}

              {unsupportedFields.length > 0 && (
                <div className="rounded-[3px] border border-rule bg-ink-2/25 px-3 py-2.5 text-[12px] leading-relaxed text-paper-dim" data-testid="forms-unsupported">
                  <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-amber">Not editable here</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {unsupportedFields.map((field) => (
                      <li key={field.name}>
                        <span className="font-mono text-[11px] text-paper">{field.name}</span> — {field.typeName}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </section>

          <Notice tone="info">
            <p className="font-medium">How form filling works</p>
            <p className="mt-1 text-paper-dim">
              All For One reads the PDF&apos;s AcroForm with pdf-lib, maps every text box, checkbox, dropdown, radio group and
              list, and writes your values back into the existing fields — appearance is updated by pdf-lib. Choosing{" "}
              <strong className="font-semibold text-paper">Flatten form fields</strong> draws each value into the page content and
              removes the interactive fields so the result can&apos;t be edited as a form. XFA-only forms aren&apos;t supported.
            </p>
          </Notice>
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="Save filled form">
            <div className="flex items-center gap-2">
              <FormInput size={15} className="text-flame" aria-hidden="true" />
              <p className="field-label">Save filled PDF</p>
            </div>

            <div className="mt-3 rounded-[3px] border border-rule bg-ink-2/50 px-3 py-2.5 text-[12px] leading-relaxed text-paper-dim" data-testid="forms-summary">
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">Form</p>
              <p className="mt-1">
                {fields.length} {fields.length === 1 ? "field" : "fields"} detected on {source.pageCount} {source.pageCount === 1 ? "page" : "pages"} ·{" "}
                <span className={changed ? "font-semibold text-mint" : ""}>{changed ? "you have unsaved edits" : "showing the values already saved in the file"}</span>
              </p>
            </div>

            <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-[3px] border border-rule bg-ink-2/40 px-3 py-2.5 text-[12.5px] text-paper-dim">
              <input
                type="checkbox"
                className="checkbox mt-0.5"
                checked={flatten}
                onChange={(event) => {
                  setFlatten(event.target.checked);
                  clearOutcome();
                }}
                data-testid="forms-flatten"
              />
              <span>
                <span className="font-semibold text-paper">Flatten form fields</span>
                <span className="mt-0.5 block text-[11.5px] leading-snug">
                  Draw the answers permanently into the page and remove the interactive fields. Leave off to keep the form
                  editable for whoever receives it.
                </span>
              </span>
            </label>

            <button
              type="button"
              className="btn btn-primary mt-4 w-full justify-center px-3 py-2.5 text-[13px]"
              onClick={() => void fill()}
              disabled={busy}
              data-testid="forms-save"
            >
              {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
              {flatten ? "Save & flatten PDF" : "Save filled PDF"}
            </button>
            <p className="mt-1.5 text-center font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
              {changed ? "Only changed fields are rewritten" : "Saves the values currently shown"}
            </p>

            {error && (
              <Notice tone="error" className="mt-3">
                <span data-testid="forms-error">{error}</span>
              </Notice>
            )}

            {outcome && (
              <div className="mt-4 rounded-[3px] border border-mint/35 bg-mint/5 px-3 py-2.5" data-testid="forms-saved">
                <p className="flex items-center gap-2 text-[12.5px] font-semibold text-mint">
                  <Download size={14} aria-hidden="true" /> Saved {outcome.name} · {formatBytes(outcome.size)}
                </p>
                <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                  {outcome.filled} {outcome.filled === 1 ? "field" : "fields"} updated · {outcome.flattened ? "flattened" : "still editable"}
                </p>
                {outcome.notices.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-[11.5px] leading-relaxed text-amber" data-testid="forms-notices">
                    {outcome.notices.map((notice) => (
                      <li key={notice}>{notice}</li>
                    ))}
                  </ul>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button type="button" className="btn btn-secondary px-2.5 py-1.5 text-[12px]" onClick={() => downloadBlob(outcome.blob, outcome.name)}>
                    <Download size={13} aria-hidden="true" /> Download again
                  </button>
                  <a className="btn btn-ghost px-2.5 py-1.5 text-[12px]" href={outcome.url} target="_blank" rel="noreferrer" data-testid="forms-open">
                    Open in a new tab
                  </a>
                </div>
              </div>
            )}
          </section>

          <Notice tone="warn">
            <p className="font-medium">Honest notes</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
              <li>Field names come from the PDF itself. Signature fields, buttons and fields inside XFA-only forms aren&apos;t edited here.</li>
              <li>Checkboxes, dropdowns and radio buttons must use the options defined in the form; unknown values are refused with a message rather than written blindly.</li>
              <li>Flattening removes the interactive fields after drawing their current values into the page. Keep an unflattened copy if the recipient may still need to edit it.</li>
              <li>Everything stays in this tab. Caps: 150 MB per PDF, standard form fields only; encrypted PDFs can&apos;t be opened.</li>
            </ul>
          </Notice>
        </aside>
      </div>
    </ToolFrame>
  );
}
