import { describe, expect, it } from "vitest";
import {
  compoundCalc,
  discountCalc,
  formatMoney,
  formatNumber,
  loanCalc,
  parseAmount,
  percentageCalc,
  roundTo,
  salaryCalc,
  tipCalc,
  vatCalc,
} from "../src/lib/calculators";

function valueOf(lines: Array<{ label: string; value: string }>, labelFragment: string): string | undefined {
  return lines.find((line) => line.label.toLowerCase().includes(labelFragment.toLowerCase()))?.value;
}

describe("parseAmount and formatting", () => {
  it("parses numbers with currency symbols, thousands separators and percent signs", () => {
    expect(parseAmount("$1,234.50").value).toBe(1234.5);
    expect(parseAmount(" 20% ").value).toBe(20);
    expect(parseAmount("£0.5").value).toBe(0.5);
    expect(parseAmount("-42").value).toBe(-42);
    expect(parseAmount("1e3").value).toBe(1000);
  });

  it("reports friendly errors for empty and malformed input", () => {
    expect(parseAmount("").error).toMatch(/Enter a value/i);
    expect(parseAmount("abc", "price").error).toMatch(/isn't a number/i);
    expect(parseAmount("12..3").error).toBeTruthy();
  });

  it("rounds safely and formats money with grouping and optional zero trimming", () => {
    expect(roundTo(1.005, 2)).toBeCloseTo(1.01, 5);
    expect(roundTo(-0.0001, 2)).toBe(0);
    expect(formatMoney(1234.5, { symbol: "$", decimals: 2, trim: false })).toBe("$1,234.50");
    expect(formatMoney(1234, { symbol: "£", decimals: 2, trim: false })).toBe("£1,234.00");
    expect(formatMoney(-1234.5, { symbol: "$", decimals: 2, trim: false })).toBe("-$1,234.50");
    expect(formatMoney(5, { symbol: "", decimals: 6, trim: true })).toBe("5");
    expect(formatMoney(12.5, { symbol: "", decimals: 6, trim: true })).toBe("12.5");
    expect(formatMoney(12.345678, { symbol: "", decimals: 6, trim: true })).toBe("12.345678");
    expect(formatMoney(Number.NaN, { symbol: "$", decimals: 2 })).toBe("—");
    expect(formatNumber(1234567.891, 2)).toMatch(/1,234,567/);
    expect(formatNumber(Number.POSITIVE_INFINITY)).toBe("—");
  });
});

describe("percentageCalc", () => {
  it("computes a percentage of a number", () => {
    const out = percentageCalc("of", "15", "200");
    expect(out.error).toBeNull();
    expect(out.lines[0]).toEqual({ label: "15% of 200", value: "30", tone: "highlight" });
    expect(out.formula).toBe("15% × 200 = 30");
  });

  it("computes what percent one number is of another", () => {
    const out = percentageCalc("is", "200", "50");
    expect(out.lines[0]!.value).toBe("25%");
    expect(out.lines[1]!.value).toBe("-150");
    const zeroWhole = percentageCalc("is", "0", "5");
    expect(zeroWhole.error).toMatch(/can't be zero/i);
  });

  it("computes percentage increase and decrease with sign and multiplier", () => {
    const up = percentageCalc("change", "80", "100");
    expect(up.lines[0]).toEqual({ label: "Increase", value: "25%", tone: "highlight" });
    expect(up.lines[1]!.value).toBe("20");
    expect(up.lines[2]!.value).toBe("1.25");
    const down = percentageCalc("change", "100", "75");
    expect(down.lines[0]).toEqual({ label: "Decrease", value: "25%", tone: "highlight" });
    expect(down.lines[1]!.value).toBe("-25");
    expect(percentageCalc("change", "0", "5").error).toMatch(/starting value can't be zero/i);
  });

  it("passes through input errors", () => {
    expect(percentageCalc("of", "nope", "10").error).toMatch(/isn't a number/i);
    expect(percentageCalc("of", "10", "").error).toMatch(/Enter a/i);
  });
});

describe("vatCalc", () => {
  it("adds VAT to a net amount", () => {
    const out = vatCalc("100", "20", "add");
    expect(valueOf(out.lines, "Net")).toBe("100.00");
    expect(valueOf(out.lines, "VAT at")).toBe("20.00");
    expect(valueOf(out.lines, "Gross")).toBe("120.00");
    expect(out.formula).toBe("100.00 + 20% = 120.00");
  });

  it("removes VAT from a gross amount", () => {
    const out = vatCalc("120", "20", "remove");
    expect(valueOf(out.lines, "Net")).toBe("100.00");
    expect(valueOf(out.lines, "VAT at")).toBe("20.00");
    expect(valueOf(out.lines, "Gross")).toBe("120.00");
  });

  it("rejects negative rates and bad numbers", () => {
    expect(vatCalc("100", "-5", "add").error).toMatch(/negative/i);
    expect(vatCalc("abc", "20", "add").error).toMatch(/isn't a number/i);
  });
});

describe("discountCalc", () => {
  it("applies one discount and reports effective percentage", () => {
    const out = discountCalc("80", "25");
    expect(valueOf(out.lines, "You pay")).toBe("60.00");
    expect(valueOf(out.lines, "You save")).toBe("20.00");
    expect(valueOf(out.lines, "Effective")).toBe("25.00%");
  });

  it("stacks a second discount multiplicatively rather than adding the percentages", () => {
    const out = discountCalc("100", "20", "10");
    // 100 × 0.8 × 0.9 = 72, so 28% effective — not 30%.
    expect(valueOf(out.lines, "You pay")).toBe("72.00");
    expect(valueOf(out.lines, "You save")).toBe("28.00");
    expect(valueOf(out.lines, "Effective")).toBe("28.00%");
    expect(valueOf(out.lines, "After first")).toBe("80.00");
  });

  it("rejects out-of-range discounts and negative prices", () => {
    expect(discountCalc("100", "150").error).toMatch(/between 0 and 100%/i);
    expect(discountCalc("100", "10", "-5").error).toMatch(/extra discount must be/i);
    expect(discountCalc("-100", "10").error).toMatch(/can't be negative/i);
  });
});

describe("loanCalc", () => {
  it("computes the monthly payment, total paid and interest for a standard mortgage", () => {
    const { result, error } = loanCalc("200000", "5", "25");
    expect(error).toBeNull();
    expect(result!.months).toBe(300);
    expect(result!.payment).toBeCloseTo(1169.18, 2);
    expect(result!.totalPaid).toBeCloseTo(result!.payment * 300, 6);
    expect(result!.totalInterest).toBeCloseTo(result!.totalPaid - 200000, 6);
  });

  it("handles zero interest as a simple division and supports extra months", () => {
    const zero = loanCalc("12000", "0", "1", "0").result!;
    expect(zero.payment).toBeCloseTo(1000, 6);
    expect(zero.totalInterest).toBeCloseTo(0, 6);
    const withMonths = loanCalc("1200", "0", "0", "12").result!;
    expect(withMonths.months).toBe(12);
    expect(withMonths.payment).toBeCloseTo(100, 6);
  });

  it("validates inputs clearly", () => {
    expect(loanCalc("0", "5", "25").error).toMatch(/greater than zero/i);
    expect(loanCalc("1000", "-1", "25").error).toMatch(/can't be negative/i);
    expect(loanCalc("1000", "5", "0", "0").error).toMatch(/at least one month/i);
    expect(loanCalc("1000", "5", "50", "1").error).toMatch(/over 50 years/i);
    expect(loanCalc("1000", "5", "1", "1.5").error).toMatch(/whole number/i);
  });
});

describe("compoundCalc", () => {
  it("computes compound growth of a lump sum without contributions", () => {
    const { result, error } = compoundCalc("1000", "0", "10", "1", 1);
    expect(error).toBeNull();
    expect(result!.futureValue).toBeCloseTo(1100, 6);
    expect(result!.totalContributions).toBe(1000);
    expect(result!.interestEarned).toBeCloseTo(100, 6);
  });

  it("compounds more often with a higher frequency", () => {
    const annual = compoundCalc("1000", "0", "10", "1", 1).result!.futureValue;
    const monthly = compoundCalc("1000", "0", "10", "1", 12).result!.futureValue;
    const daily = compoundCalc("1000", "0", "10", "1", 365).result!.futureValue;
    expect(monthly).toBeGreaterThan(annual);
    expect(daily).toBeGreaterThan(monthly);
    expect(monthly).toBeCloseTo(1000 * (1 + 0.1 / 12) ** 12, 6);
  });

  it("adds regular monthly contributions", () => {
    const { result } = compoundCalc("0", "100", "12", "1", 12);
    expect(result!.totalContributions).toBe(1200);
    expect(result!.futureValue).toBeGreaterThan(1200);
    expect(result!.futureValue).toBeCloseTo(100 * (((1 + 0.01) ** 12 - 1) / 0.01), 6);
    expect(result!.interestEarned).toBeCloseTo(result!.futureValue - 1200, 6);
  });

  it("handles zero rate, zero years and rejects bad ranges", () => {
    const flat = compoundCalc("500", "50", "0", "2", 12).result!;
    expect(flat.futureValue).toBeCloseTo(1700, 6);
    expect(flat.interestEarned).toBeCloseTo(0, 6);
    expect(compoundCalc("1000", "0", "5", "0", 12).result!.futureValue).toBeCloseTo(1000, 6);
    expect(compoundCalc("-1", "0", "5", "1").error).toMatch(/can't be negative/i);
    expect(compoundCalc("1", "0", "5", "101").error).toMatch(/between 0 and 100 years/i);
  });
});

describe("salaryCalc", () => {
  it("converts an hourly rate into annual, monthly, weekly and daily pay", () => {
    const out = salaryCalc("20", "40", "52", "0");
    expect(out.error).toBeNull();
    expect(out.annual).toBeCloseTo(41600, 6);
    expect(out.monthly).toBeCloseTo(41600 / 12, 6);
    expect(out.weekly).toBeCloseTo(800, 6);
    expect(out.daily).toBeCloseTo(160, 6);
    expect(out.afterTaxAnnual).toBeCloseTo(41600, 6);
  });

  it("accounts for unpaid weeks and tax set-aside", () => {
    const out = salaryCalc("25", "37.5", "46", "20");
    expect(out.annual).toBeCloseTo(43125, 6);
    expect(out.afterTaxAnnual).toBeCloseTo(34500, 6);
  });

  it("rejects impossible hours, weeks and tax rates", () => {
    expect(salaryCalc("20", "200", "52").error).toMatch(/between 0 and 168/i);
    expect(salaryCalc("20", "40", "0").error).toMatch(/between 1 and 52/i);
    expect(salaryCalc("20", "40", "52", "150").error).toMatch(/between 0 and 100%/i);
    expect(salaryCalc("-1", "40", "52").error).toMatch(/can't be negative/i);
  });
});

describe("tipCalc", () => {
  it("calculates tip, total and per-person amounts", () => {
    const out = tipCalc("120", "15", "4");
    expect(out.error).toBeNull();
    expect(out.tip).toBeCloseTo(18, 6);
    expect(out.total).toBeCloseTo(138, 6);
    expect(out.perPerson).toBeCloseTo(34.5, 6);
    expect(out.tipPerPerson).toBeCloseTo(4.5, 6);
  });

  it("can round the total up and adjust the tip accordingly", () => {
    const out = tipCalc("100", "12.5", "3", true);
    expect(out.total).toBe(113);
    expect(out.tip).toBe(13);
    expect(out.perPerson).toBeCloseTo(113 / 3, 6);
  });

  it("validates people, bill and tip", () => {
    expect(tipCalc("100", "10", "0").error).toMatch(/whole number of people/i);
    expect(tipCalc("100", "10", "2.5").error).toMatch(/whole number/i);
    expect(tipCalc("-5", "10", "2").error).toMatch(/can't be negative/i);
    expect(tipCalc("100", "-1", "2").error).toMatch(/tip percentage can't be negative/i);
  });
});
