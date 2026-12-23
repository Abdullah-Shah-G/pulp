/** Unit definitions and conversion maths for the Unit converter. */

export type UnitCategoryId = "length" | "mass" | "temperature" | "data" | "area" | "speed" | "time";

export interface UnitDef {
  id: string;
  label: string;
  symbol: string;
  /** Multiplier to the category's base unit (unused for temperature). */
  factor: number;
}

export interface UnitCategory {
  id: UnitCategoryId;
  label: string;
  blurb: string;
  units: UnitDef[];
  /** Categories whose units are offsets rather than multipliers (temperature). */
  offsetScale?: boolean;
}

export const UNIT_CATEGORIES: UnitCategory[] = [
  {
    id: "length",
    label: "Length",
    blurb: "Metric and imperial distances.",
    units: [
      { id: "mm", label: "Millimetre", symbol: "mm", factor: 0.001 },
      { id: "cm", label: "Centimetre", symbol: "cm", factor: 0.01 },
      { id: "m", label: "Metre", symbol: "m", factor: 1 },
      { id: "km", label: "Kilometre", symbol: "km", factor: 1000 },
      { id: "in", label: "Inch", symbol: "in", factor: 0.0254 },
      { id: "ft", label: "Foot", symbol: "ft", factor: 0.3048 },
      { id: "yd", label: "Yard", symbol: "yd", factor: 0.9144 },
      { id: "mi", label: "Mile", symbol: "mi", factor: 1609.344 },
      { id: "nmi", label: "Nautical mile", symbol: "nmi", factor: 1852 },
    ],
  },
  {
    id: "mass",
    label: "Mass",
    blurb: "Weights from milligrams to tonnes.",
    units: [
      { id: "mg", label: "Milligram", symbol: "mg", factor: 0.000001 },
      { id: "g", label: "Gram", symbol: "g", factor: 0.001 },
      { id: "kg", label: "Kilogram", symbol: "kg", factor: 1 },
      { id: "t", label: "Metric tonne", symbol: "t", factor: 1000 },
      { id: "oz", label: "Ounce", symbol: "oz", factor: 0.028349523125 },
      { id: "lb", label: "Pound", symbol: "lb", factor: 0.45359237 },
      { id: "st", label: "Stone", symbol: "st", factor: 6.35029318 },
    ],
  },
  {
    id: "temperature",
    label: "Temperature",
    blurb: "Celsius, Fahrenheit and Kelvin.",
    offsetScale: true,
    units: [
      { id: "c", label: "Celsius", symbol: "°C", factor: 1 },
      { id: "f", label: "Fahrenheit", symbol: "°F", factor: 1 },
      { id: "k", label: "Kelvin", symbol: "K", factor: 1 },
    ],
  },
  {
    id: "data",
    label: "Data",
    blurb: "Decimal (KB) and binary (KiB) digital storage.",
    units: [
      { id: "bit", label: "Bit", symbol: "bit", factor: 0.125 },
      { id: "B", label: "Byte", symbol: "B", factor: 1 },
      { id: "KB", label: "Kilobyte (1000 B)", symbol: "KB", factor: 1e3 },
      { id: "MB", label: "Megabyte (1000² B)", symbol: "MB", factor: 1e6 },
      { id: "GB", label: "Gigabyte (1000³ B)", symbol: "GB", factor: 1e9 },
      { id: "TB", label: "Terabyte (1000⁴ B)", symbol: "TB", factor: 1e12 },
      { id: "KiB", label: "Kibibyte (1024 B)", symbol: "KiB", factor: 1024 },
      { id: "MiB", label: "Mebibyte (1024² B)", symbol: "MiB", factor: 1024 ** 2 },
      { id: "GiB", label: "Gibibyte (1024³ B)", symbol: "GiB", factor: 1024 ** 3 },
      { id: "TiB", label: "Tebibyte (1024⁴ B)", symbol: "TiB", factor: 1024 ** 4 },
    ],
  },
  {
    id: "area",
    label: "Area",
    blurb: "Rooms, plots, fields and countries.",
    units: [
      { id: "mm2", label: "Square millimetre", symbol: "mm²", factor: 1e-6 },
      { id: "cm2", label: "Square centimetre", symbol: "cm²", factor: 1e-4 },
      { id: "m2", label: "Square metre", symbol: "m²", factor: 1 },
      { id: "ha", label: "Hectare", symbol: "ha", factor: 1e4 },
      { id: "km2", label: "Square kilometre", symbol: "km²", factor: 1e6 },
      { id: "in2", label: "Square inch", symbol: "in²", factor: 0.00064516 },
      { id: "ft2", label: "Square foot", symbol: "ft²", factor: 0.09290304 },
      { id: "yd2", label: "Square yard", symbol: "yd²", factor: 0.83612736 },
      { id: "ac", label: "Acre", symbol: "ac", factor: 4046.8564224 },
      { id: "mi2", label: "Square mile", symbol: "mi²", factor: 2589988.110336 },
    ],
  },
  {
    id: "speed",
    label: "Speed",
    blurb: "Travel speeds and wind knots.",
    units: [
      { id: "ms", label: "Metre per second", symbol: "m/s", factor: 1 },
      { id: "kmh", label: "Kilometre per hour", symbol: "km/h", factor: 1 / 3.6 },
      { id: "mph", label: "Mile per hour", symbol: "mph", factor: 0.44704 },
      { id: "kn", label: "Knot", symbol: "kn", factor: 0.5144444444444445 },
      { id: "fts", label: "Foot per second", symbol: "ft/s", factor: 0.3048 },
    ],
  },
  {
    id: "time",
    label: "Time",
    blurb: "Milliseconds to years (months and years are averages).",
    units: [
      { id: "ms", label: "Millisecond", symbol: "ms", factor: 0.001 },
      { id: "s", label: "Second", symbol: "s", factor: 1 },
      { id: "min", label: "Minute", symbol: "min", factor: 60 },
      { id: "h", label: "Hour", symbol: "h", factor: 3600 },
      { id: "d", label: "Day", symbol: "d", factor: 86400 },
      { id: "wk", label: "Week", symbol: "wk", factor: 604800 },
      { id: "mo", label: "Month (average)", symbol: "mo", factor: 2629746 },
      { id: "yr", label: "Year (average)", symbol: "yr", factor: 31556952 },
    ],
  },
];

