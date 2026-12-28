/** Typed commands: none is spent half finished. */
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import type { Answer } from "../src/ai/assistant.js";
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
