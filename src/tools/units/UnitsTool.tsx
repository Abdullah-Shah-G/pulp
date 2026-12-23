import { useState } from "react";
import { ArrowLeftRight, Ruler } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolFrame from "../../components/ToolFrame";
import {
  convertToAll,
  convertUnits,
  formatUnitValue,
  getUnitCategory,
  parseUnitInput,
  UNIT_CATEGORIES,
  type UnitCategoryId,
} from "../../lib/units";
import { getTool } from "../registry";

const meta = getTool("unit-converter")!;

const DEFAULT_PAIRS: Record<UnitCategoryId, [string, string]> = {
  length: ["m", "ft"],
  mass: ["kg", "lb"],
  temperature: ["c", "f"],
  data: ["MB", "MiB"],
  area: ["m2", "ft2"],
  speed: ["kmh", "mph"],
  time: ["h", "min"],
};

export default function UnitsTool() {
  const [categoryId, setCategoryId] = useState<UnitCategoryId>("length");
  const [fromId, setFromId] = useState(DEFAULT_PAIRS.length[0]);
  const [toId, setToId] = useState(DEFAULT_PAIRS.length[1]);
  const [valueText, setValueText] = useState("1");

  const category = getUnitCategory(categoryId);
  const value = parseUnitInput(valueText);
  const valueValid = Number.isFinite(value);
  const result = valueValid ? convertUnits(value, categoryId, fromId, toId) : Number.NaN;
  const formattedResult = formatUnitValue(result);
  const fromUnit = category.units.find((unit) => unit.id === fromId) ?? category.units[0]!;
  const toUnit = category.units.find((unit) => unit.id === toId) ?? category.units[1]!;
  const table = valueValid ? convertToAll(value, categoryId, fromId) : [];

  const selectCategory = (next: UnitCategoryId) => {
    setCategoryId(next);
    const pair = DEFAULT_PAIRS[next];
    setFromId(pair[0]);
    setToId(pair[1]);
  };

  const swap = () => {
    setFromId(toId);
    setToId(fromId);
  };

  const belowAbsoluteZero =
    categoryId === "temperature" && valueValid && convertUnits(value, "temperature", fromId, "c") < -273.15;

  return (
    <ToolFrame meta={meta}>
      <div className="flex flex-col gap-5">
        <section className="panel p-3 sm:p-4" aria-label="Unit category">
          <div className="seg grid-cols-2 sm:grid-cols-4 lg:grid-cols-7" role="group" aria-label="Category">
            {UNIT_CATEGORIES.map((item) => (
              <button
                key={item.id}
                type="button"
                className="seg-btn px-2 py-2.5"
                aria-pressed={categoryId === item.id}
                onClick={() => selectCategory(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <p className="mt-2 px-1 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">{category.blurb}</p>
        </section>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(300px,0.95fr)]">
          <section className="panel p-4 sm:p-6" aria-label="Unit converter">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <label htmlFor="unit-value" className="field-label block">
                  Value
                </label>
                <input
                  id="unit-value"
                  type="text"
                  inputMode="decimal"
                  value={valueText}
                  onChange={(event) => setValueText(event.target.value)}
                  placeholder="Enter a number…"
                  spellCheck={false}
                  autoComplete="off"
                  className={`input-dark mt-2 font-mono text-[clamp(1.5rem,4vw,2rem)] tabular-nums ${valueValid ? "" : "border-flame"}`}
                />
                {!valueValid && <p className="hint text-amber">Type a number, for example 12.5 or 1,000.</p>}
              </div>
            </div>

            <div className="mt-5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2 sm:gap-3">
              <div className="min-w-0">
                <label htmlFor="unit-from" className="field-label block">
                  From
                </label>
                <select
                  id="unit-from"
                  className="select-dark mt-2"
                  value={fromId}
                  onChange={(event) => setFromId(event.target.value)}
                >
                  {category.units.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unit.label} ({unit.symbol})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                className="btn btn-secondary mb-0.5 h-[42px] w-[42px] shrink-0 px-0 py-0"
                onClick={swap}
                title="Swap units"
                aria-label="Swap from and to units"
              >
                <ArrowLeftRight size={16} aria-hidden="true" />
              </button>
              <div className="min-w-0">
                <label htmlFor="unit-to" className="field-label block">
                  To
                </label>
                <select
                  id="unit-to"
                  className="select-dark mt-2"
                  value={toId}
                  onChange={(event) => setToId(event.target.value)}
                >
                  {category.units.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unit.label} ({unit.symbol})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-6 rounded-[4px] border border-rule bg-[#070a09] p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="field-label">Result</p>
                <CopyButton
                  text={valueValid ? `${formattedResult} ${toUnit.symbol}` : ""}
                  label="Copy result"
                  className="btn btn-secondary px-2.5 py-1.5 text-[12px]"
                />
              </div>
              <p className="mt-2 break-all font-mono text-[clamp(1.6rem,5vw,2.6rem)] font-medium leading-tight tabular-nums text-flame">
                {valueValid ? formattedResult : "—"}
                <span className="ml-2 text-[0.55em] font-normal tracking-[0.04em] text-paper-dim">{toUnit.symbol}</span>
              </p>
              <p className="mt-3 font-mono text-[11px] leading-relaxed text-mute">
                {valueValid
                  ? `${formatUnitValue(value)} ${fromUnit.symbol} = ${formattedResult} ${toUnit.symbol}`
                  : "Enter a number to convert it."}
              </p>
            </div>

            {belowAbsoluteZero && (
              <Notice tone="warn" className="mt-4">
                <p className="font-medium">Below absolute zero</p>
                <p className="mt-1 text-paper-dim">
                  That input works out to less than −273.15 °C (0 K), which isn&apos;t physically possible. The maths
                  still runs, so treat the result as a sanity check.
                </p>
              </Notice>
            )}

            <p className="hint">
              Unit factors are exact definitions (1 in = 2.54 cm, 1 lb = 0.45359237 kg). Months and years use the average
              Gregorian lengths; results are displayed to about 12 significant digits so floating-point noise doesn&apos;t
              show up.
            </p>
          </section>

          <section className="panel overflow-hidden" aria-label="All units">
            <div className="flex items-center justify-between gap-3 border-b border-rule-soft px-4 py-3">
              <div>
                <p className="field-label">All {category.label.toLowerCase()} units</p>
                <p className="mt-1 font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">
                  {valueValid
                    ? `${formatUnitValue(value)} ${fromUnit.symbol} converted — tap a row to use it as the target`
                    : "Enter a value to fill the table"}
                </p>
              </div>
              <Ruler size={16} className="shrink-0 text-mute" aria-hidden="true" />
            </div>
            <ul className="divide-y divide-rule-soft">
              {category.units.map((unit) => {
                const row = table.find((item) => item.unit.id === unit.id);
                const isFrom = unit.id === fromId;
                const isTo = unit.id === toId;
                return (
                  <li key={unit.id}>
                    <button
                      type="button"
                      className={`flex w-full items-baseline justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-paper/5 ${
                        isTo ? "bg-flame/10" : ""
                      }`}
                      onClick={() => setToId(unit.id)}
                      title={`Convert to ${unit.label}`}
                      aria-pressed={isTo}
                    >
                      <span className="min-w-0">
                        <span className="block text-[13px] text-paper">
                          {unit.label}
                          {isFrom && <span className="tag tag-dark ml-2">from</span>}
                          {isTo && <span className="tag tag-flame ml-2">to</span>}
                        </span>
                        <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-mute">{unit.symbol}</span>
                      </span>
                      <span className="shrink-0 break-all text-right font-mono text-[13px] tabular-nums text-paper-dim">
                        {row ? formatUnitValue(row.value) : "—"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        <Notice tone="info">
          Conversions happen instantly in this tab — no lookup table is fetched. The maths is ordinary multiplication by
          exact SI definitions; Kelvin and Celsius conversions use offsets, so temperature scales don&apos;t simply
          multiply.
        </Notice>
      </div>
    </ToolFrame>
  );
}
