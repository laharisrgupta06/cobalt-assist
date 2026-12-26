/**
 * Testing one program from the screen: what is offered, what is sent, and a result that never looks like a
 * test of the whole project.
 */
import type { ProgramTest } from "@cobalt/core";
import type { PartialRun } from "@cobalt/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { execution, type AiStatus, type ValidationResult } from "../src/api/v1";
import { OwnEditsView } from "../src/components/ide/OwnEditsView";
import { runOutput } from "../src/components/ide/RunOutputs";
import { VerdictBadge } from "../src/components/ide/VerdictBadge";
import { evidenceMarkdown } from "../src/ide/evidence";
import { intentOf, NOTHING, type Expectation } from "../src/ide/ownEdits";
import { keepOutputs, leftOut, listed, outputsOf, testPlan } from "../src/ide/programTest";
import type { Runner } from "../src/ide/useRunner";
import { passingRun, type ValidationRun } from "../src/ide/useValidation";

const field = (name: string) => ({ name, pic: "text (alphanumeric), 6 bytes" });
const catalogue = [
  { name: "PAYSLIPS", key: "PAY-ID", report: false, fields: [field("PAY-ID"), field("PAY-NET")] },
  { name: "DEPTRPT", report: true, fields: [] },
  { name: "FORM16OUT", key: "F16-ID", report: false, fields: [field("F16-ID")] },
] as AiStatus["catalogue"];
const report: ProgramTest = {
  file: "src/PAYRPT.cbl",
  name: "PAYRPT",
  steps: ["PAYROLL", "PAYRPT"],
  skipped: ["FORM16"],
  outputs: ["PAYSLIPS", "DEPTRPT"],
  sources: ["copybooks/PAYREC.cpy", "src/PAYROLL.cbl", "src/PAYRPT.cbl"],
};
const form: ProgramTest = {
  ...report,
  file: "src/FORM16.cbl",
  name: "FORM16",
  steps: ["FORM16"],
  skipped: ["PAYROLL", "PAYRPT"],
  outputs: ["FORM16OUT"],
  sources: ["src/FORM16.cbl"],
};
const only: PartialRun = {
  file: report.file,
  name: "PAYRPT",
  steps: report.steps,
  skipped: ["FORM16"],
  untested: ["src/FORM16.cbl"],
};
const run = (part?: PartialRun, verdict = "pass"): ValidationRun => ({
  proposalId: "own-edits",
  source: "edits",
  summary: "No output should change.",
  startedAt: "2026-12-26T00:00:00Z",
  status: "done",
  result: {
    runId: "RUN",
    verdict,
    changedFiles: ["src/PAYRPT.cbl"],
    compile: { baseline: [], candidate: [] },
    runs: { baseline: [], candidate: [] },
    safety: [],
    stages: [],
    ...(part ? { only: part } : {}),
  } as unknown as ValidationResult,
});

afterEach(() => vi.unstubAllGlobals());