export function getUnitCategory(id: UnitCategoryId): UnitCategory {
  return UNIT_CATEGORIES.find((category) => category.id === id) as UnitCategory;
}

function toCelsius(value: number, fromId: string): number {
  if (fromId === "c") return value;
  if (fromId === "f") return ((value - 32) * 5) / 9;
  return value - 273.15;
}

function fromCelsius(celsius: number, toId: string): number {
  if (toId === "c") return celsius;
  if (toId === "f") return (celsius * 9) / 5 + 32;
  return celsius + 273.15;
}

/** Convert a value between two units in the same category. Throws on unknown ids. */
export function convertUnits(value: number, categoryId: UnitCategoryId, fromId: string, toId: string): number {
  const category = getUnitCategory(categoryId);
  const from = category.units.find((unit) => unit.id === fromId);
  const to = category.units.find((unit) => unit.id === toId);
  if (!from || !to) throw new Error("Unknown unit for this category.");
  if (!Number.isFinite(value)) return Number.NaN;
  if (category.offsetScale) {
    return fromCelsius(toCelsius(value, from.id), to.id);
  }
  return (value * from.factor) / to.factor;
}

/** Convert a value into every unit of a category (in definition order). */
export function convertToAll(value: number, categoryId: UnitCategoryId, fromId: string): Array<{ unit: UnitDef; value: number }> {
  const category = getUnitCategory(categoryId);
  return category.units.map((unit) => ({ unit, value: convertUnits(value, categoryId, fromId, unit.id) }));
}

/** Format a converted number without grouping, cleaning up float noise. */
export function formatUnitValue(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (value === 0) return "0";
  const abs = Math.abs(value);
  if (abs >= 1e15 || abs < 1e-9) {
    return value
      .toExponential(6)
      .replace(/\.?0+e/, "e")
      .replace("e+", "e");
  }
  const rounded = Number(value.toPrecision(12));
  return rounded.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 10 });
}

/** Parse the value typed by the user; accepts thousands commas and a leading sign. */
export function parseUnitInput(raw: string): number {
  const cleaned = raw.replace(/[,_\s]/g, "");
  if (cleaned.length === 0) return Number.NaN;
  return Number(cleaned);
}
