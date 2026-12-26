/**
 * Testing one program instead of the whole project: only its part of the job runs, the result says what was
 * left out, and it can never be used to accept a change. The AI answer here is scripted, not from a model.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import type { IntentSpec } from "@cobalt/core";
import { validate } from "../src/index.js";
import { REPO_ROOT } from "../src/config.js";
import { projectApp } from "../src/workspace/projects.js";
import { FakeProvider } from "./fake-provider.js";
import { hasCobc, testEnv } from "./helpers.js";

const image = process.env.COBALT_TEST_IMAGE;
const pay = "/api/projects/payroll",
  bank = "/api/projects/banking";
const read = (file: string, dir = "demo-repo") => readFileSync(join(REPO_ROOT, dir, file), "utf8");
const every = (dataset: string, field: string): IntentSpec => ({
  description: "No output should change.",
  scope: [{ dataset, field, op: ">=", value: "" }],
  expectChange: [],
});
const slips = every("PAYSLIPS", "PAY-EMP-ID"),
  forms = every("FORM16OUT", "F16-EMP-ID");
const comment = (text: string) => text + "      * reviewed by hand\n";
const PAYRPT = "src/PAYRPT.cbl",
  TAXCALC = "src/TAXCALC.cbl",
  FORM16 = "src/FORM16.cbl";

async function open(root: string, runner?: string, provider?: FakeProvider) {
  const cfg = { ...testEnv().cfg, COBALT_RUNNER_IMAGE: runner };
  const api = request(projectApp({ ...cfg, LLM_MODELS: ["a"], LLM_TPM_BUDGET: 100000 }, provider));
  const { revision } = (await api.get(root + "/workspace")).body;
  const test = (program: unknown, changes: Record<string, string>, intent: IntentSpec) =>
    api
      .post(root + "/execution/validate")
      .send({ revision, confirmed: true, changes, intent, program });
  return { api, revision, test };
}

describe.skipIf(!hasCobc())("a run of one program", () => {
  const { cfg, manager } = testEnv();
  const workspace = manager.create(cfg.DEMO_REPO, "one");
  const run = (program: string, changes: Record<string, string>, intent: IntentSpec) =>
    validate(
      { workspace, changes, intent, program, source: "manual", label: "one" },
      { cfg, manager },
    );
  it("builds, runs and compares only what the program needs", async () => {
    const edits = { [PAYRPT]: comment(read(PAYRPT)), [FORM16]: comment(read(FORM16)) };
    const r = await run(PAYRPT, edits, slips);
    expect(r.verdict).toBe("pass");
    expect(r.only).toEqual({
      file: PAYRPT,
      name: "PAYRPT",
      steps: ["PAYROLL", "PAYRPT"],
      skipped: ["FORM16"],
      untested: [FORM16],
    });
    expect(r.compile.candidate.map((c) => c.executable)).toEqual(["payroll", "payrpt"]);
    expect(r.runs.candidate.map((s) => s.step)).toEqual(["PAYROLL", "PAYRPT"]);
    expect(r.characterization?.datasets.map((d) => d.dataset)).toEqual(["PAYSLIPS", "DEPTRPT"]);
    // Paragraphs of the program that was left out on purpose are not reported as missed.
    expect(r.coverage?.candidate.missed).toEqual([]);
    expect(r.coverage?.candidate.total).toBeLessThan(22);
  }, 60000);
  it("still finds a mistake in a called program", async () => {
    const wrong = read(TAXCALC).replace("LK-TAX-ANN * TAX-CESS-RATE", "LK-TAX-ANN * 2");
    const r = await run(TAXCALC, { [TAXCALC]: wrong }, slips);
    expect(r.verdict).toBe("needs-review");
    expect(r.only?.steps).toEqual(["PAYROLL"]);
    expect(r.characterization?.counts.unexpected).toBeGreaterThan(0);
  }, 60000);
});

describe("asking for a test of one program", () => {
  it("lists the programs, and none where each needs the whole job", async () => {
    const { api } = await open(pay);
    const { tests } = (await api.get(pay + "/repo").expect(200)).body;
    expect(tests).toHaveLength(4);
    expect(tests).toContainEqual(expect.objectContaining({ name: "PAYRPT", skipped: ["FORM16"] }));
    expect((await api.get(bank + "/repo").expect(200)).body.tests).toEqual([]);
  });
  it("refuses a test that could say nothing about the edits", async () => {
    const { test } = await open(pay);
    const edit = { [PAYRPT]: comment(read(PAYRPT)) };
    for (const program of ["src/NOBODY.cbl", "../PAYRPT.cbl", 7, null, ""])
      expect((await test(program, edit, slips)).body.error).toMatch(/No job step runs/);
    expect((await test(PAYRPT, edit, forms)).body.error).toMatch(/FORM16OUT is not an output/);
    const other = await test(FORM16, edit, forms);
    expect([other.status, other.body.error]).toEqual([400, expect.stringMatching(/does not use/)]);
  });
  it("never runs outside the isolated runner, even for the reviewed sample", async () => {
    const { api, test } = await open(bank);
    const { changes, intent } = (await api.get(bank + "/change/draft")).body;
    await test("src/PROCESS.cbl", changes, intent).expect(403);
  }, 30000);
});

describe.skipIf(!image)("one program in the isolated runner", () => {
  it("tests a report, a called program and a project that is one job", async () => {
    const payroll = await open(pay, image);
    const report = await payroll.test(PAYRPT, { [PAYRPT]: comment(read(PAYRPT)) }, slips);
    expect(report.body).toMatchObject({
      executionMode: "docker",
      verdict: "pass",
      only: { name: "PAYRPT", skipped: ["FORM16"], untested: [] },
    });
    const wrong = read(TAXCALC).replace("LK-TAX-ANN * TAX-CESS-RATE", "LK-TAX-ANN * 2");
    const called = await payroll.test(TAXCALC, { [TAXCALC]: wrong }, slips);
    expect(called.body).toMatchObject({
      executionMode: "docker",
      verdict: "needs-review",
      only: { name: "TAXCALC", steps: ["PAYROLL"], skipped: ["PAYRPT", "FORM16"] },
    });
    const file = "src/INTEREST.cbl";
    const { test } = await open(bank, image);
    const whole = await test(
      file,
      { [file]: comment(read(file, "examples/banking-system")) },
      every("STATEMENTS", "OUT-ID"),
    );
    expect(whole.body).toMatchObject({ executionMode: "docker", verdict: "pass" });
    // Nothing was left out, so the result does not claim that something was.
    expect(whole.body).not.toHaveProperty("only");
  }, 180000);

  it("cannot be used to accept an AI change, which always gets the full run", async () => {
    const lines = read(PAYRPT).split(/\r?\n/);
    const at = lines.findIndex((l) => l.includes("PROCEDURE DIVISION")) + 1;
    const original = lines[at - 1]!;
    const edit = {
      file: PAYRPT,
      startLine: at,
      endLine: at,
      originalText: original,
      replacement: "      * scripted\n" + original,
      explanation: "scripted",
    };
    const answer = { summary: "scripted", assumptions: [], warnings: [], edits: [edit] };
    const provider = new FakeProvider([{ text: JSON.stringify(answer) }]);
    const { api, revision, test } = await open(pay, image, provider);
    const root = pay + "/ai/v1/workspaces/payroll";
    const chat = (await api.post(root + "/conversations").send({ revision })).body;
    const { proposal } = (
      await api
        .post(`${root}/conversations/${chat.id}/messages`)
        .send({
          revision,
          action: "edit",
          provider: "fake",
          instruction: "Add a comment",
          scope: [PAYRPT],
        })
        .expect(200)
    ).body;
    const act = (what: string, body = {}) =>
      api.post(`${root}/proposals/${proposal.id}/${what}`).send({ revision, ...body });
    const partial = await test(PAYRPT, proposal.changes, slips).expect(200);
    expect(partial.body.verdict).toBe("pass");
    const accept = { runId: partial.body.runId, confirmed: true };
    await act("accept", accept).expect(409);
    await api
      .post(pay + "/change/approve")
      .send(accept)
      .expect(409);
    // The AI route has no such option, and says so instead of ignoring it.
    await act("validate", { program: PAYRPT }).expect(400);
    const full = await act("validate").expect(200);
    expect(full.body.result).not.toHaveProperty("only");
    expect(full.body.result.runs.candidate).toHaveLength(3);
    await act("accept", accept).expect(409);
    expect((await api.get(pay + "/workspace")).body.modified).toBe(false);
  }, 180000);
});
