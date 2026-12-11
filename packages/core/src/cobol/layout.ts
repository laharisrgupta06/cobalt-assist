/**
 * Byte layout of records (DISPLAY-oriented), record decoding, initial-value images and constant-table decoding.
 */
import type { Origin } from "../types.js";
import type { DataDivision, DataItem, Literal } from "./parse-data.js";
import { storageSize, type PicInfo } from "./pic.js";

function index(dd: DataDivision): Map<string, DataItem> {
  return new Map(dd.items.map((i) => [i.id, i]));
}

/** Assign `offset` (within its 01/77 record) and `size` (one occurrence) to every item. Mutates the items. */
export function computeLayout(dd: DataDivision): void {
  const byId = index(dd);
  const rel = new Map<string, number>();
  const sizeOf = (item: DataItem): number => {
    if (item.childIds.length === 0) {
      item.size = storageSize(item.pic, item.usage);
      return item.size;
    }
    let cursor = 0;
    let maxEnd = 0;
    const siblings: DataItem[] = [];
    for (const cid of item.childIds) {
      const child = byId.get(cid);
      if (!child) continue;
      const total = sizeOf(child) * (child.occurs?.max ?? 1);
      const target = child.redefines ? siblings.find((s) => s.name === child.redefines) : undefined;
      const start = target ? (rel.get(target.id) ?? 0) : cursor;
      rel.set(child.id, start);
      if (!target) cursor += total;
      maxEnd = Math.max(maxEnd, start + total);
      siblings.push(child);
    }
    item.size = Math.max(cursor, maxEnd);
    return item.size;
  };
  const place = (item: DataItem, offset: number): void => {
    item.offset = offset;
    for (const cid of item.childIds) {
      const child = byId.get(cid);
      if (child) place(child, offset + (rel.get(child.id) ?? 0));
    }
  };
  for (const rid of dd.recordIds) {
    const rec = byId.get(rid);
    if (!rec) continue;
    sizeOf(rec);
    place(rec, 0);
  }
}

export interface DecodedField {
  itemId: string;
  name: string;
  /** Qualified display path with subscripts, e.g. `TAX-SLAB(2).SLAB-LOWER`. */
  path: string;
  offset: number;
  size: number;
  raw: string;
  /** Decimal string for numeric DISPLAY fields (e.g. "-12.50"), trimmed text otherwise; null if unreadable. */
  value: string | null;
  numeric: boolean;
}

const NEG_ASCII = "pqrstuvwxy";
const POS_EBCDIC = "{ABCDEFGHI";
const NEG_EBCDIC = "}JKLMNOPQR";

/** Decode a numeric DISPLAY field (embedded trailing sign supported). */
export function decodeDisplayNumeric(raw: string, pic: PicInfo): string | null {
  let digits = raw;
  let negative = false;
  if (pic.signed && digits.length > 0) {
    const last = digits[digits.length - 1] as string;
    const n = NEG_ASCII.indexOf(last);
    const pe = POS_EBCDIC.indexOf(last);
    const ne = NEG_EBCDIC.indexOf(last);
    if (n >= 0 || ne >= 0) negative = true;
    const d = n >= 0 ? n : pe >= 0 ? pe : ne >= 0 ? ne : -1;
    if (d >= 0) digits = digits.slice(0, -1) + String(d);
  }
  if (!/^\d+$/.test(digits)) return null;
  const intPart = digits.slice(0, digits.length - pic.decDigits).replace(/^0+(?=\d)/, "") || "0";
  const decPart = pic.decDigits > 0 ? digits.slice(digits.length - pic.decDigits) : "";
  const isZero = /^0*$/.test(digits);
  return `${negative && !isZero ? "-" : ""}${intPart}${decPart ? `.${decPart}` : ""}`;
}

