import { useState } from "react";
import { Download, Fingerprint, RefreshCw } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolFrame from "../../components/ToolFrame";
import { downloadText } from "../../lib/files";
import { ID_KINDS, MAX_ID_COUNT, generateIds, type IdKind } from "../../lib/ids";
import { getTool } from "../registry";

const meta = getTool("uuid-generator")!;

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Couldn't generate identifiers.";
}

export default function UuidTool() {
  const [kind, setKind] = useState<IdKind>("uuid-v4");
  const [count, setCount] = useState(5);
  const [ids, setIds] = useState<string[]>(() => generateIds("uuid-v4", 5));
  const [error, setError] = useState<string | null>(null);

  const countValid = Number.isInteger(count) && count >= 1 && count <= MAX_ID_COUNT;
  const selected = ID_KINDS.find((option) => option.id === kind) ?? ID_KINDS[0]!;
  const allText = ids.join("\n");

  const regenerate = (nextKind: IdKind, nextCount: number) => {
    setKind(nextKind);
    setCount(nextCount);
    try {
      setIds(generateIds(nextKind, nextCount));
      setError(null);
    } catch (caught) {
      setIds([]);
      setError(errorMessage(caught));
    }
  };

  const generateFresh = () => {
    const nextCount = countValid ? count : 5;
    regenerate(kind, nextCount);
  };

  const handleCountInput = (raw: string) => {
    const parsed = raw.trim().length === 0 ? Number.NaN : Number(raw);
    setCount(Number.isNaN(parsed) ? 0 : Math.trunc(parsed));
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= MAX_ID_COUNT) {
      try {
        setIds(generateIds(kind, parsed));
        setError(null);
      } catch (caught) {
        setIds([]);
        setError(errorMessage(caught));
      }
    } else {
      setIds([]);
      setError(`Choose between 1 and ${MAX_ID_COUNT} identifiers.`);
    }
  };

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(300px,0.9fr)]">
        <div className="flex flex-col gap-4">
          <section className="panel flex flex-col overflow-hidden" aria-label="Generated identifiers">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <div className="flex items-center gap-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                  <Fingerprint size={15} aria-hidden="true" />
                </span>
                <div>
                  <p className="field-label">Generated identifiers</p>
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                    {selected.label} · {ids.length} generated on this device
                  </p>
                </div>
              </div>
              <button type="button" className="btn btn-secondary px-3 py-2 text-[12.5px]" onClick={generateFresh}>
                <RefreshCw size={14} aria-hidden="true" />
                New IDs
              </button>
            </div>

            {ids.length === 0 ? (
              <div className="flex min-h-[300px] flex-1 items-center justify-center px-6 py-10 text-center text-[13.5px] text-mute">
                {error ?? "Pick a type and a count, then generate."}
              </div>
            ) : (
              <ol className="max-h-[440px] divide-y divide-rule-soft overflow-y-auto">
                {ids.map((id, index) => (
                  <li key={`${id}-${index}`} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <span className="min-w-0 select-all break-all font-mono text-[12.5px] leading-relaxed text-paper">
                      <span className="mr-2 inline-block w-6 select-none text-right text-[10px] tabular-nums text-mute" aria-hidden="true">
                        {index + 1}
                      </span>
                      {id}
                    </span>
                    <CopyButton text={id} label="Copy" className="btn btn-ghost shrink-0 px-2 py-1 text-[11px]" />
                  </li>
                ))}
              </ol>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule-soft px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <CopyButton text={allText} label="Copy all" className="btn btn-primary px-3.5 py-2 text-[13px]" />
                <button
                  type="button"
                  className="btn btn-secondary px-3 py-2 text-[12.5px]"
                  onClick={() => downloadText(`${allText}\n`, `allforone-${kind}-ids.txt`)}
                  disabled={ids.length === 0}
                >
                  <Download size={14} aria-hidden="true" />
                  Save .txt
                </button>
              </div>
              <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                {ids.length} {ids.length === 1 ? "identifier" : "identifiers"}
              </span>
            </div>
          </section>

          {error && (
            <Notice tone="error">
              {error}
            </Notice>
          )}
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="Identifier options">
            <p className="field-label">Identifier type</p>
            <div className="seg mt-2 grid-cols-3" role="group" aria-label="Identifier type">
              {ID_KINDS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className="seg-btn"
                  aria-pressed={kind === option.id}
                  onClick={() => regenerate(option.id, countValid ? count : 5)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <p className="hint">{selected.hint}</p>

            <div className="mt-5">
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor="id-count" className="field-label">
                  How many
                </label>
                <span className="font-mono text-[11px] text-mute">1–{MAX_ID_COUNT} per click</span>
              </div>
              <div className="mt-2 flex items-center gap-3">
                <input
                  id="id-count"
                  type="range"
                  min={1}
                  max={MAX_ID_COUNT}
                  step={1}
                  value={countValid ? count : 1}
                  onChange={(event) => regenerate(kind, Number(event.target.value))}
                  className="range flex-1"
                />
                <input
                  type="number"
                  min={1}
                  max={MAX_ID_COUNT}
                  step={1}
                  value={Number.isFinite(count) ? count : ""}
                  onChange={(event) => handleCountInput(event.target.value)}
                  aria-label="Number of identifiers"
                  className={`input-dark w-20 py-1.5 text-center font-mono tabular-nums ${countValid ? "" : "border-flame"}`}
                />
              </div>
              <p className="hint">Changing the type or count makes a fresh set right away.</p>
            </div>

            <p className="field-label mt-5">Formats</p>
            <ul className="mt-2 space-y-2 text-[12px] leading-relaxed text-paper-dim">
              <li>
                <span className="font-mono text-[11px] text-paper">UUID v4</span> — 36 chars, 122 random bits.
              </li>
              <li>
                <span className="font-mono text-[11px] text-paper">UUID v7</span> — 48-bit Unix ms timestamp + 74 random
                bits; sorts by time.
              </li>
              <li>
                <span className="font-mono text-[11px] text-paper">ULID</span> — 26-char Crockford base32; timestamp +
                80 random bits, no I/L/O/U.
              </li>
            </ul>
          </section>

          <Notice tone="info">
            <p className="font-medium">Randomness comes from Web Crypto</p>
            <p className="mt-1 text-paper-dim">
              Identifiers are generated in this tab with your browser&apos;s cryptographic random generator and never
              logged or uploaded. Time-ordered IDs (v7 and ULID) are not secret tokens — use a password generator for
              anything that protects an account.
            </p>
          </Notice>
        </aside>
      </div>
    </ToolFrame>
  );
}
