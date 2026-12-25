import { describe, expect, it } from "vitest";
import { ruleText, type Rule } from "../src/ide/ruleText";

const TAXABLE = "before:PAYSLIPS:PAY-TAXABLE-ANN";
const rule = (expression: string[], over: Partial<Rule> = {}): Rule => ({
  id: "R1",
  description: "whatever the AI wrote",
  dataset: "PAYSLIPS",
  field: "PAY-TAX-ANN",
  mode: "difference",
  op: "=",
  expression,
  when: [],
  tolerance: "0",
  scale: 2,
  ...over,
});
const marginal = (over: string, next: string, was: string) =>
  rule([over, "2400000", "-", "0", "max", next, was, "-", "*"]);

describe("ruleText", () => {
  it("reads a marginal rate rise, with a worked example", () => {
    expect(ruleText(marginal(TAXABLE, "0.32", "0.30"))).toEqual({
      sentence:
        "PAY-TAX-ANN must go up by 2% (0.32 − 0.30) of the part of the original PAY-TAXABLE-ANN above 2400000 for every record.",
      example: "If PAY-TAXABLE-ANN is 2500000, PAY-TAX-ANN goes up by 2000.00.",
    });
  });

  it("reads a cut as going down", () => {
    const t = ruleText(marginal(TAXABLE, "0.28", "0.30"));
    expect(t?.sentence).toContain("must go down by 2% (0.30 − 0.28) of the part of");
    expect(t?.example).toBe("If PAY-TAXABLE-ANN is 2500000, PAY-TAX-ANN goes down by 2000.00.");
  });

  it("makes the live run's two wrong rules visible", () => {
    const fixed = ruleText(rule(["0.02"]));
    expect(fixed?.sentence).toBe("PAY-TAX-ANN must go up by a fixed 0.02 for every record.");
    expect(fixed?.caution).toContain("fixed amount of 0.02, not a percentage");
    const wrongField = ruleText(marginal("before:PAYSLIPS:PAY-TAX-ANN", "0.32", "0.30"));
    expect(wrongField?.sentence).toContain("the part of the original PAY-TAX-ANN above 2400000");
  });

  it("does not claim a direction the rule leaves open", () => {
    expect(ruleText(rule(["100"], { op: "<=" }))?.sentence).toBe(
      "The change in PAY-TAX-ANN must be at most a fixed 100 for every record.",
    );
    expect(ruleText(rule(["-100"], { op: ">" }))?.sentence).toBe(
      "The change in PAY-TAX-ANN must be more than a fixed -100 for every record.",
    );
    expect(ruleText(rule([TAXABLE, "0.02", "*"]))?.sentence).toBe(
      "The change in PAY-TAX-ANN must be 2% of the original PAY-TAXABLE-ANN for every record.",
    );
  });

  it("reads the other kinds of rule, conditions and tolerance", () => {
    const when: Rule["when"] = [
      { dataset: "PAYSLIPS", field: "PAY-TAXABLE-ANN", op: ">", value: "2400000" },
    ];
    expect(ruleText(rule([], { mode: "unchanged", when }))?.sentence).toBe(
      "PAY-TAX-ANN must stay the same where the original PAY-TAXABLE-ANN > 2400000.",
    );
    expect(ruleText(rule(["500"], { mode: "value", tolerance: "0.01" }))?.sentence).toBe(
      "PAY-TAX-ANN must be 500, give or take 0.01, for every record.",
    );
    expect(
      ruleText(rule(["after:FORM16OUT:F16-CESS", "12", "/"], { mode: "relationship" }))?.sentence,
    ).toBe("PAY-TAX-ANN must be the new FORM16OUT.F16-CESS ÷ 12 for every record.");
  });

  it("keeps the order of nested arithmetic", () => {
    const t = ruleText(rule([TAXABLE, "100", "-", "3", "*"], { mode: "value" }));
    expect(t?.sentence).toContain("must be (the original PAY-TAXABLE-ANN − 100) × 3");
  });

  it("gives up on an expression it cannot read, so the exact rule is shown", () => {
    for (const bad of [["+"], ["1", "2"], [], ["1", "2", "pow"]])
      expect(ruleText(rule(bad))).toBeNull();
  });
});
