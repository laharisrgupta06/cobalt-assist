/** Typed commands: /generate asks for a file name, /policy settles a rule only, and none is spent half finished. */
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import type { Answer } from "../src/ai/assistant.js";
import { suggestName } from "../src/ai/commands.js";
import { fields, inputFields } from "../src/ai/constrained.js";
import { REPO_ROOT } from "../src/config.js";
import { createApp, createServices } from "../src/index.js";
import { FakeProvider, type Step } from "./fake-provider.js";
import { testEnv } from "./helpers.js";

const F = "src/WITHDRAW.cbl";
async function setup(...steps: Step[]) {
  const fake = new FakeProvider(steps);
  const cfg = {
    ...testEnv().cfg,
    DEMO_REPO: join(REPO_ROOT, "examples/banking-system"),
    LLM_TPM_BUDGET: 100_000,
    LLM_MODELS: ["a"],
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
  const send = async (instruction: string, extra: object = {}) =>
    (
      await api
        .post(`${root}/conversations/${id}/messages`)
        .send({ revision, provider: "fake", instruction, expectation: "ask", ...extra })
    ).body as Answer & { code?: string; error?: string };
  const saved = async () =>
    ((await api.get(`${root}/conversations/${id}`)).body as { messages: Answer[] }).messages;
  return { api, fake, revision, root, s, saved, send };
}

describe("a command that says too little", () => {
  it.each([
    ["/edit", { filePath: F }, "Say what to change"],
    ["/edit @src/WITHDRAW.cbl", { scope: [F] }, "Say what to change"],
    ["/generate", { filePath: F }, "Describe the new code"],
    ["/generate @copybooks/FEES.cpy", { newFiles: ["copybooks/FEES.cpy"] }, "Describe the new"],
    ["/policy", { filePath: F }, "Describe the rule"],
    ["/explain", {}, "such as /explain @src/NAME.cbl"],
    ["/test", {}, "such as /test @src/NAME.cbl"],
    ["/impact", {}, "such as /impact @src/NAME.cbl"],
    ["/refactor", {}, "such as /refactor @src/NAME.cbl"],
  ])("%s says what to add, and asks no AI", async (text, extra, says) => {
    const t = await setup();
    const r = await t.send(text, extra);
    expect(r.code).toBe("needs_input");
    expect(r.error).toContain(says);
    expect(t.fake.calls).toHaveLength(0);
  });

  it("says when nothing in the code matches", async () => {
    const t = await setup();
    expect((await t.send("/impact zebras")).text).toContain("Nothing in the code matches this.");
    expect((await t.send("/test zebras")).text).toContain("No matching source was retrieved.");
    expect((await t.send("/impact", { filePath: F })).text).toContain("Affected programs");
    expect(t.fake.calls).toHaveLength(0);
  });
});

describe("/generate", () => {
  it("asks for a name before any code, and keeps the question with the conversation", async () => {
    const t = await setup();
    const text = "/generate A copybook with the withdrawal fees";
    const a = await t.send(text, { filePath: F });
    expect(a).toMatchObject({
      action: "generate",
      newFile: {
        suggested: "copybooks/WITHDRAW.cpy",
        request: { instruction: text, filePath: F },
      },
    });
    expect(a.proposal).toBeUndefined();
    expect(t.fake.calls).toHaveLength(0);
    expect((await t.saved()).at(-1)!.newFile).toEqual(a.newFile);
  });

  it("writes the file once it has a name", async () => {
    const file = "copybooks/FEES.cpy";
    const t = await setup({
      text: JSON.stringify({
        summary: "Fees",
        warnings: [],
        assumptions: [],
        edits: [
          {
            file,
            startLine: 1,
            endLine: 0,
            originalText: "",
            replacement: "       01  FEE-AMOUNT PIC 9(3)V99 VALUE 5.00.",
            explanation: "Fee",
          },
        ],
      }),
    });
    const { newFile } = await t.send("/generate A copybook with fees");
    const { proposal } = await t.send(newFile!.request.instruction, { newFiles: [file] });
    expect(proposal).toMatchObject({ newFiles: [file], changes: { [file]: expect.any(String) } });
  });

  it("does not ask when a message names an existing file, or has no command and a file is open", async () => {
    const change: Step = {
      text: JSON.stringify({
        summary: "Note",
        warnings: [],
        assumptions: [],
        edits: [
          {
            file: F,
            startLine: 9,
            endLine: 8,
            originalText: "",
            replacement: "      * NOTE",
            explanation: "Note",
          },
        ],
      }),
    };
    const t = await setup(change, change);
    const named = await t.send("/generate a note in @" + F, { scope: [F] });
    expect(named.proposal?.scope).toEqual([F]);
    const open = await t.send("Write a comment above the paragraph", { filePath: F });
    expect(open.proposal?.scope).toEqual([F]);
    expect((await t.send("Generate a program that prints totals")).newFile).toBeDefined();
  });

  it("suggests a free name in the right folder", async () => {
    const { s } = await setup();
    const name = (text: string) => suggestName("/generate " + text, s);
    expect(name("a fee constant copybook")).toBe("copybooks/FEE.cpy");
    expect(name("a program that prints totals")).toBe("src/TOTALS.cbl");
    expect(name("a program that uses the ACCOUNT copybook")).toBe("src/ACCOUNT.cbl");
    expect(name("a program called month-end")).toBe("src/MONTH-END.cbl");
    expect(name("a program named WITHDRAW")).toBe("src/WITHDRAW2.cbl");
    expect(name("fees in @src/FEES.cpy")).toBe("copybooks/FEES.cpy");
    expect(name("a copybook named AUX")).toBe("copybooks/AUX2.cpy");
    expect(name("a copybook")).toBe("copybooks/NEWBOOK.cpy");
    expect(name("новую программу")).toBe("src/NEWPROG.cbl");
  });
});

describe("/policy", () => {
  const asked = "/policy Reject savings withdrawals that leave less than 1000.00 in ACCT-BAL";
  async function rule() {
    const { s } = await setup();
    const id = (name: string) =>
      [...fields(s), ...inputFields(s)].find((f) => f.field === name)!.id;
    const check = { value: "", measure: "", oldRate: "", newRate: "" };
    return {
      text: JSON.stringify({
        expects: "change",
        clarification: "",
        description: "Savings accounts keep at least 1000.00",
        conditions: [{ field: id("OUT-BAL"), comparison: "<", value: "1000.00" }],
        affected: [id("OUT-STATUS")],
        checks: [{ ...check, output: id("OUT-STATUS"), operation: "equals", value: "REJECT" }],
        examples: [],
      }),
    };
  }

  it("drafts the rule card and the business impact, and writes no code", async () => {
    const t = await setup(await rule());
    const a = await t.send(asked, { filePath: F });
    expect(a).toMatchObject({
      action: "assertions",
      ruleDraft: {
        expects: "rule",
        policy: true,
        // What a later click on "write the change" sends.
        request: { instruction: asked.replace("/policy", "/edit"), filePath: F },
      },
    });
    expect(a.proposal).toBeUndefined();
    expect(a.ruleDraft!.criteria).toEqual(a.criteria);
    expect(a.policyReview).toMatchObject({
      reviewId: expect.any(String),
      status: "review_required",
    });
    expect(t.fake.calls.map((c) => c.schema)).toEqual(["rule"]);
    expect(t.fake.calls[0]!.req.messages.at(-1)!.content).not.toContain("/policy");
    const [question, answer] = await t.saved();
    expect(question!.text).toBe(asked);
    expect(answer!.ruleDraft).toEqual(a.ruleDraft);
  });

  it("needs no COBOL field name: the card comes without the impact check", async () => {
    const t = await setup(await rule());
    const a = await t.send("/policy Refuse unusual zebras", { filePath: F });
    expect(a.ruleDraft).toMatchObject({ expects: "rule", policy: true });
    expect(a.policyReview).toBeUndefined();
    expect(a.criteria).toBeUndefined();
  });

  it("saves the impact review of the drafted rule", async () => {
    const t = await setup(await rule());
    const { policyReview, criteria } = await t.send(asked, { filePath: F });
    const decisions = policyReview!.potentiallyMissingFields.map((key) => ({
      key,
      accept: false,
      reason: "Must not change",
    }));
    const { reviewId, roots } = policyReview!;
    const body = { revision: t.revision, reviewId, query: { ids: roots }, criteria, decisions };
    const { draftCriteria } = (
      await t.api
        .post(t.root + "/lineage/review")
        .send(body)
        .expect(200)
    ).body as { draftCriteria: object };
    await t.api
      .post(t.root + "/criteria")
      .send({ revision: t.revision, reviewId, confirmed: true, criteria: draftCriteria })
      .expect(200);
    expect((await t.saved()).at(-1)!.policyReview?.criteriaId).toBeTruthy();
  });
});
