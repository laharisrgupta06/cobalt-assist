import { bankFixtures } from "../../../scripts/bank-fixtures.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { it, expect } from "vitest";
import request from "supertest";
import { projectApp } from "../src/workspace/projects.js";
import { REPO_ROOT } from "../src/config.js";
import { FakeProvider } from "./fake-provider.js";
import { hasCobc, testEnv } from "./helpers.js";

const prefix = "/api/projects/banking",
  v1 = prefix + "/ai/v1",
  apiRoot = v1 + "/workspaces/banking";
const read = (file: string) =>
  readFileSync(join(REPO_ROOT, "examples/banking-system", file), "utf8");
const file = "src/WITHDRAW.cbl";
it("reindexes manual edits, preserves origins, rejects stale calls and survives restart", async () => {
  const { cfg } = testEnv(),
    api = request(projectApp(cfg));
  await api.get("/api/ai/v1/status").expect(200);
  const { revision } = (await api.get(v1 + "/status").expect(200)).body;
  const path = "copybooks/ACCOUNT.cpy",
    content = read(path).replace("ACCT-BAL", "NEW-BAL");
  const save = { revision, changes: { [path]: content } };
  await api
    .put(prefix + "/workspace/files")
    .send({ revision, changes: { "../bad.cbl": "bad" } })
    .expect(400);
  const { body: next } = await api
    .put(prefix + "/workspace/files")
    .send(save)
    .expect(200);
  expect(next.revision).not.toBe(revision);
  await api
    .put(prefix + "/workspace/files")
    .send(save)
    .expect(409);
  await api
    .post(apiRoot + "/lineage")
    .send({ revision, query: { file: path } })
    .expect(409);
  const restarted = request(projectApp(cfg));
  expect((await restarted.get(v1 + "/status")).body.revision).toBe(next.revision);
  const graph = await restarted
    .post(apiRoot + "/lineage")
    .send({ revision: next.revision, query: { file: path } })
    .expect(200);
  expect(graph.text).toContain("NEW-BAL");
  expect(graph.text).toContain(path);
  const get = async (side: string) =>
    (await restarted.get(prefix + "/files/content").query({ path, side })).body.content;
  expect(await get("baseline")).toBe(read(path));
  expect(await get("working")).toBe(content);
  await restarted
    .post(prefix + "/workspace/reset")
    .send({ revision: next.revision, confirm: true })
    .expect(204);
  expect(await get("working")).toBe(read(path));
  expect((await restarted.get(v1 + "/status")).body.revision).not.toBe(revision);
}, 30000);
const testImage = process.env.COBALT_TEST_IMAGE;
it.skipIf(!testImage && !hasCobc())(
  "runs a scripted v1 banking proposal through real lineage, compiler, assertions and approval",
  async () => {
    const { cfg } = testEnv();
    if (testImage) {
      cfg.COBALT_RUNNER_IMAGE = testImage;
      cfg.COBC_PATH = "absent-native-compiler";
    }
    for (const [dataset, content] of Object.entries(bankFixtures()))
      expect(content).toBe(read("data/" + dataset + ".dat"));
    const originalText = read(file).split("\n")[10]!;
    const replacement = [
      originalText,
      testImage
        ? '               IF ACCT-KIND = "S" AND ACCT-BAL - TX-AMT < 1000.00'
        : '               IF ACCT-KIND = "S" AND ACCT-BAL - TX-AMT < 1000',
      "                   GOBACK",
      "               END-IF",
    ].join("\n");
    const output = {
      summary: "Reject low savings withdrawals",
      assumptions: [],
      warnings: [],
      edits: [
        {
          file,
          startLine: 11,
          endLine: 11,
          originalText,
          replacement,
          explanation: "Preserve the savings minimum",
        },
      ],
    };
    const fake = new FakeProvider([{ text: JSON.stringify(output) }]);
    const api = request(projectApp({ ...cfg, LLM_MODELS: ["a"], LLM_TPM_BUDGET: 100000 }, fake));
    const { revision } = (await api.get(v1 + "/status")).body;
    const intent = {
      ...JSON.parse(read("scenarios/minimum-balance/intent.json")),
      kind: "business_rule_change",
    };
    const criteria = {
      intent,
      examples: ["999.99 remaining is rejected"],
      assumptions: [],
      rules: [
        {
          id: "retain",
          description: "Rejected withdrawal retains fixture opening balance",
          dataset: "STATEMENTS",
          field: "OUT-BAL",
          op: "=",
          scale: 2,
          mode: "value",
          expression: ["2000.00"],
          tolerance: "0",
          when: intent.scope,
        },
      ],
    };
    async function post(path: string, data: object = {}, status = 200) {
      const r = await api.post(apiRoot + path).send({ revision, ...data });
      expect(r.status, r.text.slice(0, 500)).toBe(status);
      return r.body;
    }
    const { criteriaId } = await post("/criteria", { criteria, confirmed: true });
    const { id } = await post("/conversations", {}, 201);
    const impact = await post("/lineage", { query: { file: "copybooks/ACCOUNT.cpy" } });
    expect(JSON.stringify(impact)).toContain("ACCT-BAL");
    const { proposal } = await post("/conversations/" + id + "/messages", {
      instruction: "/edit Reject savings withdrawals leaving under 1000",
      provider: "fake",
      filePath: file,
      criteriaId,
    });
    const lineage = await post("/lineage", { proposalId: proposal.id });
    expect(JSON.stringify(lineage)).toContain("ACCT-BAL");
    const url = "/proposals/" + proposal.id;
    const assessment = await post(url + "/validate");
    if (testImage) expect(assessment.result.executionMode).toBe("docker");
    expect(assessment.verdict, JSON.stringify(assessment.assertions)).toBe("pass");
    expect(assessment.result.characterization.counts).toMatchObject({
      expected: 2,
      unchanged: 8,
      unexpected: 0,
      missingExpected: 0,
    });
    await post(url + "/accept", { confirmed: true, runId: assessment.result.runId });
    expect((await api.get(v1 + "/status")).body.revision).not.toBe(revision);
    await post(url + "/validate", {}, 409);
    expect((await api.get(prefix + "/export")).body.changes).toEqual(proposal.changes);
  },
  60000,
);

it("refuses modified sample execution and never reuses a revision after reset", async () => {
  const { cfg } = testEnv(),
    api = request(projectApp(cfg));
  const { revision } = (await api.get(v1 + "/status")).body;
  const draft = (await api.get(prefix + "/change/draft")).body;
  const changed = await api
    .put(prefix + "/workspace/files")
    .send({ revision, changes: { [file]: read(file) + "      * annotation\n" } })
    .expect(200);
  await api
    .post(prefix + "/change/validate")
    .send(draft)
    .expect(403);
  await api
    .post(prefix + "/workspace/reset")
    .send({ confirm: true, revision })
    .expect(409);
  expect(
    readFileSync(
      join(cfg.COBALT_HOME, "projects/workspaces/banking/snapshots", revision, file),
      "utf8",
    ),
  ).toBe(read(file));
  await api
    .post(prefix + "/workspace/reset")
    .send({ confirm: true, revision: changed.body.revision })
    .expect(204);
  await api
    .post(apiRoot + "/conversations")
    .send({ revision })
    .expect(409);
}, 30000);
