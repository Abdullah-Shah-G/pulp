/**
 * Everyday calculators: percentage changes, VAT, discounts, savings goal,
 * loan/EMI (amortised), compound interest, salary (hourly ↔ yearly, with
 * optional unpaid leave and tax set-aside) and tip splitting. Pure maths so
 * every formula can be unit-tested without a browser.
 */

export type NumberParse = { value: number; error: string | null };

/** Parse a user-typed number, allowing thousands separators, currency symbols and a percent suffix. */
export function parseAmount(raw: string, label = "value"): NumberParse {
  const cleaned = raw.trim().replace(/[,\s]/g, "").replace(/^[$£€¥]/, "").replace(/%$/, "");
  if (cleaned.length === 0) return { value: Number.NaN, error: `Enter a ${label}.` };
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(cleaned)) return { value: Number.NaN, error: `"${raw.trim()}" isn't a number.` };
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return { value: Number.NaN, error: `Enter a finite ${label}.` };
  return { value, error: null };
}

/** Round to a number of decimal places and strip negative zero. */
export function roundTo(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) return Number.NaN;
  const factor = 10 ** decimals;
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export interface MoneyFormatOptions {
  symbol: string;
  decimals: number;
  trim?: boolean;
}

/** Format an amount with thousands grouping and a currency symbol. */
export function formatMoney(value: number, options: MoneyFormatOptions): string {
  if (!Number.isFinite(value)) return "—";
  const { symbol, decimals, trim = true } = options;
  const fixed = Math.abs(value).toFixed(decimals);
  const [whole, fraction] = fixed.split(".");
  const grouped = (whole ?? "0").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  let decimalPart = fraction ?? "";
  // trim removes trailing zeros (so 5.000000 → 5 and 12.500000 → 12.5); without trim the fixed decimals are kept.
  if (trim) decimalPart = decimalPart.replace(/0+$/, "");
  const sign = value < 0 && (grouped.replace(/0/g, "").length > 0 || decimalPart.replace(/0/g, "").length > 0) ? "-" : "";
  return `${sign}${symbol}${grouped}${decimalPart ? `.${decimalPart}` : ""}`;
}

/** What the calculator rows are labelled as. */
export interface CalcLine {
  label: string;
  value: string;
  tone?: "normal" | "highlight" | "muted";
}

export interface CalcOutcome {
  lines: CalcLine[];
  error: string | null;
  formula: string;
}

/** Percentage calculator: X% of A, and what percent X is of A and the change from A to B. */
export function percentageCalc(mode: "of" | "is" | "change", aRaw: string, bRaw: string): CalcOutcome {
  const a = parseAmount(aRaw, "first number");
  const b = parseAmount(bRaw, "second number");
  if (a.error) return { lines: [], error: a.error, formula: "" };
  if (b.error) return { lines: [], error: b.error, formula: "" };
  const aVal = a.value;
  const bVal = b.value;
  if (mode === "of") {
    const result = (aVal / 100) * bVal;
    return {
      lines: [
        { label: `${fmt(aVal)}% of ${fmt(bVal)}`, value: fmt(result), tone: "highlight" },
        { label: "As a fraction", value: fmt(aVal / 100) },
      ],
      error: null,
      formula: `${fmt(aVal)}% × ${fmt(bVal)} = ${fmt(result)}`,
    };
  }
  if (mode === "is") {
    if (aVal === 0) return { lines: [], error: "The whole (second number) can't be zero when asking what percent one number is of another.", formula: "" };
    const result = (bVal / aVal) * 100;
    return {
      lines: [
        { label: `${fmt(bVal)} is what percent of ${fmt(aVal)}?`, value: `${fmt(result)}%`, tone: "highlight" },
        { label: "Difference", value: fmt(bVal - aVal) },
      ],
      error: null,
      formula: `(${fmt(bVal)} ÷ ${fmt(aVal)}) × 100 = ${fmt(result)}%`,
    };
  }
  if (aVal === 0) return { lines: [], error: "The starting value can't be zero for a percentage change.", formula: "" };
  const change = bVal - aVal;
  const pct = (change / Math.abs(aVal)) * 100;
  return {
    lines: [
      { label: change >= 0 ? "Increase" : "Decrease", value: `${fmt(Math.abs(pct))}%`, tone: "highlight" },
      { label: "Absolute change", value: fmt(change) },
      { label: "Multiplier", value: fmt(bVal / aVal) },
    ],
    error: null,
    formula: `((${fmt(bVal)} − ${fmt(aVal)}) ÷ |${fmt(aVal)}|) × 100 = ${fmt(pct)}%`,
  };
}

