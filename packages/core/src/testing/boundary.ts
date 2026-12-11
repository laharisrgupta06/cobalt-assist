/**
 * Boundary-value input generation from thresholds decoded out of the code itself
 * (constant tables and named constants in copybooks).
 */
import { encodeRecord } from "../cobol/layout.js";
import type { DataDivision } from "../cobol/parse-data.js";
import type { CopybookModel } from "../cobol/program.js";
import type { Manifest, ThresholdRef } from "../manifest.js";

export interface Threshold {
  value: string;
  sources: string[];
}

export interface BoundaryRecord {
  key: string;
  label: string;
  values: Record<string, string>;
  text: string;
}

type CopybookLookup = (name: string) => CopybookModel | undefined;

/** Resolve threshold references against copybook models; merges duplicates; ascending order. */
export function collectThresholds(refs: ThresholdRef[], lookups: CopybookLookup[]): Threshold[] {
  const byValue = new Map<string, Threshold>();
  const add = (value: string | null | undefined, source: string): void => {
    if (value === null || value === undefined || !/^-?\d+(\.\d+)?$/.test(value)) return;
    const canonical = normaliseDecimal(value);
    const t = byValue.get(canonical) ?? { value: canonical, sources: [] };
    if (!t.sources.includes(source)) t.sources.push(source);
    byValue.set(canonical, t);
  };
  for (const lookup of lookups) {
    for (const ref of refs) {
      const cb = lookup(ref.copybook);
      if (!cb) continue;
      if ("table" in ref) {
        const table = cb.constantTables.find((t) => t.name === ref.table.toUpperCase());
        table?.rows.forEach((row, i) =>
          add(
            row[ref.column.toUpperCase()],
            `${ref.copybook}.${ref.table}(${i + 1}).${ref.column}`,
          ),
        );
      } else {
        const item = cb.data.items.find((i) => i.name === ref.constant.toUpperCase());
        const v = item?.value;
        if (v?.kind === "numeric") add(normaliseDecimal(v.text), `${ref.copybook}.${ref.constant}`);
      }
    }
  }
  return [...byValue.values()].sort((a, b) => (scaled(a.value, 4) < scaled(b.value, 4) ? -1 : 1));
}

/** Canonical decimal text: "1200000.00" and "1200000" both become "1200000"; ".05" becomes "0.05". */
export function normaliseDecimal(text: string): string {
  let s = text.startsWith(".") ? `0${text}` : text.startsWith("-.") ? `-0${text.slice(1)}` : text;
  if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
  return s.replace(/^(-?)0+(?=\d)/, "$1");
}

/** Decimal string → bigint scaled by 10^scale (truncating extra digits). */
export function scaled(text: string, scale: number): bigint {
  const neg = text.startsWith("-");
  const [i = "0", f = ""] = (neg ? text.slice(1) : text).split(".");
  const v = BigInt((i || "0") + f.padEnd(scale, "0").slice(0, scale));
  return neg ? -v : v;
}

function unscaled(v: bigint, scale: number): string {
  const neg = v < 0n;
  const s = (neg ? -v : v).toString().padStart(scale + 1, "0");
  const out = scale > 0 ? `${s.slice(0, -scale)}.${s.slice(-scale)}` : s;
  return neg ? `-${out}` : out;
}

function label(t: string, d: bigint): string {
  const base = t.replace(/\.0+$/, "");
  return d === 0n ? base : `${base}${d > 0n ? "+" : ""}${d.toString()}`;
}

/**
 * For each threshold t and d in {-delta, 0, +delta}: measure = floor((t + offset + d) / divisor) at the
 * measure field's precision. Floor keeps the "at" point at or just below the threshold.
 */
export function boundaryRecords(
  cfg: NonNullable<Manifest["boundaryInputs"]>,
  thresholds: Threshold[],
  offsetValue: string,
  input: { data: DataDivision; recordId: string; keyField: string },
): BoundaryRecord[] {
  const field = input.data.items.find((i) => i.name === cfg.measure.field.toUpperCase());
  if (!field?.pic) throw new Error(`measure field ${cfg.measure.field} not found in input layout`);
  const keyItem = input.data.items.find((i) => i.name === input.keyField.toUpperCase());
  const keyWidth = keyItem?.size ?? 6;
  const scale = field.pic.decDigits;
  const delta = BigInt(Math.round(cfg.delta * 10 ** scale));
  const offset = scaled(offsetValue, scale);
  const divisor = BigInt(cfg.measure.divisor);
  const out: BoundaryRecord[] = [];
  let n = 0;
  for (const t of thresholds) {
    for (const d of [-delta, 0n, delta]) {
      const total = scaled(t.value, scale) + offset + d;
      if (total < 0n) continue;
      const measure = total / divisor;
      n++;
      const key = `${cfg.keyPrefix}${String(n).padStart(keyWidth - cfg.keyPrefix.length, "0")}`;
      const lbl = label(t.value, d / BigInt(10 ** scale));
      const values: Record<string, string> = {};
      for (const [k, v] of Object.entries(cfg.template))
        values[k.toUpperCase()] = v.replace("{label}", lbl);
      values[input.keyField.toUpperCase()] = key;
      values[field.name] = unscaled(measure, scale);
      out.push({ key, label: lbl, values, text: encodeRecord(input.data, input.recordId, values) });
    }
  }
  return out;
}
