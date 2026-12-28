/**
 * Scope predicates over original values (output fields as the baseline writes them, and input fields),
 * evaluated with exact decimal comparison.
 */
import type { InputRecords, RecordComparison } from "./compare.js";

export type PredicateOp = ">" | ">=" | "<" | "<=" | "=" | "!=";

export interface Predicate {
  dataset: string;
  field: string;
  op: PredicateOp;
  value: string;
}

const DECIMAL = /^-?\d+(\.\d+)?$/;

/** Compare two decimal strings exactly. Returns -1, 0 or 1. */
export function compareDecimal(a: string, b: string): number {
  const norm = (s: string): [boolean, string, string] => {
    const neg = s.startsWith("-");
    const [i = "0", f = ""] = (neg ? s.slice(1) : s).split(".");
    return [neg, i.replace(/^0+(?=\d)/, ""), f];
  };
  const [an, ai, af] = norm(a);
  const [bn, bi, bf] = norm(b);
  const width = Math.max(af.length, bf.length);
  const av = BigInt(ai + af.padEnd(width, "0")) * (an ? -1n : 1n);
  const bv = BigInt(bi + bf.padEnd(width, "0")) * (bn ? -1n : 1n);
  return av < bv ? -1 : av > bv ? 1 : 0;
}

export function evaluatePredicate(p: Predicate, value: string | null | undefined): boolean {
  if (value === null || value === undefined) return false;
  const numeric = DECIMAL.test(value) && DECIMAL.test(p.value);
  const c = numeric
    ? compareDecimal(value, p.value)
    : value < p.value
      ? -1
      : value > p.value
        ? 1
        : 0;
  switch (p.op) {
    case ">":
      return c > 0;
    case ">=":
      return c >= 0;
    case "<":
      return c < 0;
    case "<=":
      return c <= 0;
    case "=":
      return c === 0;
    case "!=":
      return c !== 0;
  }
}

/**
 * Keys (shared entity keys such as an employee id) whose original records satisfy every predicate.
 * Records are joined across datasets, input files included, by key value.
 */
export function scopeKeys(
  preds: Predicate[],
  byDataset: Record<string, RecordComparison[]>,
  inputs: InputRecords = {},
): Set<string> {
  const keys = new Set<string>();
  const allKeys = new Set(Object.values(byDataset).flatMap((rs) => rs.map((r) => r.key)));
  for (const key of allKeys) {
    const ok = preds.every((p) => {
      const rows = byDataset[p.dataset];
      const rec = rows ? rows.find((r) => r.key === key)?.before : inputs[p.dataset]?.[key];
      return evaluatePredicate(p, rec?.[p.field]);
    });
    if (ok && preds.length > 0) keys.add(key);
  }
  return keys;
}
