/** Opt-in only. COBALT_LIVE_PAYROLL=personal-groq confirms permission to send
 * bundled Payroll sources to Groq with your own .env key. No approvals or imports. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import request from "supertest";
import { expect, it } from "vitest";
import { parseManifest } from "@cobalt/core";
import { REPO_ROOT, readDotEnv } from "../src/config.js";
import { sourceFiles } from "../src/characterize/harness.js";
import { inSandbox } from "../src/cobc/docker.js";
import { checkCandidate } from "../src/cobc/denylist.js";
import { projectApp } from "../src/workspace/projects.js";
import { testEnv } from "./helpers.js";

const image = process.env.COBALT_TEST_IMAGE;
const demo = join(REPO_ROOT, "demo-repo");
const message = "PAYROLL: NO EMPLOYEES FOUND";
async function emptyEmployees(changes: Record<string, string>) {
  const m = parseManifest(readFileSync(join(demo, "cobalt.json"), "utf8"));
  const baseline = sourceFiles(demo);
  const files = { ...baseline, ...changes };
  expect(checkCandidate(files, baseline)).toEqual([]);
  // Separate fixture only. PAYSLIPS is an empty intermediate input to PAYRPT.
  // Keep the real validator's nonempty output requirement for every normal run.
  m.jobSteps = m.jobSteps.filter((s) => s.step === "PAYROLL" || s.step === "PAYRPT");
  m.datasets = {
    EMPLOYEES: m.datasets.EMPLOYEES!,
    PAYSLIPS: { ...m.datasets.PAYSLIPS!, role: "input" },
    DEPTRPT: m.datasets.DEPTRPT!,
  };
  return inSandbox(image!, async (box) => {
    const results = await box.build(m, files, 30000);
    expect(results.every((r) => r.ok)).toBe(true);
    const job = await box.run(m, { EMPLOYEES: "" }, 10000);
    expect(job.ok).toBe(true);
    const stdout = job.steps[0]!.stdout;
    expect(stdout).toMatch(/PAYROLL: READ 00000/);
    const report = job.outputs.DEPTRPT!;
    expect(report).toContain("MONTHLY PAYROLL SUMMARY");
    return { stdout, report };
  });
}
it.skipIf(!image)(
  "runs payroll on an empty employee file in Docker",
  async () => {
    const baseline = await emptyEmployees({});
    expect(baseline.stdout).not.toContain(message);
    expect(baseline.report).toMatch(/^ALL\s/m);
  },
  90000,
);

const cases = [
  [
    "src/FORM16.cbl",
    "/edit Replace every hard-coded 7 that means the number of slabs with TAX-SLAB-COUNT. Outputs must stay the same.",
  ],
  [
    "src/TAXCALC.cbl",
    "/refactor Simplify the nested IF in 2100-TAX-ONE-SLAB that works out WS-UPPER. Keep the behaviour the same.",
  ],
  [
    "src/PAYROLL.cbl",
    "/refactor In 2100-COMPUTE-GROSS, work out WS-GROSS-MON with ADD ... GIVING instead of COMPUTE. Keep the behaviour the same.",
  ],
  [
    "src/PAYRPT.cbl",
    '/refactor In 2000-ACCUMULATE, use EVALUATE instead of IF for the WS-FOUND = "N" check. Keep the behaviour the same.',
  ],
  [
    "src/TAXCALC.cbl",
    "/refactor Rewrite the IF in 1000-COMPUTE-TAXABLE so the zero case comes first. Keep the behaviour the same.",
  ],
  ["copybooks/TAXSLAB.cpy", "/edit Change the standard deduction from 75000 to 100000."],
  [
    "src/PAYROLL.cbl",
    '/edit In 9000-FINALIZE, also display "PAYROLL: NO EMPLOYEES FOUND" when no employees were read.',
  ],
  [
    "src/PAYRPT.cbl",
    "/edit In 3000-WRITE-REPORT, do not write the ALL total line when no employees were counted.",
  ],
] as const;
let next = 0;
it.skipIf(process.env.COBALT_LIVE_PAYROLL !== "personal-groq").each(cases)(
  "live Docker validation of %s %s",
  async (filePath, instruction) => {
    const key = readDotEnv(join(REPO_ROOT, ".env")).GROQ_API_KEY;
    if (!key || !image) throw Error("Requires a personal .env Groq key and COBALT_TEST_IMAGE");
    const api = request(
      projectApp({
        ...testEnv().cfg,
        LLM_CACHE: "off",
        LLM_PROVIDER: "groq",
        LLM_BASE_URL: "https://api.groq.com/openai/v1",
        LLM_API_KEY: undefined,
        GROQ_API_KEY: key,
        COBC_PATH: "disabled",
        COBALT_RUNNER_IMAGE: image,
      }),
    );
    const v1 = "/api/projects/payroll/ai/v1";
    const root = v1 + "/workspaces/payroll";
    const { revision, mode, modified } = (await api.get(v1 + "/readiness").expect(200)).body;
    expect(mode).toBe("isolated");
    expect(modified).toBe(false);
    const { id } = (
      await api
        .post(root + "/conversations")
        .send({ revision })
        .expect(201)
    ).body;
    await sleep(Math.max(0, next - Date.now()));
    next = Date.now() + 60000;
    const { proposal, meta } = (
      await api
        .post(root + "/conversations/" + id + "/messages")
        .send({ revision, filePath, instruction, provider: "groq", bypassCache: true })
        .expect(200)
    ).body;
    expect(meta.cached).toBe(false);
    expect(proposal).toBeDefined();
    const verdict = (
      await api
        .post(root + "/proposals/" + proposal.id + "/validate")
        .send({ revision })
        .expect(200)
    ).body;
    console.log(
      filePath,
      meta.model,
      meta.attempts,
      proposal.diff,
      verdict.verdict,
      verdict.result.characterization?.counts,
    );
    expect(verdict.result.executionMode).toBe("docker");
    expect(verdict.compiled && verdict.executed).toBe(true);
    expect(verdict.verdict).toBe(filePath.endsWith(".cpy") ? "needs-review" : "pass");
    if (instruction.includes("no employees")) {
      const out = await emptyEmployees(proposal.changes);
      if (filePath.endsWith("PAYROLL.cbl")) {
        expect(out.stdout).toContain(message);
        expect(verdict.result.runs.candidate[0].stdout).not.toContain(message);
      } else expect(out.report).not.toMatch(/^ALL\s/m);
    }
  },
  250000,
);
