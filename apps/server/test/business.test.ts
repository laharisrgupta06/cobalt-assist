import { inSandbox } from "../src/cobc/docker.js";
import request from "supertest";
import { FakeProvider } from "./fake-provider.js";
import { createApp } from "../src/index.js";
import { describe, it, expect } from "vitest";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import {
  classify,
  evaluateRules,
  checkRule,
  parsePatch,
  applyFilePatch,
  type Rule,
  type IntentSpec,
  type DatasetResult,
} from "@cobalt/core";
import { testEnv, hasCobc } from "./helpers.js";
import { validate, createServices } from "../src/index.js";
import { assess, fieldsFor, checked } from "../src/ai/criteria.js";
const fields = new Map([
  ["PAYSLIPS", new Set(["PAY-TAXABLE-ANN", "PAY-TAX-ANN"])],
  ["OTHER", new Set(["TAX"])],
]);
const rule: Rule = {
  id: "delta",
  dataset: "PAYSLIPS",
  field: "PAY-TAX-ANN",
  description: "Additional tax before cess",
  mode: "difference",
  op: "=",
  scale: 2,
  tolerance: "0",
  when: [],
  expression: ["before:PAYSLIPS:PAY-TAXABLE-ANN", "3000000", "-", "0", "max", "0.05", "*"],
};
function rows(income: string | null, actual: string | null): DatasetResult[] {
  return classify({ scope: [], expectChange: [], description: "preserve" }, [
    {
      dataset: "PAYSLIPS",
      records: [
        {
          key: "42",
          status: "changed",
          diffs: [{ field: rule.field, before: "100", after: actual }],
          before: { "PAY-TAXABLE-ANN": income, "PAY-TAX-ANN": "100" },
          after: { "PAY-TAX-ANN": actual },
        },
      ],
    },
  ]).datasets;
}
function run(p: Partial<Rule>, income: string | null = "3100000", actual: string | null = "5100") {
  return evaluateRules([{ ...rule, ...p }], rows(income, actual), fields)[0]!;
}
describe("Independent business checks", () => {
  it.each([
    ["2500000", "100"],
    ["3000000", "100"],
    ["3100000", "5100"],
    ["3500000", "25100"],
    ["4000000", "50100"],
  ])("computes %s", (income, actual) => expect(run({}, income, actual).status).toBe("passed"));
  it("catches an incorrect marginal rate", () =>
    expect(run({}, "3100000", "6100")).toMatchObject({
      status: "failed",
      expected: "5100.00",
      difference: "1000.00",
    }));
  it("rounds once and supports tolerance", () => {
    expect(run({ mode: "value", expression: ["1.005"] }, "0", "1.01").status).toBe("passed");
    expect(run({ mode: "value", expression: ["-1.005"] }, "0", "-1.01").status).toBe("passed");
    expect(run({ tolerance: "0.01" }, "3100000", "5100.01").status).toBe("passed");
    expect(run({ mode: "value", expression: ["1", "3", "/", "3", "*"] }, "0", "1").status).toBe(
      "passed",
    );
  });
  it("uses conditional predicates, cross dataset checks and unchanged", () => {
    expect(
      run({ when: [{ dataset: rule.dataset, field: rule.field, op: ">", value: "100" }] }).status,
    ).toBe("inconclusive");
    expect(run({ mode: "unchanged", expression: [] }, "1", "100").status).toBe("passed");
    const data = rows("1", "123");
    data.push({
      ...data[0]!,
      dataset: "OTHER",
      records: [{ ...data[0]!.records[0]!, after: { TAX: "123" } }],
    });
    expect(
      evaluateRules(
        [{ ...rule, mode: "relationship", expression: ["after:OTHER:TAX"] }],
        data,
        fields,
      )[0]?.status,
    ).toBe("passed");
  });
  it("rejects absent data and unsafe expressions", () => {
    expect(run({}, null).status).toBe("missing_input");
    expect(run({}, "1", null).status).toBe("missing_output");
    expect(run({ expression: ["1", "0", "/"] }).status).toBe("inconclusive");
    expect(run({ expression: ["1", "+"] }).status).toBe("invalid_assertion");
    expect(run({ expression: ["eval()"] }).status).toBe("unsupported");
    expect(() => checkRule({ ...rule, field: "bad" }, fields)).toThrow();
    expect(() =>
      checkRule({ ...rule, expression: ["after:PAYSLIPS:PAY-TAX-ANN"] }, fields),
    ).toThrow();
  });
});
describe.skipIf(!hasCobc())("Compiled business proof", () => {
  const { cfg } = testEnv();
  const s = createServices(cfg, { provider: null });
  const workspace = s.repo.workspace;
  const read = (file: string) =>
    readFileSync(join(cfg.DEMO_REPO, "scenarios/budget-2027", file), "utf8");
  const intent = JSON.parse(read("intent.json")) as IntentSpec;
  const criteria = checked(s, {
    intent: { ...intent, kind: "business_rule_change" },
    rules: [rule],
    assumptions: [],
    examples: ["3100000 adds 5000"],
  });
  it("keeps reviewed criteria through numerical repair over HTTP", async () => {
    const table = "copybooks/TAXSLAB.cpy",
      program = "src/FORM16.cbl";
    function replace(file: string, needle: string, transform: (line: string) => string) {
      const lines = s.repo.analysis.files[file]!.split(/\r?\n/);
      const startLine = lines.findIndex((l) => l.includes(needle)) + 1;
      const originalText = lines[startLine - 1]!;
      return {
        file,
        startLine,
        endLine: startLine,
        originalText,
        replacement: transform(originalText),
        explanation: needle,
      };
    }
    const steps = ["36", "35"].map((rate) => ({
      text: JSON.stringify({
        summary: "Change rate and both loop conditions",
        warnings: [],
        assumptions: [],
        edits: [
          replace(
            table,
            "VALUE .30.",
            (l) =>
              l +
              "\n           05 FILLER PIC 9(9)V99 VALUE 3000000.\n           05 FILLER PIC V9(4) VALUE ." +
              rate +
              ".",
          ),
          replace(table, "OCCURS 7", (l) => l.replace("7", "8")),
          replace(table, "TAX-SLAB-COUNT", (l) => l.replace("VALUE 7", "VALUE 8")),
          replace(
            program,
            "UNTIL SLAB-IX > 7",
            () =>
              "               VARYING SLAB-IX FROM 1 BY 1\n               UNTIL SLAB-IX > TAX-SLAB-COUNT",
          ),
          replace(program, "IF SLAB-IX < 7", (l) => l.replace("< 7", "< TAX-SLAB-COUNT")),
        ],
      }),
    }));
    const fake = new FakeProvider(steps);
    const isolated = createServices(
      { ...testEnv().cfg, LLM_MODELS: ["fake", "fallback"] },
      { provider: fake },
    );
    const api = request(createApp(isolated));
    const root = "/api/ai/v1/workspaces/demo";
    const { revision } = (await api.get("/api/ai/v1/status")).body;
    const { id } = (
      await api
        .post(root + "/conversations")
        .send({ revision })
        .expect(201)
    ).body;
    const { criteriaId } = (
      await api
        .post(root + "/criteria")
        .send({ revision, confirmed: true, criteria })
        .expect(200)
    ).body;
    const send = (body: object) =>
      api
        .post(root + "/conversations/" + id + "/messages")
        .send({ revision, provider: "fake", ...body })
        .expect(200);
    const p = (
      await send({
        instruction: "/edit Add a 35% slab above 3000000",
        criteriaId,
        scope: [table, program],
      })
    ).body.proposal;
    const run = (id: string) =>
      api
        .post(root + "/proposals/" + id + "/validate")
        .send({ revision })
        .expect(200);
    const failed = (await run(p.id)).body;
    expect(failed).toMatchObject({
      business: "failed",
      regression: "passed",
      verdict: "needs-review",
    });
    expect(failed.assertions[0].source.revision).toBe(revision);
    expect(p.semantic.some((x: { key: string }) => x.key.includes("hazard"))).toBe(true);
    await api
      .post(root + "/proposals/" + p.id + "/accept")
      .send({ revision, runId: failed.result.runId, confirmed: true })
      .expect(409);
    const fixed = (await send({ instruction: "/fix Correct the rate", proposalId: p.id })).body
      .proposal;
    expect(fake.calls[1]?.req.messages[1]?.content).toContain('"status":"failed"');
    expect(fixed.criteria).toEqual(criteria);
    expect((await run(fixed.id)).body.verdict).toBe("pass");
  }, 60000);
  it.each(["35", "36"])(
    "compiles and checks %s percent",
    async (rate) => {
      const changes: Record<string, string> = {};
      for (const fp of parsePatch(read("reference.patch")))
        changes[fp.path] = applyFilePatch(s.repo.analysis.files[fp.path]!, fp).replace(
          "VALUE .35.",
          "VALUE ." + rate + ".",
        );
      expect(changes["copybooks/TAXSLAB.cpy"]).toContain("VALUE ." + rate + ".");
      const image = process.env.COBALT_TEST_IMAGE;
      const req = { workspace, changes, intent, label: "rate " + rate, source: "patch" as const };
      const result = image
        ? await inSandbox(image, (baseline) =>
            inSandbox(image, (candidate) =>
              validate(req, { ...s, boxes: { baseline, candidate } }),
            ),
          )
        : await validate(req, s);
      if (image) expect(result.executionMode).toBe("docker");
      const proof = assess(result, criteria, fieldsFor(s));
      expect(proof.compiled).toBe(true);
      expect(proof.regression).toBe("passed");
      expect(proof.assertions.length).toBeGreaterThan(0);
      expect(proof.business).toBe(rate === "35" ? "passed" : "failed");
      expect(proof.verdict).toBe(rate === "35" ? "pass" : "needs-review");
    },
    60000,
  );
  it("compiles an equivalent arithmetic refactor and compares outputs", async () => {
    const f = "src/TAXCALC.cbl";
    const source = s.repo.analysis.files[f]!.replace(
      "ADD WS-SLAB-TAX TO LK-TAX-ANN",
      "COMPUTE LK-TAX-ANN = LK-TAX-ANN + WS-SLAB-TAX",
    );
    const result = await validate(
      {
        workspace,
        changes: { [f]: source },
        intent: { scope: [], expectChange: [], description: "same" },
        label: "refactor",
        source: "manual",
      },
      s,
    );
    expect(result.changedFiles).toContain(f);
    expect(result.verdict).toBe("pass");
    expect(result.characterization?.counts.unexpected).toBe(0);
  }, 60000);
});
