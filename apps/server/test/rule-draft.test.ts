/** An edit asked for in the chat: the rule comes first, and the code only once the rule is settled. */
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { fields, inputFields } from "../src/ai/constrained.js";
import type { Answer } from "../src/ai/assistant.js";
import { REPO_ROOT } from "../src/config.js";
import { createApp, createServices, ProviderError } from "../src/index.js";
import { FakeProvider, type Step } from "./fake-provider.js";
import { testEnv } from "./helpers.js";

const file = "src/WITHDRAW.cbl";
const asked = "/edit Reject savings withdrawals that leave less than 1000.00";

async function setup(...given: [models: string[], ...steps: Step[]] | Step[]) {
  const [models, steps] = Array.isArray(given[0])
    ? [given[0], given.slice(1) as Step[]]
    : [["a"], given as Step[]];
  const fake = new FakeProvider(steps);
  const cfg = {
    ...testEnv().cfg,
    DEMO_REPO: join(REPO_ROOT, "examples/banking-system"),
    LLM_TPM_BUDGET: 100000,
    LLM_MODELS: models,
  };
  const s = createServices(cfg, { workspaceId: "banking", provider: fake });
  const api = request(createApp(s));
  const { revision } = (await api.get("/api/ai/v1/status").expect(200)).body as {
    revision: string;
  };
  const root = "/api/ai/v1/workspaces/banking";
  const { id } = (await api.post(root + "/conversations").send({ revision })).body as {
    id: string;
  };
  const send = async (instruction: string, extra: object = {}, status = 200) => {
    const r = await api
      .post(`${root}/conversations/${id}/messages`)
      .send({ revision, provider: "fake", instruction, filePath: file, ...extra });
    expect(r.status, r.text.slice(0, 300)).toBe(status);
    return r.body as Answer & { code?: string; error?: string };
  };
  const all = [...fields(s), ...inputFields(s)];
  const field = (name: string) => all.find((f) => f.field === name)!.id;
  return { api, fake, field, id, revision, root, s, send };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const nothing = {
  expects: "nothing",
  clarification: "",
  description: "Rename a paragraph",
  conditions: [],
  affected: [],
  checks: [],
  examples: [],
};
/** Field IDs depend only on the project, so any setup can name them. */
const minimum = (field: Setup["field"]) => ({
  expects: "change",
  clarification: "",
  description: "Reject savings withdrawals that leave less than 1000.00",
  conditions: [
    { field: field("OUT-KIND"), comparison: "=", value: "S" },
    { field: field("TX-KIND"), comparison: "=", value: "W" },
    { field: field("OUT-BAL"), comparison: "<", value: "1000.00" },
  ],
  affected: [field("OUT-STATUS"), field("OUT-BAL")],
  checks: [
    {
      output: field("OUT-STATUS"),
      operation: "equals",
      value: "REJECT",
      measure: "",
      oldRate: "",
      newRate: "",
    },
    {
      output: field("OUT-BAL"),
      operation: "same_as",
      value: "",
      measure: field("ACCT-BAL"),
      oldRate: "",
      newRate: "",
    },
  ],
  examples: ["A withdrawal that leaves 999.00 is rejected"],
});
const field = (await setup()).field;
const rule: Step = { text: JSON.stringify(minimum(field)) };
const code = (text = "100-CHECK-FUNDS."): Step => ({
  text: JSON.stringify({
    summary: "Scripted edit",
    warnings: [],
    assumptions: [],
    edits: [
      {
        file,
        startLine: 9,
        endLine: 8,
        originalText: "",
        replacement: `      * ${text}`,
        explanation: "Scripted",
      },
    ],
  }),
});

describe("asking for the rule first", () => {
  it("returns a rule to confirm and writes no code", async () => {
    const t = await setup(rule);
    const a = await t.send(asked, { expectation: "ask" });
    expect(a.proposal).toBeUndefined();
    expect(a.ruleDraft).toMatchObject({
      expects: "rule",
      criteria: {
        intent: { kind: "business_rule_change", scope: [{}, { dataset: "TRANSACTIONS" }, {}] },
        rules: [{ mode: "text" }, { expression: ["before:ACCOUNTS:ACCT-BAL"] }],
      },
      request: { instruction: asked, filePath: file },
    });
    expect(t.fake.calls.map((c) => c.schema)).toEqual(["rule"]);
    // The card has to come back when the conversation is opened again.
    const saved = (await t.api.get(`${t.root}/conversations/${t.id}`)).body as {
      messages: Answer[];
    };
    expect(saved.messages.at(-1)!.ruleDraft).toEqual(a.ruleDraft);
  });
  it("checks the later edit against the confirmed rule", async () => {
    const t = await setup(rule, code());
    const { ruleDraft } = await t.send(asked, { expectation: "ask" });
    const { criteriaId } = (
      await t.api
        .post(t.root + "/criteria")
        .send({ revision: t.revision, confirmed: true, criteria: ruleDraft!.criteria })
        .expect(200)
    ).body as { criteriaId: string };
    // "ask" is ignored once a rule is confirmed.
    const { proposal } = await t.send(asked, { expectation: "ask", criteriaId });
    expect(proposal).toMatchObject({ expectation: "rule", criteria: ruleDraft!.criteria });
  });
  it("says so when no result should change", async () => {
    const t = await setup({ text: JSON.stringify(nothing) });
    const a = await t.send("/edit Rename a paragraph", { expectation: "ask" });
    expect(a.ruleDraft).toMatchObject({ expects: "nothing" });
    expect(a.ruleDraft!.criteria).toBeUndefined();
  });
  it("passes on a question", async () => {
    const question = "Does this apply to current accounts too?";
    const t = await setup({ text: JSON.stringify({ ...nothing, clarification: question }) });
    const a = await t.send(asked, { expectation: "ask" });
    expect(a.ruleDraft).toMatchObject({ expects: "unclear", note: question });
  });
  it("does not pass on a question about its own form (seen live)", async () => {
    const question =
      'How can the condition "ACCT-BAL minus TX-AMT < 1000.00" be expressed using only simple field-to-literal comparisons in the allowed schema?';
    const asks: Step = { text: JSON.stringify({ ...nothing, clarification: question }) };
    const t = await setup(["a", "b"], asks, { text: JSON.stringify(minimum(field)) });
    expect((await t.send(asked, { expectation: "ask" })).ruleDraft!.expects).toBe("rule");
    expect(t.fake.calls[1]!.req.messages.at(-1)!.content).toContain("already an F ID");
  });
  it("thinks longer about code for a confirmed rule than about another edit", async () => {
    const t = await setup(
      { text: JSON.stringify(minimum(field)) },
      { error: new ProviderError("auth", "no") },
      { error: new ProviderError("auth", "no") },
    );
    const { criteria } = (await t.send(asked, { expectation: "ask" })).ruleDraft!;
    const saved = await t.api
      .post(t.root + "/criteria")
      .send({ revision: t.revision, confirmed: true, criteria });
    await t.send(asked, { criteriaId: (saved.body as { criteriaId: string }).criteriaId }, 503);
    await t.send(asked, {}, 503);
    const [, ruled, plain] = t.fake.calls.map((c) => c.req);
    expect(ruled!.reasoningEffort).toBe("medium");
    expect(ruled!.messages[0]!.content).toContain("go through scope one by one");
    expect(plain!.reasoningEffort).toBeUndefined();
    expect(plain!.messages[0]!.content).not.toContain("go through scope one by one");
  });
  it.each([
    ["without a check", { checks: [] }],
    ["that asks about our form (seen live)", { clarification: "Which F ID holds the cess?" }],
  ])("offers a card to fill in, in plain words, after a draft %s", async (_, part) => {
    const bad: Step = { text: JSON.stringify({ ...minimum(field), ...part }) };
    const t = await setup(bad, bad, bad, bad);
    const a = await t.send(asked, { expectation: "ask" });
    expect(a.ruleDraft).toMatchObject({ expects: "unclear", request: { instruction: asked } });
    // What the checks told the model stays out of the card.
    expect(a.ruleDraft!.note).toBe(
      "The AI could not draft a rule that can be checked. Fill it in below, or ask again in other words.",
    );
  });
  it("asks again when no sample record meets the rule, and warns if that does not help (seen live)", async () => {
    const good = minimum(field);
    // The opening balance, where the balance after the withdrawal was meant.
    const conditions = good.conditions.map((c) =>
      c.field === field("OUT-BAL") ? { ...c, field: field("ACCT-BAL") } : c,
    );
    const wrong: Step = { text: JSON.stringify({ ...good, conditions }) };
    const right: Step = { text: JSON.stringify(good) };
    const t = await setup(["a", "b"], wrong, right);
    const a = (await t.send(asked, { expectation: "ask" })).ruleDraft!;
    expect(a.note).toBeUndefined();
    expect(a.criteria!.intent).toMatchObject({ scope: [{}, {}, { field: "OUT-BAL" }] });
    expect(t.fake.calls[1]!.req.messages.at(-1)!.content).toContain(
      "No sample record meets ACCT-BAL < 1000.00",
    );
    const twice = await setup(["a", "b"], wrong, wrong);
    const b = (await twice.send(asked, { expectation: "ask" })).ruleDraft!;
    expect(b).toMatchObject({ expects: "rule", note: expect.stringContaining("Check the") });
  });
  it("notes a code that it moved to the right field", async () => {
    const good = minimum(field);
    const conditions = good.conditions.map((c) =>
      c.value === "W" ? { ...c, field: field("OUT-KIND") } : c,
    );
    const t = await setup({ text: JSON.stringify({ ...good, conditions }) });
    const { criteria } = (await t.send(asked, { expectation: "ask" })).ruleDraft!;
    expect(criteria!.intent).toMatchObject({
      scope: [{ field: "OUT-KIND" }, { field: "TX-KIND", value: "W" }, { field: "OUT-BAL" }],
    });
    expect(criteria!.assumptions.join()).toContain('looked for "W" in OUT-KIND');
  });
  it("refuses a rule that ignores the amount in the request (seen live)", async () => {
    const good = minimum(field);
    const all = { ...good, conditions: good.conditions.slice(0, 1) };
    const step: Step = { text: JSON.stringify(all) };
    const t = await setup(["a", "b"], step, step);
    const a = await t.send(asked, { expectation: "ask" });
    expect(a.ruleDraft!.expects).toBe("unclear");
    expect(a.ruleDraft!.criteria).toBeUndefined();
    expect(t.fake.calls[1]!.req.messages.at(-1)!.content).toContain(
      "The instruction names 1000.00",
    );
    // Without an amount in the request there is nothing to miss.
    const plain = await setup(step);
    const b = await plain.send("/edit Reject all savings transactions", { expectation: "ask" });
    expect(b.ruleDraft!.expects).toBe("rule");
  });
  it("reports a provider failure as a failure, not as a card", async () => {
    const t = await setup({ error: new ProviderError("auth", "no") });
    const a = await t.send(asked, { expectation: "ask" }, 503);
    expect(a.code).toBe("bad_key");
  });
  it("checks the request before it spends a call", async () => {
    const t = await setup();
    await t.send(asked, { expectation: "ask", filePath: undefined }, 400);
    await t.send(asked, { expectation: "ask", provider: undefined }, 403);
    expect(t.fake.calls).toEqual([]);
  });
  it("tells the AI what was asked earlier, but not what its code did", async () => {
    const t = await setup(code("SECRET MARKER"), rule);
    await t.send("/edit First request");
    await t.send(asked, { expectation: "ask" });
    const prompt = t.fake.calls[1]!.req.messages.map((m) => m.content).join("\n");
    expect(prompt).toContain("First request");
    expect(prompt).not.toContain("SECRET MARKER");
    expect(prompt).not.toContain("Scripted edit");
  });
});

describe("what a proposal says about its expectation", () => {
  it.each([
    ["nothing", asked, { expectation: "nothing" }],
    ["none", asked, { expectation: "none" }],
    ["nothing", "/refactor Tidy this", { expectation: "ask" }],
    [undefined, asked, {}],
  ])("%s for %s %j", async (expected, text, extra) => {
    const t = await setup(code());
    const { proposal } = await t.send(text, extra);
    expect(proposal!.expectation).toBe(expected);
    expect(proposal!.criteria.rules).toEqual([]);
  });
  it("carries it over to a revision", async () => {
    const t = await setup(code(), code("ANOTHER COMMENT."));
    const { proposal } = await t.send(asked, { expectation: "none" });
    const next = await t.send("Use other words", { action: "revise", proposalId: proposal!.id });
    expect(next.proposal).toMatchObject({ expectation: "none", parentId: proposal!.id });
  });
});
