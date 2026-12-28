/** An answer that the service could not read: what the next try sends, and which model gets it. */
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import type { Answer } from "../src/ai/assistant.js";
import { REPO_ROOT } from "../src/config.js";
import { createApp, createServices, ProviderError } from "../src/index.js";
import { FakeProvider, type Step } from "./fake-provider.js";
import { testEnv } from "./helpers.js";

const file = "src/WITHDRAW.cbl";
const unreadable = (): Step => ({ error: new ProviderError("unreadable", "x", 400) });
const answered: Step = { text: "It rejects the withdrawal." };

/** Payroll is larger than one prompt. Banking fits whole. */
const projects = { banking: "examples/banking-system", payroll: "demo-repo" };
async function setup(given: string[] | { models: string[]; id: "payroll" }, ...steps: Step[]) {
  const { models, id: workspaceId } = Array.isArray(given)
    ? { models: given, id: "banking" as const }
    : given;
  const fake = new FakeProvider([{ text: "Earlier answer." }, ...steps]);
  const cfg = {
    ...testEnv().cfg,
    DEMO_REPO: join(REPO_ROOT, projects[workspaceId]),
    LLM_TPM_BUDGET: 100_000,
    LLM_MODELS: models,
    LLM_CACHE: "off" as const,
  };
  const s = createServices(cfg, { workspaceId, provider: fake });
  const api = request(createApp(s));
  const { revision } = (await api.get("/api/ai/v1/status").expect(200)).body as {
    revision: string;
  };
  const root = `/api/ai/v1/workspaces/${workspaceId}/conversations`;
  const { id } = (await api.post(root).send({ revision })).body as { id: string };
  const filePath = workspaceId === "payroll" ? "src/TAXCALC.cbl" : file;
  const send = async (instruction: string, extra: object = {}) => {
    const r = await api
      .post(`${root}/${id}/messages`)
      .send({ revision, provider: "fake", instruction, filePath, ...extra });
    return r.body as Answer & { code?: string; error?: string };
  };
  await send("/explain the earlier question");
  fake.calls.length = 0;
  /** The history and the source text that each request carried. */
  const sent = () =>
    fake.calls.map(({ model, req }) => {
      const [data, source] = req.messages[1]!.content.split("\nSOURCE\n") as [string, string];
      return { model, history: data.includes("earlier question"), source };
    });
  return { send, sent };
}

const line = '           MOVE "REJECT" TO LS-STATUS';
const edit: Step = {
  text: JSON.stringify({
    summary: "Uses another code.",
    warnings: [],
    assumptions: [],
    edits: [
      {
        file,
        startLine: 10,
        endLine: 10,
        originalText: line,
        replacement: line.replace("REJECT", "DENIED"),
        explanation: "Code",
      },
    ],
  }),
};

describe("after an answer that the service could not read", () => {
  it("asks the same model again, without the chat and with less source", async () => {
    const t = await setup({ models: ["a", "b"], id: "payroll" }, unreadable(), answered);
    const a = await t.send("/explain this");
    expect(a.text).toBe("It rejects the withdrawal.");
    const [first, second] = t.sent();
    expect([first!.model, second!.model]).toEqual(["a", "a"]);
    expect([first!.history, second!.history]).toEqual([true, false]);
    expect(second!.source.length).toBeLessThan(first!.source.length);
    expect(second!.source).toContain("TAXCALC.cbl");
    // The answer names what the second request held, not the first.
    expect(a.context!.refs).toHaveLength(second!.source.match(/^S\d+ \[/gm)!.length);
  });
  it("keeps all the source of an edit, which must quote it exactly", async () => {
    const t = await setup(["a"], unreadable(), edit);
    const a = await t.send("/edit Use another code", { expectation: "none" });
    expect(a.proposal!.changes[file]).toContain("DENIED");
    const [first, second] = t.sent();
    expect(second!.history).toBe(false);
    expect(second!.source).toBe(first!.source);
  });
  it("then asks another model, and reports the failure when that does not help", async () => {
    const helped = await setup(["a", "b"], unreadable(), unreadable(), answered);
    expect((await helped.send("/explain this")).text).toBe("It rejects the withdrawal.");
    expect(helped.sent().map((c) => c.model)).toEqual(["a", "a", "b"]);

    const failed = await setup(["a", "b"], unreadable(), unreadable(), unreadable());
    expect((await failed.send("/explain this")).code).toBe("unreadable");
    expect(failed.sent()).toHaveLength(3);
  });
  it("keeps the reason when a limit stops the next try", async () => {
    const limit: Step = { error: new ProviderError("rate_limit", "x", 429, 300_000) };
    const t = await setup(["a"], unreadable(), limit);
    const a = await t.send("/explain this");
    expect(a.code).toBe("unreadable");
    expect(a.error).toContain("The limit left no room for another try. Try again in 5 minutes.");
  });
  it("still leaves a rule card to fill in", async () => {
    const t = await setup(["a"], unreadable(), unreadable());
    const a = await t.send("/edit Reject all withdrawals", { expectation: "ask" });
    expect(a.ruleDraft).toMatchObject({ expects: "unclear" });
    expect(a.ruleDraft!.note).toContain("Its answer could not be read. Fill it in");
    expect(t.sent().map((c) => c.history)).toEqual([true, false]);
  });
});