function fmt(value: number): string {
  return formatMoney(value, { symbol: "", decimals: 6, trim: true });
}

export function formatNumber(value: number, maxDecimals = 2): string {
  if (!Number.isFinite(value)) return "—";
  const fixed = value.toLocaleString("en-GB", { maximumFractionDigits: maxDecimals, minimumFractionDigits: 0 });
  return fixed;
}

/** VAT calculator: add or remove VAT at a given rate. */
export function vatCalc(amountRaw: string, rateRaw: string, mode: "add" | "remove"): CalcOutcome {
  const amount = parseAmount(amountRaw, "amount");
  const rate = parseAmount(rateRaw, "VAT rate");
  if (amount.error) return { lines: [], error: amount.error, formula: "" };
  if (rate.error) return { lines: [], error: rate.error, formula: "" };
  if (rate.value < 0) return { lines: [], error: "The VAT rate can't be negative.", formula: "" };
  const r = rate.value / 100;
  const net = mode === "add" ? amount.value : amount.value / (1 + r);
  const vat = mode === "add" ? amount.value * r : amount.value - net;
  const gross = net + vat;
  return {
    lines: [
      { label: "Net (before VAT)", value: fmtAbs(net), tone: "normal" },
      { label: `VAT at ${fmt(rate.value)}%`, value: fmtAbs(vat), tone: "normal" },
      { label: "Gross (with VAT)", value: fmtAbs(gross), tone: "highlight" },
    ],
    error: null,
    formula:
      mode === "add"
        ? `${fmtAbs(amount.value)} + ${fmt(rate.value)}% = ${fmtAbs(gross)}`
        : `${fmtAbs(amount.value)} ÷ (1 + ${fmt(rate.value)}%) = ${fmtAbs(net)} net`,
  };
}

function fmtAbs(value: number): string {
  return formatMoney(value, { symbol: "", decimals: 2, trim: false });
}

/** Discount calculator: sale price, amount saved, and the effective percentage off. */
export function discountCalc(priceRaw: string, discountRaw: string, extraRaw = ""): CalcOutcome {
  const price = parseAmount(priceRaw, "price");
  const discount = parseAmount(discountRaw, "discount");
  if (price.error) return { lines: [], error: price.error, formula: "" };
  if (discount.error) return { lines: [], error: discount.error, formula: "" };
  if (price.value < 0) return { lines: [], error: "The price can't be negative.", formula: "" };
  if (discount.value < 0 || discount.value > 100) return { lines: [], error: "The discount must be between 0 and 100%.", formula: "" };
  const extra = extraRaw.trim().length > 0 ? parseAmount(extraRaw, "extra discount") : { value: 0, error: null };
  if (extra.error) return { lines: [], error: extra.error, formula: "" };
  if (extra.value < 0 || extra.value > 100) return { lines: [], error: "The extra discount must be between 0 and 100%.", formula: "" };
  const afterFirst = price.value * (1 - discount.value / 100);
  const final = afterFirst * (1 - extra.value / 100);
  const saved = price.value - final;
  const effective = price.value === 0 ? 0 : (saved / price.value) * 100;
  return {
    lines: [
      { label: "You pay", value: fmtAbs(final), tone: "highlight" },
      { label: "You save", value: fmtAbs(saved), tone: "normal" },
      { label: "Effective discount", value: `${effective.toFixed(2)}%`, tone: "muted" },
      { label: "After first discount", value: fmtAbs(afterFirst), tone: "muted" },
    ],
    error: null,
    formula:
      extra.value > 0
        ? `${fmtAbs(price.value)} × (1 − ${fmt(discount.value)}%) × (1 − ${fmt(extra.value)}%) = ${fmtAbs(final)}`
        : `${fmtAbs(price.value)} × (1 − ${fmt(discount.value)}%) = ${fmtAbs(final)}`,
  };
}

