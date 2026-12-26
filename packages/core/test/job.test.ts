import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeRepo, builtSources, jobFor, parseManifest, programTests } from "../src/index.js";
import { DEMO, demoCopybooks, demoFile } from "./helpers.js";

const payroll = parseManifest(demoFile("cobalt.json"));
const banking = parseManifest(
  readFileSync(join(DEMO, "../examples/banking-system/cobalt.json"), "utf8"),
);
const programs = ["PAYROLL", "PAYRPT", "FORM16", "TAXCALC"].map((p) => `src/${p}.cbl`);
const analysis = analyzeRepo(
  { ...demoCopybooks(), ...Object.fromEntries(programs.map((p) => [p, demoFile(p)])) },
  payroll,
);

describe("the job one program needs", () => {
  it("runs the earlier step that makes the program's input", () => {
    expect(jobFor(payroll, "src/PAYRPT.cbl")).toMatchObject({
      steps: ["PAYROLL", "PAYRPT"],
      skipped: ["FORM16"],
      outputs: ["PAYSLIPS", "DEPTRPT"],
    });
  });
  it("leaves out steps that only share an input file", () => {
    const job = jobFor(payroll, "src/FORM16.cbl")!;
    expect([job.steps, job.skipped]).toEqual([["FORM16"], ["PAYROLL", "PAYRPT"]]);
    expect(Object.keys(job.manifest.datasets)).toEqual(["EMPLOYEES", "FORM16OUT"]);
    expect(job.manifest.executables.map((e) => e.name)).toEqual(["form16"]);
  });
  it("runs a called program through the program that calls it", () => {
    const job = jobFor(payroll, "src/TAXCALC.cbl")!;
    expect(job.steps).toEqual(["PAYROLL"]);
    expect(job.manifest.executables[0]).toMatchObject({ link: ["src/TAXCALC.cbl"] });
  });
  it("keeps the boundary inputs only when their dataset is used", () => {
    expect(jobFor(payroll, "src/FORM16.cbl")!.manifest.boundaryInputs).toEqual(
      payroll.boundaryInputs,
    );
    const steps = payroll.jobSteps.map((s) =>
      s.step === "FORM16" ? { ...s, dd: { F16OUT: "FORM16OUT" } } : s,
    );
    const job = jobFor({ ...payroll, jobSteps: steps }, "src/FORM16.cbl")!;
    expect(job.manifest).not.toHaveProperty("boundaryInputs");
  });
  it("follows inputs through several steps", () => {
    const step = (name: string, dd: Record<string, string>) => ({
      step: name,
      executable: name === "LAST" ? "form16" : "payroll",
      dd,
    });
    const chain = [
      step("FIRST", { A: "PAYSLIPS" }),
      step("OTHER", { A: "EMPLOYEES" }),
      step("SECOND", { A: "PAYSLIPS", B: "DEPTRPT" }),
      step("LAST", { A: "DEPTRPT", B: "FORM16OUT" }),
    ];
    const job = jobFor({ ...payroll, jobSteps: chain }, "src/FORM16.cbl");
    expect(job?.steps).toEqual(["FIRST", "SECOND", "LAST"]);
  });
  it("needs a step that runs the program and an output to compare", () => {
    expect(jobFor(payroll, "src/NOBODY.cbl")).toBeUndefined();
    const steps = [{ step: "A", executable: "form16", dd: { IN: "EMPLOYEES" } }];
    expect(jobFor({ ...payroll, jobSteps: steps }, "src/FORM16.cbl")).toBeUndefined();
  });
  it("does not change the project's own manifest", () => {
    const before = JSON.stringify(payroll);
    for (const p of programs) jobFor(payroll, p);
    expect(JSON.stringify(payroll)).toBe(before);
  });
});

describe("the programs offered for a test of their own", () => {
  it("lists each program with the files its test builds", () => {
    const tests = programTests(analysis, payroll);
    expect(tests.map((t) => t.name).sort()).toEqual(["FORM16", "PAYROLL", "PAYRPT", "TAXCALC"]);
    const report = tests.find((t) => t.name === "PAYRPT")!;
    expect(report.sources).toEqual(
      expect.arrayContaining(["src/PAYRPT.cbl", "src/PAYROLL.cbl", "copybooks/PAYREC.cpy"]),
    );
    expect(report.sources).not.toContain("src/FORM16.cbl");
  });
  it("offers none when every program needs the whole job", () => {
    expect(jobFor(banking, "src/INTEREST.cbl")).toMatchObject({ steps: ["post"], skipped: [] });
    const models = ["PROCESS", "WITHDRAW"].map((n) => ({
      model: { file: `src/${n}.cbl`, programId: n, copies: [] },
    }));
    expect(programTests({ programs: models } as never, banking)).toEqual([]);
  });
  it("counts a copybook only where a built program copies it", () => {
    const form16 = builtSources(analysis, jobFor(payroll, "src/FORM16.cbl")!.manifest);
    expect([form16.has("copybooks/TAXSLAB.cpy"), form16.has("copybooks/PAYREC.cpy")]).toEqual([
      true,
      false,
    ]);
  });
});
