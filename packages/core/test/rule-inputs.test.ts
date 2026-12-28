/** Rules that read input records, and rules about text: a savings minimum balance on made-up accounts. */
import { describe, expect, it } from "vitest";
import {
  buildCopybookModel,
  checkRule,
  classify,
  evaluateRules,
  inputRecords,
  mapResolver,
  type DatasetComparison,
  type Fields,
  type IntentSpec,
  type Rule,
} from "../src/index.js";
import { cobol } from "./helpers.js";

const outputs: Fields = new Map([["OUT", new Set(["ID", "STATUS", "BAL"])]]);
const inputs = {
  fields: new Map([
    ["ACC", new Set(["ID", "OPEN"])],
    ["TXN", new Set(["ID", "KIND"])],
  ]) satisfies Fields,
  records: {
    ACC: {
      A1: { ID: "A1", OPEN: "2000.00" },
      A2: { ID: "A2", OPEN: "500.00" },
      A3: { ID: "A3", OPEN: "2000.00" },
    },
    TXN: {
      A1: { ID: "A1", KIND: "W" },
      A2: { ID: "A2", KIND: "D" },
      A3: { ID: "A3", KIND: "W" },
    },
  },
};
type Row = [id: string, status: string, balance: string];
const compared = (before: Row[], after: Row[]): DatasetComparison[] => [
  {
    dataset: "OUT",
    records: before.map(([ID, STATUS, BAL], i) => {
      const b = { ID, STATUS, BAL };
      const a = { ID, STATUS: after[i]![1], BAL: after[i]![2] };
      const diffs = (["STATUS", "BAL"] as const)
        .filter((f) => a[f] !== b[f])
        .map((field) => ({ field, before: b[field], after: a[field] }));
      return {
        key: ID,
        status: diffs.length ? "changed" : "unchanged",
        diffs,
        before: b,
        after: a,
      };
    }),
  },
];
/** A withdrawal that leaves too little, a deposit that leaves as little, and an allowed withdrawal. */
const today: Row[] = [
  ["A1", "ACCEPT", "999.00"],
  ["A2", "ACCEPT", "600.00"],
  ["A3", "ACCEPT", "1000.00"],
];
const when: IntentSpec["scope"] = [
  { dataset: "TXN", field: "KIND", op: "=", value: "W" },
  { dataset: "OUT", field: "STATUS", op: "=", value: "ACCEPT" },
  { dataset: "OUT", field: "BAL", op: "<", value: "1000" },
];
const intent: IntentSpec = {
  description: "Reject withdrawals that leave less than 1000",
  scope: when,
  expectChange: [{ dataset: "OUT", fields: ["STATUS", "BAL"] }],
};
const rule = (r: Partial<Rule>): Rule => ({
  id: "R",
  description: "rule",
  dataset: "OUT",
  field: "STATUS",
  mode: "text",
  op: "=",
  expression: ["REJECT"],
  when,
  tolerance: "0",
  scale: 2,
  ...r,
});
const rules = [
  rule({ id: "status" }),
  rule({ id: "balance", field: "BAL", mode: "value", expression: ["before:ACC:OPEN"] }),
];
const run = (after: Row[], records = inputs.records) => {
  const { datasets, counts } = classify(intent, compared(today, after), records);
  const checks = evaluateRules(rules, datasets, outputs, { ...inputs, records });
  return { counts, checks: checks.map((c) => `${c.id} ${c.key} ${c.status}`) };
};

describe("rules that read input records", () => {
  it("passes the right change, and leaves the deposit out of the rule", () => {
    const r = run([["A1", "REJECT", "2000.00"], today[1]!, today[2]!]);
    expect(r.counts).toMatchObject({ unchanged: 2, expected: 1, unexpected: 0 });
    expect(r.checks).toEqual(["status A1 passed", "balance A1 passed"]);
  });
  it("catches a rejection that still takes the money", () => {
    const r = run([["A1", "REJECT", "999.00"], today[1]!, today[2]!]);
    expect(r.checks).toEqual(["status A1 passed", "balance A1 failed"]);
  });
  it("catches a limit set too high, and a deposit that is rejected too", () => {
    const high = run([["A1", "REJECT", "2000.00"], today[1]!, ["A3", "REJECT", "2000.00"]]);
    expect(high.counts).toMatchObject({ expected: 1, unexpected: 1 });
    const deposit = run([["A1", "REJECT", "2000.00"], ["A2", "REJECT", "500.00"], today[2]!]);
    expect(deposit.counts).toMatchObject({ expected: 1, unexpected: 1 });
  });
  it("never passes a check whose input record is missing", () => {
    const { A1: _, ...rest } = inputs.records.TXN;
    const r = run([["A1", "REJECT", "2000.00"], today[1]!, today[2]!], {
      ...inputs.records,
      TXN: rest as typeof inputs.records.TXN,
    });
    expect(r.counts).toMatchObject({ expected: 0, unexpected: 1 });
    expect(r.checks).toEqual(["status A1 missing_input", "balance A1 missing_input"]);
  });
  it("leaves out a key that names two input records", () => {
    const { data } = buildCopybookModel(
      "T.cpy",
      cobol("01  T.", "    05  ID    PIC X(2).", "    05  KIND  PIC X."),
      mapResolver({}),
    );
    const layout = { data, recordId: data.recordIds[0]!, keyField: "ID" };
    expect(inputRecords(layout, "A1W\nA2D\nA1D\n")).toEqual({ A2: { ID: "A2", KIND: "D" } });
  });
});

describe("text checks", () => {
  const status = (r: Partial<Rule>, after: string) => {
    const { datasets } = classify(
      intent,
      compared([today[0]!], [["A1", after, "999.00"]]),
      inputs.records,
    );
    return evaluateRules([rule(r)], datasets, outputs, inputs)[0]!.status;
  };
  it("compares exactly, except for spaces at the end", () => {
    expect(status({}, "REJECT")).toBe("passed");
    expect(status({ expression: ["REJECT  "] }, "REJECT")).toBe("passed");
    expect(status({}, "reject")).toBe("failed");
    expect(status({ op: "!=" }, "REJECT")).toBe("failed");
    expect(status({ op: "!=" }, "HOLD")).toBe("passed");
  });
  it("can compare with an original field", () => {
    expect(status({ expression: ["before:OUT:STATUS"] }, "ACCEPT")).toBe("passed");
    expect(status({ expression: ["before:TXN:KIND"] }, "ACCEPT")).toBe("failed");
  });
  it.each<[string, Partial<Rule>]>([
    ["an order of texts", { op: ">" }],
    ["two texts", { expression: ["A", "B"] }],
    ["the new value of a field", { expression: ["after:OUT:STATUS"] }],
    ["an unknown field", { expression: ["before:OUT:NOPE"] }],
    ["a tolerance", { tolerance: "1" }],
  ])("refuses %s", (_, r) => {
    expect(() => checkRule(rule(r), outputs, inputs.fields)).toThrow();
  });
  it("refuses to check an input field, or to read its value after the change", () => {
    expect(() =>
      checkRule(rule({ dataset: "TXN", field: "KIND" }), outputs, inputs.fields),
    ).toThrow(/Unknown field TXN.KIND/);
    const after: Partial<Rule> = {
      mode: "relationship",
      field: "BAL",
      expression: ["after:ACC:OPEN"],
    };
    expect(() => checkRule(rule(after), outputs, inputs.fields)).toThrow(/Unknown field ACC.OPEN/);
  });
});