/** Decode every elementary field of a record from its text (REDEFINES branches skipped unless requested). */
export function decodeRecord(
  dd: DataDivision,
  recordId: string,
  text: string,
  opts: { includeRedefines?: boolean } = {},
): DecodedField[] {
  const byId = index(dd);
  const rec = byId.get(recordId);
  if (!rec) throw new Error(`unknown record ${recordId}`);
  const out: DecodedField[] = [];
  const walk = (item: DataItem, base: number, prefix: string): void => {
    const count = item.occurs?.max ?? 1;
    for (let k = 0; k < count; k++) {
      const start = base + k * (item.size ?? 0);
      const label = `${prefix}${item.name}${item.occurs ? `(${k + 1})` : ""}`;
      if (item.childIds.length === 0) {
        const size = item.size ?? 0;
        const raw = text.slice(start, start + size).padEnd(size, " ");
        const numeric = item.pic?.category === "numeric" && item.usage === "DISPLAY";
        const value = numeric && item.pic ? decodeDisplayNumeric(raw, item.pic) : raw.trimEnd();
        out.push({
          itemId: item.id,
          name: item.name,
          path: label,
          offset: start,
          size,
          raw,
          value,
          numeric,
        });
        continue;
      }
      for (const cid of item.childIds) {
        const child = byId.get(cid);
        if (!child || (child.redefines && !opts.includeRedefines)) continue;
        const childBase = start + ((child.offset ?? 0) - (item.offset ?? 0));
        walk(child, childBase, `${label}.`);
      }
    }
  };
  walk(rec, 0, "");
  return out.map((f) => ({
    ...f,
    path: f.path.startsWith(`${rec.name}.`) ? f.path.slice(rec.name.length + 1) : f.path,
  }));
}

/** Render a literal as DISPLAY storage for a field. */
export function formatDisplayValue(lit: Literal, pic: PicInfo | undefined, size: number): string {
  if (lit.kind === "figurative") {
    const t = lit.text;
    if (t.startsWith("ZERO")) return "0".repeat(size);
    if (t.startsWith("SPACE")) return " ".repeat(size);
    if (t.startsWith("HIGH")) return "ÿ".repeat(size);
    if (t.startsWith("LOW") || t.startsWith("NULL")) return "\u0000".repeat(size);
    if (t.startsWith("QUOTE")) return '"'.repeat(size);
  }
  if (lit.kind === "numeric" && pic && pic.category === "numeric") {
    const m = /^([+-]?)(\d*)\.?(\d*)$/.exec(lit.text);
    const neg = m?.[1] === "-";
    const intDigits = (m?.[2] ?? "")
      .padStart(pic.intDigits, "0")
      .slice(-pic.intDigits || undefined);
    const ip = pic.intDigits === 0 ? "" : intDigits;
    const dp = (m?.[3] ?? "").padEnd(pic.decDigits, "0").slice(0, pic.decDigits);
    let digits = `${ip}${dp}`;
    if (neg && pic.signed && digits.length > 0) {
      const last = Number(digits[digits.length - 1]);
      digits = digits.slice(0, -1) + (NEG_ASCII[last] ?? "p");
    }
    return digits.padStart(size, "0").slice(-size);
  }
  return lit.text.padEnd(size, " ").slice(0, size);
}

/** Initial storage image of a record from VALUE clauses (numeric defaults to zeros, text to spaces). */
export function initialImage(dd: DataDivision, recordId: string): string {
  const byId = index(dd);
  const rec = byId.get(recordId);
  if (!rec) throw new Error(`unknown record ${recordId}`);
  const buf: string[] = Array.from({ length: rec.size ?? 0 }, () => " ");
  const write = (at: number, s: string): void => {
    for (let k = 0; k < s.length && at + k < buf.length; k++) buf[at + k] = s[k] as string;
  };
  const walk = (item: DataItem, base: number): void => {
    const count = item.occurs?.max ?? 1;
    for (let k = 0; k < count; k++) {
      const start = base + k * (item.size ?? 0);
      const size = item.size ?? 0;
      if (item.childIds.length === 0) {
        if (item.value) write(start, formatDisplayValue(item.value, item.pic, size));
        else if (item.pic?.category === "numeric") write(start, "0".repeat(size));
        continue;
      }
      if (item.value) write(start, formatDisplayValue(item.value, undefined, size));
      for (const cid of item.childIds) {
        const child = byId.get(cid);
        if (!child || child.redefines) continue;
        walk(child, start + ((child.offset ?? 0) - (item.offset ?? 0)));
      }
    }
  };
  walk(rec, 0);
  return buf.join("");
}

