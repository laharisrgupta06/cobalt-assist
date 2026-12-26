import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp, createServices, type ChatRequest, type LlmProvider } from "../src/index.js";
import { testEnv, hasCobc } from "./helpers.js";
import { FakeProvider } from "./fake-provider.js";
import { draft } from "../src/ai/drafts.js";
import { route, Sessions } from "../src/ai/sessions.js";
import { checked, type Criteria } from "../src/ai/criteria.js";
import { analyzeRepo, RepoSearch } from "@cobalt/core";
import { retrieve } from "../src/ai/grounding.js";

const root = "/api/ai/v1",
  path = root + "/workspaces/demo",
  conversations = path + "/conversations";
const file = "src/FORM16.cbl";
const selection = { startLine: 55, startColumn: 1, endLine: 55, endColumn: 40 };
const preserve: Criteria = {
  intent: { kind: "preserve_behavior", description: "No change" },
  rules: [],
  examples: [],
  assumptions: [],
};
async function setup(provider: LlmProvider | null) {
  const { cfg } = testEnv();
  const s = createServices({ ...cfg, LLM_TPM_BUDGET: 100000, LLM_MODELS: ["a"] }, { provider });
  const api = request(createApp(s));
  const { revision } = (await api.get(root + "/status").expect(200)).body;
  const c = (await api.post(conversations).send({ revision }).expect(201)).body;
  const url = conversations + "/" + c.id;
  const send = (instruction: string, extra = {}) =>
    api.post(url + "/messages").send({ revision, provider: "fake", instruction, ...extra });
  return { api, c, url, revision, send, s };
}
function edit(
  file: string,
  startLine: number,
  originalText: string,
  replacement: string,
  endLine = startLine,
) {
  return { file, startLine, endLine, originalText, replacement, explanation: "Change" };
}
const output = (...edits: ReturnType<typeof edit>[]) => ({
  summary: "Updated",
  warnings: [],
  assumptions: [],
  edits,
});
const at55 = "               VARYING SLAB-IX FROM 1 BY 1 UNTIL SLAB-IX > 7";
describe("v1", () => {
  it("asks for unsupported policy roots before provider access", async () => {
    const { send } = await setup(null);
    expect(
      (await send("unrelated zebras", { action: "assertions" }).expect(200)).body.clarification,
    ).toContain("field");
  });
  it("gives explanations the whole configured output limit", async () => {
    const fake = new FakeProvider([{ text: "Computed here [[S1]]." }]);
    const { send, s } = await setup(fake);
    await send("/explain What does this do?", { filePath: "src/TAXCALC.cbl" }).expect(200);
    expect(fake.calls[0]?.req.maxTokens).toBe(s.cfg.LLM_MAX_OUTPUT_EXPLAIN);
  });
  it("normalizes provider brackets before verifying the exact range", async () => {
    const { send } = await setup(
      new FakeProvider([{ text: "Computed here【src/TAXCALC.cbl:63-65】." }]),
    );
    const { body } = await send("/explain monthly TDS", {
      filePath: "src/TAXCALC.cbl",
      selection: { startLine: 62, startColumn: 1, endLine: 65, endColumn: 20 },
    }).expect(200);
    expect(body.citations).toMatchObject([
      { valid: true, file: "src/TAXCALC.cbl", start: 63, end: 65 },
    ]);
  });
  it("retains context, validates citations, and isolates workspaces", async () => {
    const fake = new FakeProvider([
      { text: "Loop [[src/FORM16.cbl:55-55]]" },
      { text: "`NO-SUCH-NAME` [[src/FORM16.cbl:55-55]] [[src/FORM16.cbl:999-999]]" },
    ]);
    const { api, send, revision, url, s, c } = await setup(fake);
    const answer = await send("/explain SLAB-IX", { filePath: file, selection }).expect(200);
    expect(answer.body.citations[0]).toMatchObject({ valid: true, revision });
    expect(answer.body.context.refs.some((r: string) => r.includes("TAXSLAB"))).toBe(true);
    const follow = await send("Where else does it occur?").expect(200);
    expect(fake.calls[1]?.req.messages[1]?.content).toContain("Loop [[src/FORM16");
    expect(follow.body.citations.every((x: { valid: boolean }) => !x.valid)).toBe(true);
    await api.get(url.replace("/demo/", "/other/")).expect(404);
    await api.get(conversations + "/missing").expect(404);
    expect(new Sessions(s.cfg.COBALT_HOME, "demo", revision).get(c.id).messages).toHaveLength(4);
    await api.delete(url).expect(204);
    await api.get(url).expect(404);
  });
  it("binds reviewed business criteria to a draft and rejects attempts to replace them", async () => {
    const rule = {
      id: "minimum",
      description: "Minimum payment",
      dataset: "PAYSLIPS",
      field: "PAY-NET-MON",
      op: ">=",
      scale: 2,
      mode: "value",
      expression: ["100"],
      tolerance: "0",
      when: [],
    };
    const criteria = {
      intent: {
        kind: "business_rule_change",
        description: "minimum",
        scope: [{ dataset: "PAYSLIPS", field: rule.field, op: "<", value: "100" }],
        expectChange: [{ dataset: "PAYSLIPS", fields: [rule.field] }],
      },
      rules: [rule],
      examples: ["50 becomes 100"],
      assumptions: [],
    };
    const e = edit(file, 55, at55, at55.replace("> 7", "> 8"));
    const fake = new FakeProvider([criteria, output(e)].map((o) => ({ text: JSON.stringify(o) })));
    const { send, api, revision, s, c } = await setup(fake);
    const answer = (
      await send("Minimum payment using SLAB-RATE", { action: "assertions" }).expect(200)
    ).body;
    const proposed = answer.criteria;
    const { reviewId, roots, potentiallyMissingFields } = answer.policyReview;
    expect(reviewId).toBeTruthy();
    const decisions = potentiallyMissingFields.map((key: string) => ({
      key,
      accept: false,
      reason: "Keep unchanged",
    }));
    const input = { revision, reviewId, query: { ids: roots }, criteria: proposed, decisions };
    const {
      body: { draftCriteria },
    } = await api
      .post(path + "/lineage/review")
      .send(input)
      .expect(200);
    const reload = async () =>
      (
        await request(createApp(s))
          .get(conversations + "/" + c.id)
          .expect(200)
      ).body.messages[1];
    expect(await reload()).toMatchObject({
      criteria: proposed,
      policyReview: { reviewId, decisions, draftCriteria },
    });
    const confirm = { revision, reviewId, criteria: draftCriteria, confirmed: true };
    await api
      .post(path + "/criteria")
      .send({ ...confirm, revision: "old" })
      .expect(409);
    await api
      .post(path + "/criteria")
      .send({ ...confirm, criteria: preserve })
      .expect(400);
    const receipt = (
      await api
        .post(path + "/criteria")
        .send(confirm)
        .expect(200)
    ).body;
    expect((await reload()).policyReview.criteriaId).toEqual(receipt.criteriaId);
    await api
      .post(path + "/lineage/review")
      .send(input)
      .expect(409);
    const { criteriaId } = (
      await api
        .post(path + "/criteria")
        .send({ revision, confirmed: true, criteria: proposed })
        .expect(200)
    ).body;
    const p = (await send("/edit change", { filePath: file, criteriaId }).expect(200)).body
      .proposal;
    expect(p.criteria).toEqual(criteria);
    await send("/fix it", { criteriaId, proposalId: p.id }).expect(400);
    expect(() =>
      draft(s, c.id, { revision, instruction: "again" }, p.criteria, output(e), p, true),
    ).toThrow("Repeated");
    await api
      .post(path + "/criteria")
      .send({
        revision,
        confirmed: true,
        criteria: { ...criteria, rules: [{ ...rule, field: "UNKNOWN" }] },
      })
      .expect(400);
    const bug = {
      ...criteria,
      intent: {
        ...criteria.intent,
        kind: "bug_fix",
        erroneous: "below threshold",
        corrected: "apply threshold",
      },
    };
    expect(checked(s, bug)).toEqual(bug);
  });
  it("separates cached answers by workspace revision", async () => {
    const fake = new FakeProvider([{ text: "first" }, { text: "second" }]);
    const { s, c, revision } = await setup(fake);
    const { respond } = await import("../src/ai/assistant.js");
    const call = (id: string) =>
      respond(
        s,
        { ...c, revision: id },
        { revision: id, provider: "fake", instruction: "How is tax calculated?" },
        new AbortController().signal,
        () => {},
      );
    expect((await call(revision)).meta?.cached).toBe(false);
    expect((await call(revision)).meta?.cached).toBe(true);
    expect((await call("changed")).text).toBe("second");
  });
  it("streams, enforces consent and bounds history", async () => {
    const fake = new FakeProvider([{ text: "Hello" }]);
    const { api, send, url, revision } = await setup(fake);
    await send("Question", { provider: null }).expect(400);
    await send("Question", { provider: "wrong" }).expect(403);
    const r = await api
      .post(url + "/messages/stream")
      .send({ instruction: "Explain tax", provider: "fake", revision })
      .expect(200);
    expect(r.text).toContain("event: token");
    expect(r.text).toContain("event: completed");
    for (let i = 0; i < 9; i++) await send("/impact TAX-SLAB").expect(200);
    const c = (await api.get(url)).body;
    expect(c.summary).toContain("Explain tax");
    expect(c.messages).toHaveLength(16);
  });
  it("cancels without a partial turn", async () => {
    const fake = new FakeProvider([]);
    let ready!: () => void;
    const started = new Promise<void>((r) => {
      ready = r;
    });
    fake.streamText = async (_model: string, req: ChatRequest) => {
      ready();
      return new Promise((_, reject) =>
        req.signal!.addEventListener("abort", () => reject(new Error("stop"))),
      );
    };
    const { api, url, send } = await setup(fake);
    const pending = send("Explain tax").then((r) => r);
    await started;
    await api.post(url + "/cancel").expect(204);
    expect((await pending).body.code).toBe("cancelled");
    expect((await api.get(url)).body.messages).toEqual([]);
  });
  it("leaves impact available offline and detects stale requests", async () => {
    const { send, s } = await setup(null);
    await send("How is tax computed?").expect(503);
    await send("/impact TAX-SLAB").expect(200);
    await send("/edit x", { filePath: file, selection: { ...selection, endColumn: 300 } }).expect(
      400,
    );
    await send("/impact tax", { revision: "old" }).expect(409);
    s.manager.writeWorkingFile(s.repo.workspace, file, "changed");
    await send("/impact tax").expect(409);
  });
  it("edits and revises a selected line without applying", async () => {
    const first = edit(file, 55, at55, at55.replace("> 7", "> 8"));
    const fake = new FakeProvider([
      { text: JSON.stringify(output(first)) },
      { text: JSON.stringify(output({ ...first, replacement: at55.replace("> 7", "> 9") })) },
    ]);
    const { send, api, revision, s } = await setup(fake);
    const p = (await send("/refactor loop", { filePath: file, selection }).expect(200)).body
      .proposal;
    expect(p.criteria.intent.kind).toBe("structural_refactor");
    expect(p.diff).toContain("> 8");
    const q = (await send("Revise it", { proposalId: p.id }).expect(200)).body.proposal;
    expect(q.parentId).toBe(p.id);
    const restored = request(createApp(s));
    const history = (await restored.get(conversations + "/" + q.conversationId).expect(200)).body;
    expect(history.pendingProposalIds).toEqual([q.id]);
    expect(history.messages.at(-1).proposal).toMatchObject({
      id: q.id,
      status: "pending",
      diff: q.diff,
    });
    expect(history.messages[1].proposal).toBeUndefined();
    expect((await restored.get(path + "/proposals/" + q.id).expect(200)).body.diff).toEqual(q.diff);
    expect((await api.get(path + "/proposals/" + p.id)).body.status).toBe("superseded");
    await api
      .post(path + "/proposals/" + q.id + "/reject")
      .send({ revision })
      .expect(200);
    expect(s.manager.changedFiles(s.repo.workspace)).toEqual({});
  });
  it("aligns longer and shorter field renames before diffing and refuses overflow", async () => {
    const { s, c, revision } = await setup(null);
    const original = "       01  WS-PORTION              PIC 9(9)V99.";
    const rename = (name: string) =>
      draft(
        s,
        c.id,
        { instruction: "rename", revision, filePath: file },
        preserve,
        output(edit(file, 36, original, original.replace("WS-PORTION", name))),
      );
    for (const name of ["WS-SLAB-PORTION", "WS-P"]) {
      const p = rename(name);
      const line = p.edits[0]!.replacement;
      expect(line.indexOf("PIC")).toBe(35);
      expect(line).toContain(name);
      expect(p.diff).toContain("+" + line);
    }
    expect(() => rename("WS-VERY-LONG-SLAB-PORTION")).toThrow("no space before PIC");
  });
  it("rejects candidate-relative revision anchors without superseding the parent", async () => {
    const first = edit(file, 55, at55, at55.replace("> 7", "> 8"));
    const bad = {
      ...first,
      originalText: first.replacement,
      replacement: at55.replace("> 7", "> 9"),
    };
    const fake = new FakeProvider([first, bad].map((e) => ({ text: JSON.stringify(output(e)) })));
    const { send, api } = await setup(fake);
    const p = (await send("/refactor loop", { filePath: file, selection }).expect(200)).body
      .proposal;
    const r = await send("Revise it", { proposalId: p.id }).expect(422);
    expect(r.body.code).toBe("invalid_output");
    expect(r.body.error).toContain("baseline originalText");
    const prompt = JSON.stringify(fake.calls.at(-1)?.req.messages);
    expect(prompt).toContain("baselineAnchors");
    expect(prompt).toContain("candidateReplacements");
    expect((await api.get(path + "/proposals/" + p.id)).body.status).toBe("pending");
  });
  it("handles scoped multi-file generation and rejects invalid paths and anchors", async () => {
    const { s, c, revision } = await setup(null);
    const f = "copybooks/NEW.cpy";
    const m = { instruction: "change", revision, scope: [file], newFiles: [f] };
    const e = edit(file, 55, at55, at55.replace("> 7", "> 8"));
    const build = (o: unknown, extra = {}) => draft(s, c.id, { ...m, ...extra }, preserve, o);
    const p = build(output(e, edit(f, 1, "", "       01  NEW-FIELD PIC X.", 0)));
    expect(Object.keys(p.changes)).toHaveLength(2);
    expect(p.changes[f]).toMatch(/^       01/);
    expect(() => build(output({ ...e, originalText: "bad" }))).toThrow();
    expect(() => build(output(e), { scope: [] })).toThrow();
    expect(() => build(output(e), { newFiles: ["../NEW.cbl"] })).toThrow();
    expect(() => build(output(e), { newFiles: [file] })).toThrow();
    expect(() =>
      build(output(e), {
        filePath: file,
        selection: { ...selection, startLine: 56, endLine: 56, endColumn: 2 },
      }),
    ).toThrow();
  });
  it("supports independent copybooks and programs", async () => {
    const { s, c, revision } = await setup(null);
    const f = "src/STOCK.cbl";
    const lines = [
      "IDENTIFICATION DIVISION.",
      "PROGRAM-ID. STOCK.",
      "DATA DIVISION.",
      "WORKING-STORAGE SECTION.",
      "COPY QTY.",
      "PROCEDURE DIVISION.",
      "CHECK-STOCK.",
      "    DISPLAY STOCK-QTY.",
      "    STOP RUN.",
    ].map((x) => "       " + x);
    s.repo.analysis = analyzeRepo({
      [f]: lines.join("\n"),
      "copybooks/QTY.cpy": "       01 STOCK-QTY PIC 99.",
    });
    s.repo.search = new RepoSearch(s.repo.analysis);
    const m = {
      instruction: "explain STOCK-QTY",
      revision,
      filePath: f,
      selection: { startLine: 8, endLine: 8, startColumn: 1, endColumn: 10 },
    };
    const context = retrieve(s.repo, c, m, "explain", 1000);
    expect(context.info.refs.join()).toContain("QTY.cpy");
    expect(context.info.refs.join()).not.toContain("TAX");
    expect(
      draft(
        s,
        c.id,
        m,
        preserve,
        output(edit(f, 8, lines[7]!, "           DISPLAY STOCK-QTY WITH NO ADVANCING.")),
      ).diff,
    ).toContain("ADVANCING");
  });
  it("validates bug fixes, routing and confirmed criteria", async () => {
    const { s, api, revision } = await setup(null);
    expect(route({ instruction: "Plan a change", revision })).toBe("plan");
    expect(route({ instruction: "Generate a program", revision })).toBe("generate");
    expect(() =>
      checked(s, {
        ...preserve,
        intent: {
          kind: "bug_fix",
          description: "repair",
          erroneous: "a",
          corrected: "b",
          scope: [],
          expectChange: [],
        },
      }),
    ).toThrow();
    await api
      .post(path + "/criteria")
      .send({ revision, confirmed: false, criteria: preserve })
      .expect(400);
    await api
      .post(path + "/criteria")
      .send({ revision, confirmed: true, criteria: preserve })
      .expect(200);
  });
  it.skipIf(!hasCobc())(
    "repairs a failed regression with immutable criteria",
    async () => {
      const bad = edit(file, 55, at55, at55.replace("> 7", "> 6"));
      const fixed = {
        ...bad,
        replacement:
          "               VARYING SLAB-IX FROM 1 BY 1\n               UNTIL SLAB-IX > TAX-SLAB-COUNT",
      };
      const fake = new FakeProvider([bad, fixed].map((e) => ({ text: JSON.stringify(output(e)) })));
      const { api, revision, send, s } = await setup(fake);
      const p = (await send("/edit bound", { filePath: file, selection }).expect(200)).body
        .proposal;
      const validate = (id: string) =>
        api
          .post(path + "/proposals/" + id + "/validate")
          .send({ revision })
          .expect(200);
      expect((await validate(p.id)).body.regression).toBe("failed");
      s.cfg.AI_MAX_REPAIRS = 0;
      await send("/fix bound", { proposalId: p.id }).expect(400);
      s.cfg.AI_MAX_REPAIRS = 2;
      const q = (await send("/fix bound", { proposalId: p.id }).expect(200)).body.proposal;
      expect(q.criteria).toEqual(p.criteria);
      expect(fake.calls[1]?.req.messages[1]?.content).toContain("unexpected");
      const proof = (await validate(q.id)).body;
      expect(proof.verdict).toBe("pass");
      const accept = path + "/proposals/" + q.id + "/accept";
      await api.post(accept).send({ revision, confirmed: true, runId: "stale" }).expect(409);
      await api
        .post(accept)
        .send({ revision, confirmed: true, runId: proof.result.runId })
        .expect(200);
      await send("/impact tax").expect(409);
    },
    60000,
  );
});
