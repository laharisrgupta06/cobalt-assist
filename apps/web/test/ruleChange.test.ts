/** A rule change is flagged by an ordinary edit's test, and a repair can pass by undoing it: both are said. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProposalValidation } from "../src/components/ide/ProposalValidation";
import { comparedWith, executionOf, resultOf } from "../src/ide/execution";
import { MAY_BE_INTENDED, MAY_BE_REMOVED, ruleChangeNote } from "../src/ide/ruleChange";
import { CheckBadges, VerdictBadge } from "../src/components/ide/VerdictBadge";
import { ComparisonOutput } from "../src/components/ide/RunOutputs";
import { storedRun, type ValidationRun } from "../src/ide/useValidation";

interface Shape {
  verdict: string;
  unexpected?: number;
  expected?: number;
  expectChange?: { dataset: string; fields: string[] }[];
}

const run = ({ verdict, unexpected = 0, expected = 0, expectChange = [] }: Shape): ValidationRun =>
  ({
    proposalId: "p",
    summary: "s",
    startedAt: "2026-12-27T13:00:00Z",
    status: "done",
    assessment: {
      verdict,
      result: {
        verdict,
        intent: { description: "d", scope: [], expectChange },
        characterization: {
          datasets: [],
          counts: {
            total: 10,
            unchanged: 10 - unexpected - expected,
            expected,
            unexpected,
            missingExpected: 0,
          },
        },
      },
    },
  }) as unknown as ValidationRun;

const RULE = [{ dataset: "STATEMENTS", fields: ["OUT-STATUS"] }];

describe("rule change note", () => {
  it("says that flagged differences may be the requested rule", () => {
    expect(ruleChangeNote(run({ verdict: "needs-review", unexpected: 2 }), 0)).toBe(
      MAY_BE_INTENDED,
    );
  });
  it("does not warn when a repair of the saved code brings the earlier results back", () => {
    const fixed = run({ verdict: "pass" });
    Object.assign(fixed.assessment!.result, { comparedWith: "earlier" });
    expect(ruleChangeNote(fixed, 1)).toBeNull();
    expect(comparedWith(resultOf(fixed))).toBe(
      "The saved code does not compile, so this run compared the change with your last saved code that did compile.",
    );
    expect(comparedWith(resultOf(run({ verdict: "pass" })))).toBeNull();
  });
  it("warns when a repair passes because nothing changes", () => {
    expect(ruleChangeNote(run({ verdict: "pass" }), 1)).toBe(MAY_BE_REMOVED);
  });
  it("is silent for a first edit that passes", () => {
    expect(ruleChangeNote(run({ verdict: "pass" }), 0)).toBeNull();
  });
  it("is silent when the test knew what should change", () => {
    const known = { expectChange: RULE };
    expect(ruleChangeNote(run({ verdict: "needs-review", unexpected: 1, ...known }), 0)).toBeNull();
    expect(ruleChangeNote(run({ verdict: "pass", expected: 2, ...known }), 1)).toBeNull();
  });
  it("is silent without a comparison or a finished run", () => {
    expect(ruleChangeNote(undefined, 1)).toBeNull();
    expect(ruleChangeNote(run({ verdict: "compile-failed" }), 0)).toBeNull();
    expect(
      ruleChangeNote({ ...run({ verdict: "needs-review", unexpected: 2 }), status: "refused" }, 0),
    ).toBeNull();
  });
  it("is shown in the validation row and hides no action", () => {
    const show = (r: ValidationRun, repairs: number, canAccept: boolean) =>
      renderToStaticMarkup(
        createElement(ProposalValidation, {
          run: r,
          execution: executionOf({ project: "banking", readiness: null, projectServer: true }),
          block: null,
          repairs,
          numberRepair: false,
          canAccept,
          accepting: false,
          busy: false,
          onValidate: () => undefined,
          onRepair: () => undefined,
          onAccept: () => undefined,
          onResults: () => undefined,
          onExecution: () => undefined,
        }),
      );
    const failed = show(run({ verdict: "needs-review", unexpected: 2 }), 0, false);
    expect(failed).toContain(MAY_BE_INTENDED);
    expect(failed).toContain("Ask AI to repair");
    const repaired = show(run({ verdict: "pass" }), 1, true);
    expect(repaired).toContain(MAY_BE_REMOVED);
    expect(repaired).toContain("Accept validated change");
  });
});

describe("skipped rule presentation", () => {
  it.each(["none", "nothing", "rule", undefined] as const)(
    "keeps the verdict and raw counts with expectation %s",
    (expectation) => {
      const a = run({ verdict: "needs-review", unexpected: 2 }).assessment!;
      const validation = {
        ...a,
        verification: { ...a.verification, regression: "failed" as const },
      };
      const saved = storedRun({ id: "P", summary: "Test", validation, expectation } as Parameters<
        typeof storedRun
      >[0])!;
      const html = renderToStaticMarkup(
        createElement(CheckBadges, { a: validation, expectation: saved.expectation }),
      );
      const comparison = renderToStaticMarkup(
        createElement(ComparisonOutput, { r: a.result, expectation: saved.expectation }),
      );
      expect(renderToStaticMarkup(createElement(VerdictBadge, { run: saved }))).toContain(
        "Needs review",
      );
      expect(html).toContain(
        expectation === "none" ? "results changed: check them" : "regression: failed",
      );
      expect(comparison).toContain(expectation === "none" ? "2 changed" : "2 unexpected");
      expect(comparison).toContain(expectation === "none" ? "text-warn" : "text-hazard");
      expect(a.result.characterization?.counts.unexpected).toBe(2);
    },
  );
});
