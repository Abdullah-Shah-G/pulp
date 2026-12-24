import { useState } from "react";
import { KeyRound, RefreshCw, ShieldCheck } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolFrame from "../../components/ToolFrame";
import {
  generatePassword,
  passwordPoolInfo,
  selectedCharsets,
  strengthLabel,
  type PasswordOptions,
} from "../../lib/passwords";
import { getTool } from "../registry";

const meta = getTool("password-generator")!;

const DEFAULT_OPTIONS: PasswordOptions = {
  length: 20,
  lowercase: true,
  uppercase: true,
  digits: true,
  symbols: true,
  avoidAmbiguous: true,
  requireEach: true,
};

const PRESETS: Array<{ label: string; note: string; options: PasswordOptions }> = [
  {
    label: "Easy to type",
    note: "16 chars · no symbols",
    options: { length: 16, lowercase: true, uppercase: true, digits: true, symbols: false, avoidAmbiguous: true, requireEach: false },
  },
  {
    label: "Strong",
    note: "20 chars · every type",
    options: { length: 20, lowercase: true, uppercase: true, digits: true, symbols: true, avoidAmbiguous: true, requireEach: true },
  },
  {
    label: "Maximum",
    note: "32 chars · full set",
    options: { length: 32, lowercase: true, uppercase: true, digits: true, symbols: true, avoidAmbiguous: false, requireEach: true },
  },
];

const STRENGTH_STYLES: Record<string, { bar: string; text: string }> = {
  weak: { bar: "bg-flame", text: "text-flame" },
  fair: { bar: "bg-amber", text: "text-amber" },
  good: { bar: "bg-amber", text: "text-amber" },
  strong: { bar: "bg-mint", text: "text-mint" },
  "very-strong": { bar: "bg-mint", text: "text-mint" },
};

function presetMatches(options: PasswordOptions, preset: PasswordOptions): boolean {
  return (
    options.length === preset.length &&
    options.lowercase === preset.lowercase &&
    options.uppercase === preset.uppercase &&
    options.digits === preset.digits &&
    options.symbols === preset.symbols &&
    options.avoidAmbiguous === preset.avoidAmbiguous &&
    (options.requireEach ?? true) === (preset.requireEach ?? true)
  );
}

function attempt(options: PasswordOptions): { password: string; error: string | null } {
  try {
    return { password: generatePassword(options), error: null };
  } catch (caught) {
    return {
      password: "",
      error: caught instanceof Error ? caught.message : "Couldn't generate a password with those options.",
    };
  }
}

