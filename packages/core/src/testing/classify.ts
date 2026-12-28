/**
 * Classify behaviour differences against a declared change intent.
 *  - expected:          in scope, and only fields declared as changeable changed
 *  - unexpected:        any change outside scope, or in a field/dataset not declared, or added/removed records
 *  - missing-expected:  in scope for a dataset that should change, but none of its declared fields changed
 */
import type { InputRecords, RecordComparison, ReportComparison } from "./compare.js";
import { scopeKeys, type Predicate } from "./predicate.js";

export interface IntentSpec {
  description: string;
  scope: Predicate[];
  /** Fields allowed (and expected) to change per dataset; ["*"] allows any field / any report line. */
  expectChange: { dataset: string; fields: string[] }[];
}

export type Classification = "unchanged" | "expected" | "unexpected" | "missing-expected";

export interface ClassifiedRecord extends RecordComparison {
  classification: Classification;
  inScope: boolean;
  unexpectedFields: string[];
}

export interface Counts {
  total: number;
  unchanged: number;
  expected: number;
  unexpected: number;
  missingExpected: number;
}

export interface DatasetResult {
  dataset: string;
  kind: "records" | "report";
  records: ClassifiedRecord[];
  report?: ReportComparison & { classification: Classification };
  counts: Counts;
}

export interface DatasetComparison {
  dataset: string;
  records?: RecordComparison[];
  report?: ReportComparison;
}

const zero = (): Counts => ({
  total: 0,
  unchanged: 0,
  expected: 0,
  unexpected: 0,
  missingExpected: 0,
});

function bump(c: Counts, cls: Classification): void {
  c.total++;
  if (cls === "unchanged") c.unchanged++;
  else if (cls === "expected") c.expected++;
  else if (cls === "unexpected") c.unexpected++;
  else c.missingExpected++;
}

export function classify(
  intent: IntentSpec,
  comparisons: DatasetComparison[],
  inputs: InputRecords = {},
): { datasets: DatasetResult[]; counts: Counts } {
  const byDataset: Record<string, RecordComparison[]> = {};
  for (const c of comparisons) if (c.records) byDataset[c.dataset] = c.records;
  const inScope = scopeKeys(intent.scope, byDataset, inputs);
  const allowed = new Map(intent.expectChange.map((e) => [e.dataset, e.fields]));
  const total = zero();
  const datasets: DatasetResult[] = comparisons.map((c) => {
    const counts = zero();
    const fields = allowed.get(c.dataset);
    if (c.report) {
      const cls: Classification = !c.report.changed
        ? "unchanged"
        : fields
          ? "expected"
          : "unexpected";
      bump(counts, cls);
      bump(total, cls);
      return {
        dataset: c.dataset,
        kind: "report",
        records: [],
        report: { ...c.report, classification: cls },
        counts,
      };
    }
    const records: ClassifiedRecord[] = (c.records ?? []).map((r) => {
      const scoped = inScope.has(r.key);
      let classification: Classification;
      let unexpectedFields: string[] = [];
      if (r.status === "added" || r.status === "removed") {
        classification = "unexpected";
      } else if (!scoped || !fields) {
        unexpectedFields = r.diffs.map((d) => d.field);
        classification = r.status === "unchanged" ? "unchanged" : "unexpected";
      } else {
        const any = fields.includes("*");
        unexpectedFields = r.diffs
          .filter((d) => !any && !fields.includes(d.field))
          .map((d) => d.field);
        const expectedChanged = r.diffs.some((d) => any || fields.includes(d.field));
        classification =
          unexpectedFields.length > 0
            ? "unexpected"
            : expectedChanged
              ? "expected"
              : "missing-expected";
      }
      bump(counts, classification);
      bump(total, classification);
      return { ...r, classification, inScope: scoped, unexpectedFields };
    });
    return { dataset: c.dataset, kind: "records", records, counts };
  });
  return { datasets, counts: total };
}