export interface ConstantTable {
  /** Name of the OCCURS item, e.g. TAX-SLAB. */
  name: string;
  itemId: string;
  /** The REDEFINES record that gives the table its shape. */
  recordId: string;
  /** The record holding the VALUE clauses. */
  valuesRecordId: string;
  columns: string[];
  rows: Record<string, string | null>[];
  origin: Origin;
}

function elementaryDescendants(byId: Map<string, DataItem>, item: DataItem): DataItem[] {
  if (item.childIds.length === 0) return [item];
  return item.childIds.flatMap((c) => {
    const child = byId.get(c);
    return child ? elementaryDescendants(byId, child) : [];
  });
}

/** Find tables defined as a REDEFINES over a record of VALUE FILLERs, and decode their rows. */
export function findConstantTables(dd: DataDivision): ConstantTable[] {
  const byId = index(dd);
  const records = dd.recordIds
    .map((id) => byId.get(id))
    .filter((r): r is DataItem => r !== undefined);
  const tables: ConstantTable[] = [];
  for (const rec of records) {
    if (!rec.redefines) continue;
    const target = records.find((r) => r.name === rec.redefines);
    if (!target) continue;
    const leaves = elementaryDescendants(byId, target);
    if (leaves.length === 0 || !leaves.every((l) => l.value !== undefined)) continue;
    const occ = dd.items.find(
      (i) => i.occurs && i.path[0] === rec.name && i.id.startsWith(rec.id.split("::")[0] ?? ""),
    );
    if (!occ) continue;
    const image = initialImage(dd, target.id);
    const fields = decodeRecord(dd, rec.id, image);
    const columns = elementaryDescendants(byId, occ).map((l) => l.name);
    const rows: Record<string, string | null>[] = [];
    const re = new RegExp(`(?:^|\\.)${occ.name}\\((\\d+)\\)\\.`);
    for (const f of fields) {
      const m = re.exec(f.path);
      if (!m) continue;
      const k = Number(m[1]) - 1;
      rows[k] = { ...(rows[k] ?? {}), [f.name]: f.value };
    }
    tables.push({
      name: occ.name,
      itemId: occ.id,
      recordId: rec.id,
      valuesRecordId: target.id,
      columns,
      rows,
      origin: occ.origin,
    });
  }
  return tables;
}

/**
 * Encode a record from named field values (elementary, non-REDEFINES, first occurrence).
 * Unnamed numeric fields become zeros, other fields spaces. Numeric values are decimal strings ("106250.00").
 */
export function encodeRecord(
  dd: DataDivision,
  recordId: string,
  values: Record<string, string>,
): string {
  const byId = index(dd);
  const rec = byId.get(recordId);
  if (!rec) throw new Error(`unknown record ${recordId}`);
  const buf: string[] = Array.from({ length: rec.size ?? 0 }, () => " ");
  const unknown = new Set(Object.keys(values));
  const walk = (item: DataItem): void => {
    if (item.redefines) return;
    if (item.childIds.length === 0) {
      const size = item.size ?? 0;
      const numeric = item.pic?.category === "numeric";
      const given = values[item.name];
      unknown.delete(item.name);
      const text =
        given !== undefined
          ? formatDisplayValue(
              { kind: numeric ? "numeric" : "string", text: given },
              item.pic,
              size,
            )
          : (numeric ? "0" : " ").repeat(size);
      for (let k = 0; k < size; k++) buf[(item.offset ?? 0) + k] = text[k] ?? " ";
      return;
    }
    for (const cid of item.childIds) {
      const child = byId.get(cid);
      if (child) walk(child);
    }
  };
  walk(rec);
  if (unknown.size > 0)
    throw new Error(`no such field(s) in ${rec.name}: ${[...unknown].join(", ")}`);
  return buf.join("");
}
