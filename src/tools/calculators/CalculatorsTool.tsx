import { useMemo, useState } from "react";
import { Calculator, Percent, PiggyBank, Receipt, Sparkles, Wallet } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolFrame from "../../components/ToolFrame";
import {
  compoundCalc,
  discountCalc,
  formatMoney,
  formatNumber,
  loanCalc,
  percentageCalc,
  salaryCalc,
  tipCalc,
  vatCalc,
  type CalcLine,
} from "../../lib/calculators";
import { getTool } from "../registry";

const meta = getTool("calculators")!;

type CalcId = "percentage" | "vat" | "discount" | "loan" | "compound" | "salary" | "tip";

const CALCULATORS: Array<{ id: CalcId; label: string; blurb: string }> = [
  { id: "percentage", label: "Percentage", blurb: "Percent of a number, what percent one number is of another, and percentage increase or decrease." },
  { id: "vat", label: "VAT / sales tax", blurb: "Add VAT to a net amount or pull VAT out of a gross amount at any rate." },
  { id: "discount", label: "Discount", blurb: "Sale price after one or two stacked percentage discounts, and what you save." },
  { id: "loan", label: "Loan / EMI", blurb: "Monthly repayment, total paid and total interest for an amortised loan." },
  { id: "compound", label: "Compound interest", blurb: "Growth of a lump sum with optional monthly contributions and your chosen compounding frequency." },
  { id: "salary", label: "Salary", blurb: "Turn an hourly rate into yearly, monthly, weekly and daily pay, with unpaid weeks and tax set-aside." },
  { id: "tip", label: "Tip split", blurb: "Tip, total and per-person amount for any bill, with optional round-up." },
];

function currencySymbol(code: string): string {
  if (code === "GBP") return "£";
  if (code === "EUR") return "€";
  if (code === "JPY") return "¥";
  if (code === "INR") return "₹";
  return "$";
}

function ResultLines({ lines, symbol }: { lines: CalcLine[]; symbol: string }) {
  return (
    <div className="grid gap-2" data-testid="calc-results">
      {lines.map((line) => (
        <div
          key={line.label}
          className={`flex items-baseline justify-between gap-3 rounded-[3px] border px-3 py-2.5 ${
            line.tone === "highlight" ? "border-mint/40 bg-mint/5" : "border-rule bg-ink-2/40"
          }`}
        >
          <span className="text-[12px] text-paper-dim">{line.label}</span>
          <span className={`font-mono tabular-nums ${line.tone === "highlight" ? "text-[17px] font-semibold text-mint" : line.tone === "muted" ? "text-[12px] text-mute" : "text-[14px] text-paper"}`}>
            {line.value.startsWith("-") ? `-${symbol}${line.value.slice(1)}` : line.value.includes("%") || !/^[\d,.]+$/.test(line.value) ? line.value : `${symbol}${line.value}`}
          </span>
        </div>
      ))}
    </div>
  );
}