/** Amortised loan / EMI calculator. */
export interface LoanResult {
  payment: number;
  totalPaid: number;
  totalInterest: number;
  months: number;
}

export function loanCalc(principalRaw: string, annualRateRaw: string, yearsRaw: string, monthsRaw = "0"): { result: LoanResult | null; error: string | null } {
  const principal = parseAmount(principalRaw, "loan amount");
  const rate = parseAmount(annualRateRaw, "annual interest rate");
  const years = parseAmount(yearsRaw, "term in years");
  const extraMonths = monthsRaw.trim().length > 0 ? parseAmount(monthsRaw, "extra months") : { value: 0, error: null };
  if (principal.error) return { result: null, error: principal.error };
  if (rate.error) return { result: null, error: rate.error };
  if (years.error) return { result: null, error: years.error };
  if (extraMonths.error) return { result: null, error: extraMonths.error };
  if (principal.value <= 0) return { result: null, error: "The loan amount must be greater than zero." };
  if (rate.value < 0) return { result: null, error: "The interest rate can't be negative." };
  if (years.value < 0 || extraMonths.value < 0) return { result: null, error: "The term can't be negative." };
  if (!Number.isInteger(extraMonths.value)) return { result: null, error: "Extra months must be a whole number." };
  const months = Math.round(years.value * 12) + extraMonths.value;
  if (months < 1) return { result: null, error: "The term must be at least one month." };
  if (months > 600) return { result: null, error: "The term is over 50 years — check the years and months." };
  const monthlyRate = rate.value / 100 / 12;
  let payment: number;
  if (monthlyRate === 0) payment = principal.value / months;
  else if (rate.value > 0 && monthlyRate * months > 700) {
    // Very high rate × term: use the equivalent limit to avoid overflow.
    payment = principal.value * monthlyRate;
  } else {
    const growth = (1 + monthlyRate) ** months;
    payment = (principal.value * monthlyRate * growth) / (growth - 1);
  }
  const totalPaid = payment * months;
  return {
    result: { payment, totalPaid, totalInterest: totalPaid - principal.value, months },
    error: null,
  };
}

/** Compound interest with optional regular monthly contributions. */
export interface CompoundResult {
  futureValue: number;
  totalContributions: number;
  interestEarned: number;
  months: number;
}

export function compoundCalc(
  principalRaw: string,
  monthlyRaw: string,
  annualRateRaw: string,
  yearsRaw: string,
  compoundsPerYear: 1 | 4 | 12 | 365 = 12,
): { result: CompoundResult | null; error: string | null } {
  const principal = parseAmount(principalRaw, "starting amount");
  const monthly = parseAmount(monthlyRaw, "monthly contribution");
  const rate = parseAmount(annualRateRaw, "annual interest rate");
  const years = parseAmount(yearsRaw, "number of years");
  if (principal.error) return { result: null, error: principal.error };
  if (monthly.error) return { result: null, error: monthly.error };
  if (rate.error) return { result: null, error: rate.error };
  if (years.error) return { result: null, error: years.error };
  if (principal.value < 0 || monthly.value < 0) return { result: null, error: "Amounts can't be negative." };
  if (rate.value < -99) return { result: null, error: "The interest rate is too negative." };
  if (years.value < 0 || years.value > 100) return { result: null, error: "Enter a term between 0 and 100 years." };
  const months = Math.round(years.value * 12);
  const periodicRate = rate.value / 100 / compoundsPerYear;
  const periods = Math.round(years.value * compoundsPerYear);
  let balance = principal.value;
  if (principal.value > 0) {
    if (Math.abs(periodicRate) < 1e-12) balance = principal.value;
    else balance = principal.value * (1 + periodicRate) ** periods;
  }
  // Contributions are made monthly and compounded at the same annual rate
  // converted to a monthly rate (standard "monthly contribution" approximation).
  const monthlyRate = rate.value / 100 / 12;
  let contributions = 0;
  if (monthly.value > 0 && months > 0) {
    if (Math.abs(monthlyRate) < 1e-12) contributions = monthly.value * months;
    else contributions = monthly.value * (((1 + monthlyRate) ** months - 1) / monthlyRate);
  }
  const futureValue = balance + contributions;
  const totalContributions = principal.value + monthly.value * months;
  return {
    result: { futureValue, totalContributions, interestEarned: futureValue - totalContributions, months },
    error: null,
  };
}

