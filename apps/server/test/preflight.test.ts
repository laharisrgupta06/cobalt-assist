import { afterEach, expect, it, vi } from "vitest";
import request from "supertest";
import { projectApp } from "../src/workspace/projects.js";
import { Sandbox, RunnerError } from "../src/cobc/docker.js";
import { FakeProvider } from "./fake-provider.js";
import { testEnv } from "./helpers.js";

const file = "src/PAYROLL.cbl";
const originalText = "           COMPUTE WS-GROSS-ANN = WS-GROSS-MON * 12.";
const good = "           MULTIPLY 12 BY WS-GROSS-MON GIVING WS-GROSS-ANN.";
const broken = good.slice(0, -1);
const primary = "openai/gpt-oss-120b";
const image = process.env.COBALT_TEST_IMAGE;

async function edit(replacements: string[], runner = "sha256:" + "a".repeat(64)) {
  const provider = new FakeProvider(
    replacements.map((replacement) => ({
      text: JSON.stringify({
        summary: "Multiply",
        warnings: [],
        assumptions: [],
        edits: [
          {
            file,
            startLine: 69,
            endLine: 69,
            originalText,
            replacement,
            explanation: "Refactor",
          },
        ],
      }),
    })),
  );
  const api = request(
    projectApp(
      {
        ...testEnv().cfg,
        LLM_MODELS: [primary],
        LLM_TPM_BUDGET: 100000,
        COBC_PATH: "disabled",
        COBALT_RUNNER_IMAGE: runner,
      },
      provider,
    ),
  );
  const base = "/api/projects/payroll/ai/v1";
  const { revision } = (await api.get(base + "/status")).body;
  const root = base + "/workspaces/payroll/conversations";
  const { id } = (await api.post(root).send({ revision }).expect(201)).body;
  const result = await api.post(root + "/" + id + "/messages").send({
    revision,
    instruction: "/refactor Use MULTIPLY to compute annual gross",
    filePath: file,
    provider: "fake",
  });
  return { provider, result };
}
function sandbox() {
  vi.spyOn(Sandbox.prototype, "open").mockResolvedValue();
  vi.spyOn(Sandbox.prototype, "close").mockResolvedValue();
  return vi.spyOn(Sandbox.prototype, "build").mockImplementation(async (_, files) => {
    const ok = files[file]!.includes(good);
    return [
      {
        ok,
        diagnostics: ok ? [] : [{ severity: "error", file, line: 70, message: "missing period" }],
        command: [],
        durationMs: 1,
        stdout: "",
        stderr: "",
        timedOut: false,
        exitCode: ok ? 0 : 1,
        executable: "payroll",
      },
    ];
  });
}
afterEach(() => vi.restoreAllMocks());
it("retries the missing full stop before displaying the proposal", async () => {
  const build = sandbox();
  const { provider, result } = await edit([broken, good]);
  expect(result.status, result.text.slice(0, 250)).toBe(200);
  expect(build).toHaveBeenCalledTimes(2);
  expect(provider.calls[1]?.req.messages.at(-1)?.content).toContain("missing period");
  expect(result.body.proposal.changes[file]).toContain(good);
  expect(result.body.proposal.repairs).toBe(0);
});
it("retains the last compile failure as an unvalidated draft", async () => {
  sandbox();
  const { result } = await edit([broken, broken.replace("12", "012")]);
  expect(result.body.proposal.warnings[0]).toContain("Does not compile");
  expect(result.body.proposal.changes[file]).toContain("MULTIPLY 012");
  expect(result.body.proposal.validation).toBeUndefined();
  expect(result.body.proposal.status).toBe("pending");
});
it("never sends a denied edit to Docker or returns it for repair", async () => {
  const build = sandbox();
  const denied = '           CALL "SYSTEM".';
  const { result } = await edit([denied, denied]);
  expect(result.status).toBeGreaterThanOrEqual(400);
  expect(build).not.toHaveBeenCalled();
  expect(result.body.proposal).toBeUndefined();
});
it.skipIf(!image)(
  "uses the real isolated compiler to correct a missing paragraph stop",
  async () => {
    const { provider, result } = await edit([broken, good], image);
    expect(result.status, result.text.slice(0, 250)).toBe(200);
    expect(provider.calls[1]?.req.messages.at(-1)?.content).toContain("Does not compile");
    expect(result.body.proposal.changes[file]).toContain(good);
    expect(result.body.proposal.warnings.join(" ")).not.toMatch(/unverified|does not compile/i);
  },
  90000,
);

it("never treats a runner outage as a compiler error", async () => {
  const build = sandbox();
  build.mockRejectedValueOnce(new RunnerError("disabled", "offline"));
  const { result, provider } = await edit([good]);
  expect(result.body.proposal.warnings[0]).toContain("unverified");
  expect(provider.calls).toHaveLength(1);
});