export default function PasswordTool() {
  const [options, setOptions] = useState<PasswordOptions>(DEFAULT_OPTIONS);
  const [result, setResult] = useState(() => attempt(DEFAULT_OPTIONS));
  const [generation, setGeneration] = useState(1);

  const applyOptions = (next: PasswordOptions) => {
    setOptions(next);
    setResult(attempt(next));
    setGeneration((count) => count + 1);
  };

  const regenerate = () => {
    setResult(attempt(options));
    setGeneration((count) => count + 1);
  };

  const update = (patch: Partial<PasswordOptions>) => applyOptions({ ...options, ...patch });
  const password = result.password;
  const error = result.error;
  const pool = passwordPoolInfo(options);
  const strength = strengthLabel(pool.entropyBits);
  const strengthStyle = STRENGTH_STYLES[strength.tone]!;
  const meterWidth = `${Math.max(4, Math.min(100, (pool.entropyBits / 128) * 100))}%`;
  const sets = selectedCharsets(options);
  const requireEach = options.requireEach ?? true;
  const hasError = error !== null;
  const lengthValid = Number.isInteger(options.length) && options.length >= 4 && options.length <= 128;

  return (
    <ToolFrame meta={meta}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(300px,0.9fr)]">
        <div className="flex flex-col gap-4">
          <section className="panel overflow-hidden" aria-label="Generated password">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="grid h-8 w-8 place-items-center rounded-[3px] border border-rule bg-ink text-flame">
                  <KeyRound size={15} aria-hidden="true" />
                </span>
                <div>
                  <p className="field-label">Your password</p>
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
                    Generated locally · #{generation}
                  </p>
                </div>
              </div>
              <button type="button" className="btn btn-secondary px-3 py-2 text-[12.5px]" onClick={regenerate} disabled={hasError}>
                <RefreshCw size={14} aria-hidden="true" />
                New password
              </button>
            </div>

            <div className="bg-[#070a09] px-4 py-7 sm:px-6 sm:py-9">
              {hasError ? (
                <p className="text-center font-mono text-[13px] text-mute">Adjust the options to generate a password.</p>
              ) : (
                <p
                  className="break-all text-center font-mono text-[clamp(1.15rem,3vw,1.8rem)] font-medium leading-relaxed tracking-[0.02em] text-paper select-all"
                  aria-live="polite"
                  aria-label="Generated password"
                >
                  {password}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule-soft px-4 py-3">
              <div className="flex items-center gap-2">
                <CopyButton text={password} label="Copy password" className="btn btn-primary px-3.5 py-2 text-[13px]" />
                <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {password.length} chars
                </span>
              </div>
              <span className={`inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.12em] ${strengthStyle.text}`}>
                <ShieldCheck size={13} aria-hidden="true" />
                {strength.label}
              </span>
            </div>
          </section>

          <section className="panel p-4 sm:p-5" aria-label="Password strength">
            <div className="flex items-baseline justify-between gap-3">
              <p className="field-label">Entropy</p>
              <p className="font-mono text-[13px] tabular-nums text-paper">
                {pool.entropyBits.toFixed(1)} <span className="text-mute">bits</span>
              </p>
            </div>
            <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full border border-rule bg-ink">
              <div className={`h-full rounded-full transition-[width] duration-300 ${strengthStyle.bar}`} style={{ width: hasError ? "0%" : meterWidth }} />
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.12em] text-mute">
              <span>0</span>
              <span>~60 good · ~80 strong · 128 overkill</span>
              <span>128+</span>
            </div>

            <dl className="mt-4 grid grid-cols-3 gap-2">
              {[
                ["Pool", `${pool.alphabetSize} chars`],
                ["Length", String(lengthValid ? pool.entropyBits > 0 ? Math.floor(options.length) : options.length : "?")],
                ["Types", `${pool.setCount} of 4`],
              ].map(([label, value]) => (
                <div key={label} className="rounded-[3px] border border-rule-soft bg-ink px-3 py-2.5">
                  <dt className="font-mono text-[9.5px] uppercase tracking-[0.13em] text-mute">{label}</dt>
                  <dd className="mt-0.5 truncate font-mono text-[13px] text-paper">{value}</dd>
                </div>
              ))}
            </dl>

            <p className="hint">
              Entropy is length × log₂(pool size) — the number of coin-flip-equivalent bits an attacker would have to
              guess. The characters are drawn with your browser&apos;s cryptographic random generator.
            </p>
            <p className="hint">
              {hasError
                ? "Fix the options on the right to resume generating."
                : requireEach && sets.length > 0
                  ? `At least one character from each of the ${sets.length} selected type${sets.length === 1 ? "" : "s"} is guaranteed, then the rest is shuffled.`
                  : "Characters are drawn independently from the combined pool."}
            </p>
          </section>

          <Notice tone="warn">
            <p className="font-medium">All For One Tool never stores this password</p>
            <p className="mt-1 text-paper-dim">
              Copy it into a password manager before closing or reloading the tab — it can&apos;t be recovered. Nothing is
              logged or uploaded, and this page makes no network requests.
            </p>
          </Notice>
        </div>

        <aside className="flex flex-col gap-4">
          <section className="panel p-4 sm:p-5" aria-label="Password options">
            <p className="field-label">Quick presets</p>
            <div className="mt-2 grid gap-2">
              {PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className="flex items-center justify-between gap-3 rounded-[3px] border border-rule bg-ink px-3 py-2 text-left transition hover:border-flame"
                  aria-pressed={presetMatches(options, preset.options)}
                  onClick={() => applyOptions(preset.options)}
                >
                  <span className="text-[13px] font-semibold text-paper">{preset.label}</span>
                  <span className="font-mono text-[10.5px] text-mute">{preset.note}</span>
                </button>
              ))}
            </div>

            <div className="mt-5">
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor="pw-length" className="field-label">
                  Length
                </label>
                <input
                  type="number"
                  min={4}
                  max={128}
                  step={1}
                  value={Number.isFinite(options.length) ? options.length : ""}
                  onChange={(event) => update({ length: Number(event.target.value) })}
                  aria-label="Password length"
                  className={`input-dark w-20 py-1 text-center font-mono tabular-nums ${lengthValid ? "" : "border-flame"}`}
                />
              </div>
              <input
                id="pw-length"
                type="range"
                min={4}
                max={64}
                step={1}
                value={Math.min(64, Math.max(4, Number.isFinite(options.length) ? options.length : 16))}
                onChange={(event) => update({ length: Number(event.target.value) })}
                className="range mt-2"
              />
              {!lengthValid && <p className="hint text-amber">Use a whole number from 4 to 128.</p>}
            </div>

            <div className="mt-4">
              <p className="field-label">Characters</p>
              <div className="mt-2.5 flex flex-col gap-2.5">
                {(
                  [
                    ["lowercase", "Lowercase letters", "a–z"],
                    ["uppercase", "Uppercase letters", "A–Z"],
                    ["digits", "Digits", "0–9"],
                    ["symbols", "Symbols", "! @ # $ % …"],
                  ] as const
                ).map(([key, label, example]) => (
                  <label key={key} className="flex items-center justify-between gap-3 text-[13px] text-paper-dim">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="checkbox"
                        checked={options[key]}
                        onChange={(event) => update({ [key]: event.target.checked })}
                      />
                      {label}
                    </span>
                    <span className="font-mono text-[10.5px] text-mute">{example}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-2.5 border-t border-rule-soft pt-4">
              <label className="flex items-start gap-2 text-[13px] text-paper-dim">
                <input
                  type="checkbox"
                  className="checkbox mt-0.5"
                  checked={options.avoidAmbiguous}
                  onChange={(event) => update({ avoidAmbiguous: event.target.checked })}
                />
                <span>
                  Avoid look-alike characters
                  <span className="block font-mono text-[10px] uppercase tracking-[0.1em] text-mute">i l 1 L o 0 O</span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-[13px] text-paper-dim">
                <input
                  type="checkbox"
                  className="checkbox mt-0.5"
                  checked={requireEach}
                  onChange={(event) => update({ requireEach: event.target.checked })}
                />
                <span>
                  Use at least one of each selected type
                  <span className="block font-mono text-[10px] uppercase tracking-[0.1em] text-mute">
                    Slightly lowers raw entropy, helps with picky sign-up forms
                  </span>
                </span>
              </label>
            </div>

            {hasError && (
              <Notice tone="error" className="mt-4">
                {error}
              </Notice>
            )}
          </section>

          <Notice tone="info">
            A long password made of random words or a password-manager-generated string beats a short clever one. All For One Tool
            shows entropy but doesn&apos;t check breach lists or save anything — paste the result into your password
            manager.
          </Notice>
        </aside>
      </div>
    </ToolFrame>
  );
}
