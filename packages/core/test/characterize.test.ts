import { describe, expect, it } from "vitest";
import {
  boundaryRecords,
  buildCopybookModel,
  classify,
  collectThresholds,
  compareDecimal,
  compareRecords,
  compareReport,
  decodeRecord,
  encodeRecord,
  evaluatePredicate,
  mapResolver,
  parseManifest,
  type IntentSpec,
} from "../src/index.js";
import { cobol, demoFile, demoResolver } from "./helpers.js";

const layoutModel = buildCopybookModel(
  "R.cpy",
  cobol(
    "01  REC.",
    "    05  ID    PIC X(3).",
    "    05  AMT   PIC 9(5)V99.",
    "    05  TAX   PIC 9(5)V99.",
  ),
  mapResolver({}),
);
const layout = { data: layoutModel.data, recordId: layoutModel.data.recordIds[0]!, keyField: "ID" };
const rec = (id: string, amt: string, tax: string): string =>
  encodeRecord(layout.data, layout.recordId, { ID: id, AMT: amt, TAX: tax });

describe("encodeRecord", () => {
  it("round-trips through decodeRecord", () => {
    const text = rec("A01", "123.45", "6.7");
    expect(text).toBe("A0100123450000670");
    expect(decodeRecord(layout.data, layout.recordId, text).map((f) => f.value)).toEqual([
      "A01",
      "123.45",
      "6.70",
    ]);
  });
  it("rejects unknown field names", () => {
    expect(() => encodeRecord(layout.data, layout.recordId, { NOPE: "1" })).toThrow(/NOPE/);
  });
});

describe("predicates", () => {
  it("compares decimals exactly", () => {
    expect(compareDecimal("3000000.01", "3000000")).toBe(1);
    expect(compareDecimal("-1.5", "-1.50")).toBe(0);
    expect(compareDecimal("0.9", "1")).toBe(-1);
    expect(
      evaluatePredicate({ dataset: "D", field: "F", op: ">", value: "3000000" }, "3000000.00"),
    ).toBe(false);
    expect(evaluatePredicate({ dataset: "D", field: "F", op: ">=", value: "100" }, "100.00")).toBe(
      true,
    );
    expect(evaluatePredicate({ dataset: "D", field: "F", op: "=", value: "FIN" }, "FIN")).toBe(
      true,
    );
    expect(evaluatePredicate({ dataset: "D", field: "F", op: ">", value: "1" }, null)).toBe(false);
  });
});

describe("compare + classify", () => {
  const before = [
    rec("A01", "100", "0"),
    rec("A02", "5000", "500"),
    rec("A03", "9000", "900"),
  ].join("\n");
  const intent: IntentSpec = {
    description: "tax changes above 4000",
    scope: [{ dataset: "OUT", field: "AMT", op: ">", value: "4000" }],
    expectChange: [{ dataset: "OUT", fields: ["TAX"] }],
  };

  it("classifies expected, unexpected and missing-expected", () => {
    const after = [
      rec("A01", "100", "1"),
      rec("A02", "5000", "600"),
      rec("A03", "9000", "900"),
    ].join("\n");
    const records = compareRecords(layout, before, after);
    expect(records.map((r) => r.status)).toEqual(["changed", "changed", "unchanged"]);
    const { datasets, counts } = classify(intent, [{ dataset: "OUT", records }]);
    expect(datasets[0]?.records.map((r) => [r.key, r.classification])).toEqual([
      ["A01", "unexpected"],
      ["A02", "expected"],
      ["A03", "missing-expected"],
    ]);
    expect(counts).toEqual({
      total: 3,
      unchanged: 0,
      expected: 1,
      unexpected: 1,
      missingExpected: 1,
    });
  });

  it("flags in-scope changes to undeclared fields and added/removed records", () => {
    const after = [rec("A02", "5001", "600"), rec("A03", "9000", "950"), rec("A04", "1", "1")].join(
      "\n",
    );
    const { datasets } = classify(intent, [
      { dataset: "OUT", records: compareRecords(layout, before, after) },
    ]);
    const byKey = Object.fromEntries((datasets[0]?.records ?? []).map((r) => [r.key, r]));
    expect(byKey.A01?.classification).toBe("unexpected");
    expect(byKey.A02?.unexpectedFields).toEqual(["AMT"]);
    expect(byKey.A03?.classification).toBe("expected");
    expect(byKey.A04?.status).toBe("added");
  });

  it("classifies report diffs by whether the dataset may change", () => {
    const rep = compareReport("A\nB\n", "A\nC\n");
    expect(rep.changed).toBe(true);
    const allowed = classify({ ...intent, expectChange: [{ dataset: "RPT", fields: ["*"] }] }, [
      { dataset: "RPT", report: rep },
    ]);
    expect(allowed.datasets[0]?.report?.classification).toBe("expected");
    expect(classify(intent, [{ dataset: "RPT", report: rep }]).counts.unexpected).toBe(1);
  });
});

describe("boundary inputs from the demo copybooks", () => {
  const manifest = parseManifest(demoFile("cobalt.json"));
  const cfg = manifest.boundaryInputs!;
  const resolver = demoResolver();
  const lookup = (name: string) => {
    const f = resolver.resolve(name);
    return f ? buildCopybookModel(f.file, f.content, resolver) : undefined;
  };

  it("collects the slab lower limits and merges the rebate limit", () => {
    const t = collectThresholds(cfg.thresholds, [lookup]);
    expect(t.map((x) => x.value)).toEqual([
      "0",
      "400000",
      "800000",
      "1200000",
      "1600000",
      "2000000",
      "2400000",
    ]);
    expect(t[3]?.sources).toEqual(["TAXSLAB.TAX-SLAB(4).SLAB-LOWER", "TAXSLAB.TAX-REBATE-LIMIT"]);
  });

  it("generates floor-rounded records either side of each threshold", () => {
    const emp = lookup("EMPREC")!;
    const input = { data: emp.data, recordId: emp.data.recordIds[0]!, keyField: "EMP-ID" };
    const recs = boundaryRecords(cfg, [{ value: "3000000", sources: [] }], "75000", input);
    expect(recs.map((r) => [r.key, r.label, r.values["EMP-BASIC-MON"]])).toEqual([
      ["B00001", "3000000-1200", "256150.00"],
      ["B00002", "3000000", "256250.00"],
      ["B00003", "3000000+1200", "256350.00"],
    ]);
    expect(recs[2]?.text).toHaveLength(67);
    const fields = decodeRecord(emp.data, input.recordId, recs[2]!.text);
    expect(fields.find((f) => f.name === "EMP-DEPT")?.value).toBe("TST");
    expect(fields.find((f) => f.name === "EMP-HRA-MON")?.value).toBe("0.00");
  });
});