describe("choosing one program", () => {
  it("offers only the outputs that its test produces", () => {
    expect(outputsOf(catalogue, undefined)).toHaveLength(3);
    const own = outputsOf(catalogue, form);
    expect(own.map((d) => d.name)).toEqual(["FORM16OUT"]);
    expect(intentOf(NOTHING, own).intent?.scope[0]).toMatchObject({ dataset: "FORM16OUT" });
  });
  it("drops expected outputs that the test does not have", () => {
    const x: Expectation = {
      kind: "some",
      outputs: ["PAYSLIPS.PAY-NET", "DEPTRPT.*", "FORM16OUT.F16-ID"],
      where: { dataset: "FORM16OUT", field: "F16-ID", op: "=", value: "E1" },
    };
    expect(keepOutputs(x, report.outputs)).toEqual({
      kind: "some",
      outputs: ["PAYSLIPS.PAY-NET", "DEPTRPT.*"],
      where: null,
    });
    expect(keepOutputs(x, form.outputs).where).toEqual(x.where);
  });
  it("says which jobs run and which edits the test may miss", () => {
    const both = testPlan(report, ["src/PAYRPT.cbl", "src/FORM16.cbl"]);
    expect(both.runs).toBe("Runs PAYROLL and PAYRPT. Does not run FORM16.");
    expect(both.problem).toBeUndefined();
    expect(both.outside).toMatch(/PAYRPT does not use src\/FORM16.cbl/);
    expect(testPlan(report, ["src/FORM16.cbl"]).problem).toMatch(/uses none of your edited files/);
    expect(testPlan(report, ["src/PAYRPT.cbl"])).not.toMatchObject({ outside: expect.any(String) });
    expect([listed(["A"]), listed(["A", "B", "C"]), listed([])]).toEqual(["A", "A, B and C", ""]);
  });
  it("is sent only when a program is chosen", async () => {
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response("{}", { status: 200 });
    });
    const { intent } = intentOf(NOTHING, catalogue);
    await execution.preview("R", { a: "x" }, intent!, report.file);
    await execution.preview("R", { a: "x" }, intent!);
    expect(bodies[0]).toMatchObject({ program: report.file });
    expect(bodies[1]).not.toHaveProperty("program");
  });
});

describe("the screen", () => {
  const view = (x: Partial<Runner>, files = ["src/FORM16.cbl"]) =>
    renderToStaticMarkup(
      createElement(OwnEditsView, {
        runner: {
          catalogue,
          expect: NOTHING,
          compile: null,
          created: [],
          tests: [report, form],
          outdated: false,
          ...x,
        } as unknown as Runner,
        files,
        onCompare: vi.fn(),
        onResults: vi.fn(),
      }),
    );
  it("starts with the whole project and lists the programs", () => {
    const html = view({});
    expect(html).toContain("What should be tested?");
    expect(html).toMatch(/<option value="" selected="">Whole project/);
    expect(html).toContain("Only PAYRPT");
    expect(html).not.toContain("Does not run");
  });
  it("explains a test that would check none of the edits", () => {
    expect(view({ test: report })).toContain("uses none of your edited files");
    expect(view({ test: form })).not.toContain("uses none of your edited files");
  });
  it("offers no choice where every program needs the whole job", () => {
    const html = view({ tests: [] });
    expect(html).toContain("always covers the whole project");
    expect(html).not.toContain("<select");
  });
  it("claims nothing when the server does not have this option", () => {
    const html = view({ tests: undefined });
    expect(html).toContain("Test edits");
    expect(html).not.toMatch(/same job|What should be tested/);
  });
});

describe("the result of a partial test", () => {
  const badge = (r: ValidationRun) => renderToStaticMarkup(createElement(VerdictBadge, { run: r }));
  it("is marked wherever the verdict is shown", () => {
    expect(badge(run(only))).toContain("(PAYRPT only)");
    expect(badge(run())).not.toContain("only)");
    const log = renderToStaticMarkup(
      createElement("div", null, runOutput("validation", run(only), vi.fn())),
    );
    expect(log).toContain("· PAYRPT only");
    expect(log).toContain(leftOut(only));
    expect(evidenceMarkdown(run(only))).toContain("- Partial test: This test covers only PAYRPT");
    expect(evidenceMarkdown(run())).not.toContain("Partial test");
  });
  it("names what was left out without claiming that anything ran", () => {
    expect(leftOut(only)).toBe(
      "This test covers only PAYRPT (jobs PAYROLL and PAYRPT). Left out: FORM16. " +
        "Not tested: src/FORM16.cbl. Test the whole project to check everything.",
    );
    expect(badge(run(only, "compile-failed"))).toContain("Compilation failed");
  });
  it("never counts as a run that allows accepting a change", () => {
    expect(passingRun(run(only))).toBeNull();
  });
});
