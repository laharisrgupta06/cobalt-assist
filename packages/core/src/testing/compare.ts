/**
 * Compare baseline vs candidate output datasets: record-level (via record layout) or report line diff.
 */
import { decodeRecord } from "../cobol/layout.js";
import type { DataDivision } from "../cobol/parse-data.js";
import { diffLines, splitLines, type LineOp } from "../text-diff.js";

export interface FieldDiff {
  field: string;
  before: string | null;
  after: string | null;
}

export type RecordStatus = "unchanged" | "changed" | "added" | "removed";

export interface RecordComparison {
  key: string;
  status: RecordStatus;
  diffs: FieldDiff[];
  before?: Record<string, string | null>;
  after?: Record<string, string | null>;
}

export interface RecordLayoutRef {
  data: DataDivision;
  recordId: string;
  keyField: string;
}

function decodeAll(
  layout: RecordLayoutRef,
  text: string,
): Map<string, Record<string, string | null>> {
  const out = new Map<string, Record<string, string | null>>();
  for (const line of splitLines(text)) {
    if (line.length === 0) continue;
    const fields: Record<string, string | null> = {};
    for (const f of decodeRecord(layout.data, layout.recordId, line)) fields[f.path] = f.value;
    const base = fields[layout.keyField] ?? "";
    let key = base;
    for (let n = 2; out.has(key); n++) key = `${base}#${n}`;
    out.set(key, fields);
  }
  return out;
}

/** Field-level comparison of two record files, aligned by key. Order: baseline order, then added keys. */
export function compareRecords(
  layout: RecordLayoutRef,
  beforeText: string,
  afterText: string,
): RecordComparison[] {
  const before = decodeAll(layout, beforeText);
  const after = decodeAll(layout, afterText);
  const out: RecordComparison[] = [];
  for (const [key, b] of before) {
    const a = after.get(key);
    if (!a) {
      out.push({ key, status: "removed", diffs: [], before: b });
      continue;
    }
    const diffs: FieldDiff[] = Object.keys(b)
      .filter((f) => b[f] !== a[f])
      .map((f) => ({ field: f, before: b[f] ?? null, after: a[f] ?? null }));
    out.push({
      key,
      status: diffs.length > 0 ? "changed" : "unchanged",
      diffs,
      before: b,
      after: a,
    });
  }
  for (const [key, a] of after)
    if (!before.has(key)) out.push({ key, status: "added", diffs: [], after: a });
  return out;
}

export interface ReportComparison {
  changed: boolean;
  ops: LineOp[];
}

/** Line diff for report-style outputs (no record layout). */
export function compareReport(beforeText: string, afterText: string): ReportComparison {
  const ops = diffLines(splitLines(beforeText), splitLines(afterText));
  return { changed: ops.some((o) => o.kind !== "same"), ops };
}