/** Salary calculator: hourly ↔ yearly with unpaid weeks and tax set-aside. */
export function salaryCalc(hourlyRaw: string, hoursPerWeekRaw: string, weeksPerYearRaw: string, taxRateRaw = "0"): { annual: number; monthly: number; weekly: number; daily: number; afterTaxAnnual: number; error: string | null } {
  const hourly = parseAmount(hourlyRaw, "hourly rate");
  const hours = parseAmount(hoursPerWeekRaw, "hours per week");
  const weeks = parseAmount(weeksPerYearRaw, "paid weeks per year");
  const tax = parseAmount(taxRateRaw, "tax rate");
  const error = hourly.error ?? hours.error ?? weeks.error ?? tax.error;
  if (error) return { annual: NaN, monthly: NaN, weekly: NaN, daily: NaN, afterTaxAnnual: NaN, error };
  if (hourly.value < 0) return { annual: NaN, monthly: NaN, weekly: NaN, daily: NaN, afterTaxAnnual: NaN, error: "The hourly rate can't be negative." };
  if (hours.value < 0 || hours.value > 168) return { annual: NaN, monthly: NaN, weekly: NaN, daily: NaN, afterTaxAnnual: NaN, error: "Hours per week must be between 0 and 168." };
  if (weeks.value <= 0 || weeks.value > 52) return { annual: NaN, monthly: NaN, weekly: NaN, daily: NaN, afterTaxAnnual: NaN, error: "Paid weeks per year must be between 1 and 52." };
  if (tax.value < 0 || tax.value > 100) return { annual: NaN, monthly: NaN, weekly: NaN, daily: NaN, afterTaxAnnual: NaN, error: "The tax rate must be between 0 and 100%." };
  const annual = hourly.value * hours.value * weeks.value;
  const weekly = hourly.value * hours.value;
  const daily = hours.value > 0 ? weekly / (hours.value / 8) : 0;
  return {
    annual,
    monthly: annual / 12,
    weekly,
    daily,
    afterTaxAnnual: annual * (1 - tax.value / 100),
    error: null,
  };
}

/** Tip calculator: tip amount, total and per-person split. */
export function tipCalc(billRaw: string, tipPctRaw: string, peopleRaw: string, roundUp = false): { tip: number; total: number; perPerson: number; tipPerPerson: number; people: number; error: string | null } {
  const bill = parseAmount(billRaw, "bill amount");
  const tipPct = parseAmount(tipPctRaw, "tip percentage");
  const people = parseAmount(peopleRaw, "number of people");
  const error = bill.error ?? tipPct.error ?? people.error;
  if (error) return { tip: NaN, total: NaN, perPerson: NaN, tipPerPerson: NaN, people: 0, error };
  if (bill.value < 0) return { tip: NaN, total: NaN, perPerson: NaN, tipPerPerson: NaN, people: 0, error: "The bill can't be negative." };
  if (tipPct.value < 0) return { tip: NaN, total: NaN, perPerson: NaN, tipPerPerson: NaN, people: 0, error: "The tip percentage can't be negative." };
  if (!Number.isInteger(people.value) || people.value < 1 || people.value > 500) {
    return { tip: NaN, total: NaN, perPerson: NaN, tipPerPerson: NaN, people: 0, error: "Enter a whole number of people between 1 and 500." };
  }
  let tip = bill.value * (tipPct.value / 100);
  let total = bill.value + tip;
  if (roundUp) {
    total = Math.ceil(total);
    // The tip reflects whatever tops the rounded-up total above the bill.
    tip = total - bill.value;
  }
  return {
    tip,
    total,
    perPerson: total / people.value,
    tipPerPerson: (total - bill.value) / people.value,
    people: people.value,
    error: null,
  };
}