function Field({ id, label, value, onChange, placeholder, hint, error, suffix }: { id: string; label: string; value: string; onChange: (value: string) => void; placeholder?: string; hint?: string; error?: string | null; suffix?: string }) {
  return (
    <div>
      <label htmlFor={id} className="field-label block">
        {label}
      </label>
      <div className="relative mt-1.5">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={Boolean(error)}
          className={`input-dark w-full font-mono text-[14px] ${suffix ? "pr-10" : ""} ${error ? "border-flame" : ""}`}
          data-testid={id}
        />
        {suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[11px] text-mute">{suffix}</span>}
      </div>
      {error ? (
        <p className="mt-1 text-[11.5px] text-flame" data-testid={`${id}-error`}>
          {error}
        </p>
      ) : hint ? (
        <p className="hint mt-1">{hint}</p>
      ) : null}
    </div>
  );
}

function FormulaBox({ formula, onCopy }: { formula: string; onCopy?: string }) {
  if (!formula) return null;
  return (
    <div className="mt-3 flex items-center justify-between gap-2 rounded-[3px] border border-rule bg-[#050807] px-3 py-2">
      <code className="min-w-0 break-words font-mono text-[11.5px] text-paper-dim" data-testid="calc-formula">
        {formula}
      </code>
      <CopyButton text={onCopy ?? formula} label="Copy" className="btn btn-ghost shrink-0 px-2 py-1 text-[11px]" />
    </div>
  );
}

export default function CalculatorsTool() {
  const [calc, setCalc] = useState<CalcId>("percentage");
  const [currency, setCurrency] = useState("USD");
  const symbol = currencySymbol(currency);

  // Percentage
  const [pctMode, setPctMode] = useState<"of" | "is" | "change">("of");
  const [pctA, setPctA] = useState("15");
  const [pctB, setPctB] = useState("200");

  // VAT
  const [vatMode, setVatMode] = useState<"add" | "remove">("add");
  const [vatAmount, setVatAmount] = useState("100");
  const [vatRate, setVatRate] = useState("20");

  // Discount
  const [price, setPrice] = useState("80");
  const [discount, setDiscount] = useState("25");
  const [extraDiscount, setExtraDiscount] = useState("");

  // Loan
  const [loanAmount, setLoanAmount] = useState("200000");
  const [loanRate, setLoanRate] = useState("5");
  const [loanYears, setLoanYears] = useState("25");
  const [loanMonths, setLoanMonths] = useState("0");

  // Compound
  const [startAmount, setStartAmount] = useState("1000");
  const [monthly, setMonthly] = useState("100");
  const [compoundRate, setCompoundRate] = useState("7");
  const [compoundYears, setCompoundYears] = useState("10");
  const [frequency, setFrequency] = useState<1 | 4 | 12 | 365>(12);

  // Salary
  const [hourly, setHourly] = useState("20");
  const [hoursWeek, setHoursWeek] = useState("40");
  const [weeksYear, setWeeksYear] = useState("52");
  const [taxRate, setTaxRate] = useState("20");

  // Tip
  const [bill, setBill] = useState("120");
  const [tipPct, setTipPct] = useState("15");
  const [people, setPeople] = useState("4");
  const [roundUp, setRoundUp] = useState(false);

  const percentage = useMemo(() => percentageCalc(pctMode, pctA, pctB), [pctA, pctB, pctMode]);
  const vat = useMemo(() => vatCalc(vatAmount, vatRate, vatMode), [vatAmount, vatMode, vatRate]);
  const discountOut = useMemo(() => discountCalc(price, discount, extraDiscount), [discount, extraDiscount, price]);
  const loan = useMemo(() => loanCalc(loanAmount, loanRate, loanYears, loanMonths), [loanAmount, loanMonths, loanRate, loanYears]);
  const compound = useMemo(() => compoundCalc(startAmount, monthly, compoundRate, compoundYears, frequency), [compoundRate, compoundYears, frequency, monthly, startAmount]);
  const salary = useMemo(() => salaryCalc(hourly, hoursWeek, weeksYear, taxRate), [hourly, hoursWeek, taxRate, weeksYear]);
  const tip = useMemo(() => tipCalc(bill, tipPct, people, roundUp), [bill, people, roundUp, tipPct]);

  const current = CALCULATORS.find((entry) => entry.id === calc)!;

  const loanLines: CalcLine[] = loan.result
    ? [
        { label: "Monthly payment", value: formatMoney(loan.result.payment, { symbol: "", decimals: 2, trim: false }), tone: "highlight" },
        { label: "Total paid over the term", value: formatMoney(loan.result.totalPaid, { symbol: "", decimals: 2, trim: false }) },
        { label: "Total interest", value: formatMoney(loan.result.totalInterest, { symbol: "", decimals: 2, trim: false }) },
        { label: "Number of payments", value: `${loan.result.months} months` },
      ]
    : [];

  const compoundLines: CalcLine[] = compound.result
    ? [
        { label: "Future value", value: formatMoney(compound.result.futureValue, { symbol: "", decimals: 2, trim: false }), tone: "highlight" },
        { label: "Total contributions", value: formatMoney(compound.result.totalContributions, { symbol: "", decimals: 2, trim: false }) },
        { label: "Interest earned", value: formatMoney(compound.result.interestEarned, { symbol: "", decimals: 2, trim: false }) },
        { label: "Months invested", value: `${compound.result.months} months` },
      ]
    : [];

  const salaryLines: CalcLine[] = salary.error
    ? []
    : [
        { label: "Yearly, before tax", value: formatMoney(salary.annual, { symbol: "", decimals: 2, trim: false }), tone: "highlight" },
        { label: "Monthly, before tax", value: formatMoney(salary.monthly, { symbol: "", decimals: 2, trim: false }) },
        { label: "Weekly", value: formatMoney(salary.weekly, { symbol: "", decimals: 2, trim: false }) },
        { label: "Daily (8-hour day)", value: formatMoney(salary.daily, { symbol: "", decimals: 2, trim: false }) },
        { label: "Yearly, after tax set-aside", value: formatMoney(salary.afterTaxAnnual, { symbol: "", decimals: 2, trim: false }) },
      ];

  const tipLines: CalcLine[] = tip.error
    ? []
    : [
        { label: "Tip", value: formatMoney(tip.tip, { symbol: "", decimals: 2, trim: false }) },
        { label: "Total to pay", value: formatMoney(tip.total, { symbol: "", decimals: 2, trim: false }), tone: "highlight" },
        { label: `Per person (${tip.people})`, value: formatMoney(tip.perPerson, { symbol: "", decimals: 2, trim: false }), tone: "highlight" },
        { label: "Tip per person", value: formatMoney(tip.tipPerPerson, { symbol: "", decimals: 2, trim: false }), tone: "muted" },
      ];

  const copySummary = () => {
    const lines = (() => {
      if (calc === "percentage") return percentage.lines;
      if (calc === "vat") return vat.lines;
      if (calc === "discount") return discountOut.lines;
      if (calc === "loan") return loanLines;
      if (calc === "compound") return compoundLines;
      if (calc === "salary") return salaryLines;
      return tipLines;
    })();
    const formula = calc === "percentage" ? percentage.formula : calc === "vat" ? vat.formula : calc === "discount" ? discountOut.formula : "";
    return [
      `${current.label}${symbol ? ` (${currency})` : ""}`,
      ...(formula ? [formula] : []),
      ...lines.map((line) => `${line.label}: ${(line.value.includes("%") || /[a-z]/i.test(line.value)) ? line.value : `${symbol}${line.value}`}`),
    ].join("\n");
  };

  return (
    <ToolFrame meta={meta}>
      <div className="flex flex-col gap-5">
        <section className="panel p-3 sm:p-4" aria-label="Calculator">
          <div className="seg grid-cols-2 sm:grid-cols-4 lg:grid-cols-7" role="group" aria-label="Calculator type">
            {CALCULATORS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className="seg-btn px-2 py-2.5 text-[12px]"
                aria-pressed={calc === entry.id}
                onClick={() => setCalc(entry.id)}
                data-testid={`calc-tab-${entry.id}`}
              >
                {entry.label}
              </button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1">
            <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-mute">{current.blurb}</p>
            <label className="flex items-center gap-2 text-[11.5px] text-paper-dim">
              Currency
              <select
                value={currency}
                onChange={(event) => setCurrency(event.target.value)}
                className="input-dark py-1 text-[12px]"
                aria-label="Currency symbol"
                data-testid="calc-currency"
              >
                <option value="USD">$ USD</option>
                <option value="GBP">£ GBP</option>
                <option value="EUR">€ EUR</option>
                <option value="JPY">¥ JPY</option>
                <option value="INR">₹ INR</option>
              </select>
            </label>
          </div>
        </section>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.9fr)]">
          <section className="panel p-4 sm:p-6" aria-label="Inputs">
            {calc === "percentage" && (
              <div className="flex flex-col gap-4">
                <div>
                  <p className="field-label">Question</p>
                  <div className="seg mt-2 grid-cols-3" role="group" aria-label="Percentage question">
                    <button type="button" className="seg-btn" aria-pressed={pctMode === "of"} onClick={() => setPctMode("of")} data-testid="pct-mode-of">
                      X% of Y
                    </button>
                    <button type="button" className="seg-btn" aria-pressed={pctMode === "is"} onClick={() => setPctMode("is")} data-testid="pct-mode-is">
                      X is what % of Y
                    </button>
                    <button type="button" className="seg-btn" aria-pressed={pctMode === "change"} onClick={() => setPctMode("change")} data-testid="pct-mode-change">
                      % change
                    </button>
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id="pct-a" label={pctMode === "of" ? "Percentage (X)" : pctMode === "is" ? "Part (X)" : "From"} value={pctA} onChange={setPctA} suffix={pctMode === "of" ? "%" : undefined} error={percentage.error} />
                  <Field id="pct-b" label={pctMode === "of" ? "Of value (Y)" : pctMode === "is" ? "Whole (Y)" : "To"} value={pctB} onChange={setPctB} error={percentage.error} />
                </div>
                {percentage.error && <Notice tone="error">{percentage.error}</Notice>}
                <ResultLines lines={percentage.lines} symbol="" />
                <FormulaBox formula={percentage.formula} />
              </div>
            )}

            {calc === "vat" && (
              <div className="flex flex-col gap-4">
                <div className="seg grid-cols-2" role="group" aria-label="VAT direction">
                  <button type="button" className="seg-btn" aria-pressed={vatMode === "add"} onClick={() => setVatMode("add")} data-testid="vat-mode-add">
                    Add VAT to net
                  </button>
                  <button type="button" className="seg-btn" aria-pressed={vatMode === "remove"} onClick={() => setVatMode("remove")} data-testid="vat-mode-remove">
                    Remove VAT from gross
                  </button>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id="vat-amount" label={vatMode === "add" ? "Net amount" : "Gross amount"} value={vatAmount} onChange={setVatAmount} suffix={symbol} error={vat.error} />
                  <Field id="vat-rate" label="VAT rate" value={vatRate} onChange={setVatRate} suffix="%" error={vat.error} hint="e.g. 20 for 20%, 5 for reduced rate" />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {["0", "5", "7.5", "15", "20", "21", "25"].map((rate) => (
                    <button key={rate} type="button" className="rounded-[3px] border border-rule bg-ink-2/50 px-2.5 py-1 font-mono text-[11px] text-paper-dim hover:border-mute" onClick={() => setVatRate(rate)} data-testid={`vat-rate-${rate}`}>
                      {rate}%
                    </button>
                  ))}
                </div>
                {vat.error && <Notice tone="error">{vat.error}</Notice>}
                <ResultLines lines={vat.lines} symbol={symbol} />
                <FormulaBox formula={vat.formula.replace(/(^|[^\w])(\d[\d,.]*)/g, (_match, prefix: string, digits: string) => `${prefix}${symbol}${digits}`)} />
              </div>
            )}

            {calc === "discount" && (
              <div className="flex flex-col gap-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field id="price" label="Original price" value={price} onChange={setPrice} suffix={symbol} error={discountOut.error} />
                  <Field id="discount" label="Discount" value={discount} onChange={setDiscount} suffix="%" error={discountOut.error} />
                  <Field id="extra-discount" label="Extra discount (optional)" value={extraDiscount} onChange={setExtraDiscount} suffix="%" placeholder="e.g. 10" error={discountOut.error} hint="Stacks after the first" />
                </div>
                {discountOut.error && <Notice tone="error">{discountOut.error}</Notice>}
                <ResultLines lines={discountOut.lines} symbol={symbol} />
                <FormulaBox formula={discountOut.formula.replace(/(^|[^\w])(\d[\d,.]*)/g, (_match, prefix: string, digits: string) => `${prefix}${symbol}${digits}`)} />
              </div>
            )}

            {calc === "loan" && (
              <div className="flex flex-col gap-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id="loan-amount" label="Loan amount" value={loanAmount} onChange={setLoanAmount} suffix={symbol} error={loan.error} />
                  <Field id="loan-rate" label="Annual interest rate" value={loanRate} onChange={setLoanRate} suffix="%" error={loan.error} />
                  <Field id="loan-years" label="Term" value={loanYears} onChange={setLoanYears} suffix="years" error={loan.error} />
                  <Field id="loan-months" label="Plus extra months" value={loanMonths} onChange={setLoanMonths} suffix="months" error={loan.error} />
                </div>
                {loan.error && <Notice tone="error">{loan.error}</Notice>}
                <ResultLines lines={loanLines} symbol={symbol} />
                {loan.result && (
                  <FormulaBox
                    formula={`P × r × (1+r)^n ÷ ((1+r)^n − 1) with P=${symbol}${formatNumber(Number(loanAmount.replace(/[^0-9.-]/g, "")) || 0)}, r=${formatNumber((Number(loanRate.replace(/[^0-9.-]/g, "")) || 0) / 1200, 6)} per month, n=${loan.result.months}`}
                  />
                )}
              </div>
            )}

            {calc === "compound" && (
              <div className="flex flex-col gap-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id="compound-start" label="Starting amount" value={startAmount} onChange={setStartAmount} suffix={symbol} error={compound.error} />
                  <Field id="compound-monthly" label="Monthly contribution" value={monthly} onChange={setMonthly} suffix={symbol} error={compound.error} />
                  <Field id="compound-rate" label="Annual interest rate" value={compoundRate} onChange={setCompoundRate} suffix="%" error={compound.error} />
                  <Field id="compound-years" label="Years" value={compoundYears} onChange={setCompoundYears} suffix="years" error={compound.error} />
                </div>
                <div>
                  <p className="field-label">Compounding frequency</p>
                  <div className="seg mt-2 grid-cols-4" role="group" aria-label="Compounding frequency">
                    {([1, 4, 12, 365] as const).map((value) => (
                      <button key={value} type="button" className="seg-btn" aria-pressed={frequency === value} onClick={() => setFrequency(value)} data-testid={`compound-freq-${value}`}>
                        {value === 1 ? "Yearly" : value === 4 ? "Quarterly" : value === 12 ? "Monthly" : "Daily"}
                      </button>
                    ))}
                  </div>
                  <p className="hint mt-1.5">Monthly contributions are added monthly and grow at the annual rate ÷ 12; the starting amount uses the chosen compounding frequency.</p>
                </div>
                {compound.error && <Notice tone="error">{compound.error}</Notice>}
                <ResultLines lines={compoundLines} symbol={symbol} />
              </div>
            )}

            {calc === "salary" && (
              <div className="flex flex-col gap-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id="salary-hourly" label="Hourly rate" value={hourly} onChange={setHourly} suffix={symbol} error={salary.error} />
                  <Field id="salary-hours" label="Hours per week" value={hoursWeek} onChange={setHoursWeek} suffix="h" error={salary.error} />
                  <Field id="salary-weeks" label="Paid weeks per year" value={weeksYear} onChange={setWeeksYear} suffix="weeks" error={salary.error} hint="52 full year; lower if unpaid leave" />
                  <Field id="salary-tax" label="Tax / deduction set-aside" value={taxRate} onChange={setTaxRate} suffix="%" error={salary.error} />
                </div>
                {salary.error && <Notice tone="error">{salary.error}</Notice>}
                <ResultLines lines={salaryLines} symbol={symbol} />
                {!salary.error && <FormulaBox formula={`${symbol}${formatNumber(Number(hourly) || 0, 2)} × ${formatNumber(Number(hoursWeek) || 0, 2)} h/week × ${formatNumber(Number(weeksYear) || 0, 2)} weeks = ${symbol}${formatMoney(salary.annual, { symbol: "", decimals: 2, trim: false })}`} />}
              </div>
            )}

            {calc === "tip" && (
              <div className="flex flex-col gap-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field id="tip-bill" label="Bill" value={bill} onChange={setBill} suffix={symbol} error={tip.error} />
                  <Field id="tip-pct" label="Tip" value={tipPct} onChange={setTipPct} suffix="%" error={tip.error} />
                  <Field id="tip-people" label="People" value={people} onChange={setPeople} suffix="ppl" error={tip.error} />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {["10", "12.5", "15", "18", "20", "25"].map((value) => (
                    <button key={value} type="button" className="rounded-[3px] border border-rule bg-ink-2/50 px-2.5 py-1 font-mono text-[11px] text-paper-dim hover:border-mute" onClick={() => setTipPct(value)} data-testid={`tip-pct-${value}`}>
                      {value}%
                    </button>
                  ))}
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-[12px] text-paper-dim">
                  <input type="checkbox" className="checkbox" checked={roundUp} onChange={(event) => setRoundUp(event.target.checked)} data-testid="tip-round" />
                  Round the total up to the next whole {symbol}
                </label>
                {tip.error && <Notice tone="error">{tip.error}</Notice>}
                <ResultLines lines={tipLines} symbol={symbol} />
              </div>
            )}
          </section>

          <aside className="flex flex-col gap-4">
            <section className="panel p-4 sm:p-5" aria-label="Answer summary">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Calculator size={15} className="text-flame" aria-hidden="true" />
                  <p className="field-label">Answer</p>
                </div>
                <CopyButton text={copySummary()} label="Copy summary" className="btn btn-secondary px-2.5 py-1.5 text-[11.5px]" />
              </div>
              <pre className="mt-3 whitespace-pre-wrap break-words rounded-[3px] border border-rule bg-[#050807] p-3 font-mono text-[11.5px] leading-relaxed text-paper-dim" data-testid="calc-summary">
                {copySummary()}
              </pre>
              <p className="mt-2 text-[11px] leading-relaxed text-mute">Results update as you type and use the {currency} symbol for display; the maths is currency-agnostic.</p>
            </section>

            <section className="panel p-4 sm:p-5" aria-label="Assumptions">
              <p className="field-label">Assumptions &amp; notes</p>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-paper-dim">
                {calc === "percentage" && (
                  <>
                    <li>Percentage change uses the absolute value of the starting number as the denominator, so a change from −100 to −50 counts as a 50% increase.</li>
                    <li>A percentage rise and an equal percentage fall don&apos;t cancel out (e.g. +20% then −20% leaves 96%).</li>
                  </>
                )}
                {calc === "vat" && <li>VAT is a simple percentage on the net amount; rates aren&apos;t looked up from tax law, so enter the one that applies to you.</li>}
                {calc === "discount" && <li>A second discount is applied to the already-discounted price, so 20% then 10% is 28% off — not 30%.</li>}
                {calc === "loan" && (
                  <>
                    <li>Assumes a fixed interest rate for the whole term and payments at the end of each month (standard amortised loan formula).</li>
                    <li>Fees, insurance and variable-rate changes are not included.</li>
                  </>
                )}
                {calc === "compound" && (
                  <>
                    <li>Monthly contributions are compounded monthly at the annual rate ÷ 12; the starting lump sum uses the selected frequency.</li>
                    <li>Tax on interest, fees and inflation aren&apos;t modelled.</li>
                  </>
                )}
                {calc === "salary" && (
                  <>
                    <li>Daily pay assumes an 8-hour day. The tax set-aside is a flat percentage, not a tax calculation.</li>
                    <li>Unpaid holiday or leave lowers the number of paid weeks; 52 means paid every week.</li>
                  </>
                )}
                {calc === "tip" && <li>Rounding up uses the next whole currency unit and adds the difference to the tip.</li>}
              </ul>
            </section>

            <Notice tone="info">
              <p className="flex items-start gap-2 text-[12px] leading-relaxed">
                <Sparkles size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>Every calculation runs entirely in this tab — nothing is sent anywhere and nothing is saved beyond the current session.</span>
              </p>
            </Notice>
          </aside>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-hidden="true">
          {[
            { icon: Percent, label: "Percentages", text: "Of, is, change" },
            { icon: Receipt, label: "Tax & discounts", text: "VAT add/remove, stacked %" },
            { icon: PiggyBank, label: "Borrowing & saving", text: "EMI, compound growth" },
            { icon: Wallet, label: "Pay & shared bills", text: "Hourly ↔ yearly, tip split" },
          ].map((item) => (
            <div key={item.label} className="panel flex items-center gap-3 px-3 py-2.5">
              <item.icon size={15} className="shrink-0 text-mute" aria-hidden="true" />
              <div>
                <p className="text-[12px] font-semibold text-paper-dim">{item.label}</p>
                <p className="font-mono text-[9.5px] uppercase tracking-[0.08em] text-mute">{item.text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </ToolFrame>
  );
}
