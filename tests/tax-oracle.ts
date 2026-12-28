/**
 * Independent re-implementation of the demo payroll tax rules (integer paise arithmetic).
 * Used to verify golden outputs produced by the real GnuCOBOL run. It does not read COBOL.
 * Rules (illustrative, simplified): standard deduction, slab tax with per-slab half-up rounding,
 * full 87A rebate when taxable <= limit (no marginal relief), 4% cess, monthly TDS = (tax+cess)/12.
 */
export interface Slab {
  lower: bigint; // paise
  rateBp: bigint; // basis points (1/10000)
}

export const BASELINE_SLABS: Slab[] = [
  { lower: 0n, rateBp: 0n },
  { lower: 40_000_000n, rateBp: 500n },
  { lower: 80_000_000n, rateBp: 1000n },
  { lower: 120_000_000n, rateBp: 1500n },
  { lower: 160_000_000n, rateBp: 2000n },
  { lower: 200_000_000n, rateBp: 2500n },
  { lower: 240_000_000n, rateBp: 3000n },
];

/** Hypothetical "Budget 2027": new 35% slab above Rs 30,00,000. */
export const BUDGET_2027_SLABS: Slab[] = [
  ...BASELINE_SLABS,
  { lower: 300_000_000n, rateBp: 3500n },
];

const STD_DEDUCTION = 7_500_000n;
const REBATE_LIMIT = 120_000_000n;

/** Divide with half-up rounding (operands are non-negative). */
export function divHalfUp(n: bigint, d: bigint): bigint {
  return (n * 2n + d) / (2n * d);
}

export interface TaxResult {
  grossAnn: bigint;
  taxable: bigint;
  taxOnIncome: bigint; // before rebate
  rebate: bigint;
  tax: bigint; // after rebate
  cess: bigint;
  tdsMon: bigint;
}

export function computeTax(
  grossMon: bigint,
  slabs: Slab[] = BASELINE_SLABS,
  rebateLimit: bigint = REBATE_LIMIT,
): TaxResult {
  const grossAnn = grossMon * 12n;
  const taxable = grossAnn > STD_DEDUCTION ? grossAnn - STD_DEDUCTION : 0n;
  let taxOnIncome = 0n;
  slabs.forEach((slab, i) => {
    if (taxable <= slab.lower) return;
    const next = slabs[i + 1];
    const upper = next && taxable > next.lower ? next.lower : taxable;
    taxOnIncome += divHalfUp((upper - slab.lower) * slab.rateBp, 10_000n);
  });
  const rebate = taxable <= rebateLimit ? taxOnIncome : 0n;
  const tax = taxOnIncome - rebate;
  const cess = divHalfUp(tax * 4n, 100n);
  const tdsMon = divHalfUp(tax + cess, 12n);
  return { grossAnn, taxable, taxOnIncome, rebate, tax, cess, tdsMon };
}

/** Parse a DISPLAY numeric with implied V99 into paise. */
export function paise(field: string): bigint {
  if (!/^\d+$/.test(field)) throw new Error(`not numeric: '${field}'`);
  return BigInt(field);
}

/** Slice a fixed-width record into named fields. */
export function slice(record: string, widths: [string, number][]): Record<string, string> {
  const out: Record<string, string> = {};
  let pos = 0;
  for (const [name, width] of widths) {
    out[name] = record.slice(pos, pos + width).padEnd(width, " ");
    pos += width;
  }
  return out;
}

export const EMP_LAYOUT: [string, number][] = [
  ["id", 6],
  ["name", 20],
  ["pan", 10],
  ["dept", 4],
  ["basic", 9],
  ["hra", 9],
  ["spl", 9],
];
export const PAY_LAYOUT: [string, number][] = [
  ["id", 6],
  ["dept", 4],
  ["grossMon", 9],
  ["grossAnn", 11],
  ["taxable", 11],
  ["tax", 11],
  ["cess", 9],
  ["tdsMon", 9],
  ["netMon", 9],
];
export const F16_LAYOUT: [string, number][] = [
  ["id", 6],
  ["pan", 10],
  ["grossAnn", 11],
  ["taxable", 11],
  ["taxOnIncome", 11],
  ["rebate", 11],
  ["cess", 9],
  ["totalTax", 11],
];
