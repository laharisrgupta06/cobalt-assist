/** Typed `/fix`: what it does for saved code that compiles, saved code that does not, and an AI change. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { REPO_ROOT } from "../src/config.js";
import { RunnerError, Sandbox } from "../src/cobc/docker.js";
import type { CompileResult } from "../src/cobc/runner.js";
import { projectApp } from "../src/workspace/projects.js";
import { FakeProvider, type Step } from "./fake-provider.js";
import { testEnv } from "./helpers.js";

const image = process.env.COBALT_TEST_IMAGE;
const F = "src/WITHDRAW.cbl";
const source = readFileSync(join(REPO_ROOT, "examples/banking-system", F), "utf8").replace(
  /\r\n/g,
  "\n",
);
const good = "               SUBTRACT TX-AMT FROM ACCT-BAL";
const typo = "               SUBTRAC TX-AMT FROM ACCT-BAL";
const line = source.split("\n").indexOf(good) + 1;
const broken = source.replace(good, typo);

const reply = (originalText: string, replacement: string, at = line, file = F): Step => ({
  text: JSON.stringify({
    summary: "SUBTRACT was misspelled.",
    warnings: [],
    assumptions: [],
    edits: [{ file, startLine: at, endLine: at, originalText, replacement, explanation: "Typo" }],
  }),
});

async function open(
  steps: Step[],
  runner: string | undefined,
  project = "banking",
  files?: object,
) {
  const fake = new FakeProvider(steps);
  const cfg = {
    ...testEnv().cfg,
    COBALT_RUNNER_IMAGE: runner,
    COBC_PATH: "absent-native-compiler",
    LLM_MODELS: ["a", "b"],
    LLM_TPM_BUDGET: 100_000,
  };
  const api = request(projectApp(cfg, fake));
  if (files) project = (await api.post("/api/projects").send({ files }).expect(201)).body.id;
  const base = "/api/projects/" + project;
  const root = base + "/ai/v1/workspaces/" + project;
  const revision = async () => (await api.get(base + "/ai/v1/status")).body.revision as string;
  let chat: string | undefined, of: string | undefined;
  return {
    api,
    fake,
    base,
    root,
    revision,
    save: async (changes: Record<string, string>) =>
      api
        .put(base + "/workspace/files")
        .send({ revision: await revision(), changes })
        .expect(200),
    /** A conversation belongs to one revision, so a save starts a new one. */
    send: async (instruction: string, more: object = {}) => {
      const now = await revision();
      if (of !== now) {
        of = now;
        chat = (
          await api
            .post(root + "/conversations")
            .send({ revision: now })
            .expect(201)
        ).body.id;
      }
      return api
        .post(`${root}/conversations/${chat}/messages`)
        .send({ revision: now, provider: "fake", instruction, ...more });
    },
    validate: async (id: string) =>
      (
        await api
          .post(`${root}/proposals/${id}/validate`)
          .send({ revision: await revision() })
          .expect(200)
      ).body,
    prompt: (call = 0) => fake.calls[call]!.req.messages.map((x) => x.content).join("\n"),
  };
}

const result = (executable: string, error?: Partial<CompileResult["diagnostics"][number]>) =>
  ({
    ok: !error,
    diagnostics: error ? [{ severity: "error", message: "syntax error", ...error }] : [],
    command: [],
    durationMs: 1,
    stdout: "",
    stderr: "",
    timedOut: false,
    exitCode: error ? 1 : 0,
    executable,
  }) as CompileResult;

describe("with a scripted compiler", () => {
  const FAKE_IMAGE = "sha256:" + "a".repeat(64);
  let build: MockInstance<Sandbox["build"]>;
  beforeEach(() => {
    vi.spyOn(Sandbox.prototype, "open").mockResolvedValue();
    vi.spyOn(Sandbox.prototype, "close").mockResolvedValue();
    build = vi
      .spyOn(Sandbox.prototype, "build")
      .mockImplementation(async (_, files) => [
        files[F]!.includes(typo)
          ? result("bank", { file: F, line: line + 1, message: "unexpected Identifier" })
          : result("bank"),
      ]);
  });
  afterEach(() => vi.restoreAllMocks());

  it("asks for the problem when the saved code compiles", async () => {
    const w = await open([], FAKE_IMAGE);
    const r = await w.send("/fix", { filePath: F });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "needs_input" });
    expect(r.body.error).toMatch(/^No compile errors found\. Describe what's wrong/);
    expect(w.fake.calls).toHaveLength(0);
  });

  it("handles a described problem as a change, and asks for its rule first", async () => {
    const card = {
      expects: "nothing",
      clarification: "",
      description: "No result changes",
      conditions: [],
      affected: [],
      checks: [],
      examples: [],
    };
    const w = await open([{ text: JSON.stringify(card) }], FAKE_IMAGE);
    const { body } = await w.send("/fix The status is wrong", { filePath: F, expectation: "ask" });
    expect(body.action).toBe("edit");
    expect(body.ruleDraft).toMatchObject({
      expects: "nothing",
      // Sent once the rule is settled. It must not look for compile errors again.
      request: { instruction: "/edit The status is wrong", filePath: F },
    });
    expect(body.warnings[0]).toBe("No compile errors found. This is handled as a change.");
  });

  it("sends the compiler's errors and the changed lines, and only opens the files at fault", async () => {
    const w = await open([reply(typo, good)], FAKE_IMAGE);
    await w.save({ [F]: broken });
    const { status, body } = await w.send("/fix", { filePath: "src/PROCESS.cbl" });
    expect(status, body.error).toBe(200);
    expect(body).toMatchObject({
      action: "repair",
      proposal: { fixesSaved: true, compiled: "ok", scope: [F], expectation: "none", repairs: 0 },
    });
    expect(body.proposal.changes[F].replace(/\r\n/g, "\n")).toBe(source);
    const prompt = w.prompt();
    expect(prompt).toContain(`${F}:${line + 1}: unexpected Identifier`);
    expect(prompt).toContain("-" + good);
    expect(prompt).toContain("+" + typo);
    expect(prompt).toContain("Correct only what stops the code from compiling");
    expect(prompt).not.toContain("The candidate was compiled and run");
    // Every program is compiled, to find each error.
    expect(build.mock.calls.some((c) => c[5] === true)).toBe(true);
  });

  it("passes on what was typed, and tries again when the repair does not compile", async () => {
    const w = await open([reply(typo, typo + " END-IF"), reply(typo, good)], FAKE_IMAGE);
    await w.save({ [F]: broken });
    const { body } = await w.send("/fix I changed the subtraction");
    expect(w.prompt()).toContain('"instruction":"I changed the subtraction"');
    expect(w.prompt(1)).toContain("Does not compile: " + F);
    expect(body.proposal).toMatchObject({ compiled: "ok" });
  });

  it("shows the lines around the error in a long program", async () => {
    const file = "src/PAYROLL.cbl";
    const text = readFileSync(join(REPO_ROOT, "demo-repo", file), "utf8").replace(/\r\n/g, "\n");
    const gross = "           COMPUTE WS-GROSS-ANN = WS-GROSS-MON * 12.";
    const at = text.split("\n").indexOf(gross) + 1;
    expect(at).toBeGreaterThan(40);
    build.mockImplementation(async (_, files) => [
      files[file]!.includes("COMPUT ")
        ? result("payroll", { file, line: at + 1, message: "unexpected COMPUT" })
        : result("payroll"),
    ]);
    const wrong = gross.replace("COMPUTE", "COMPUT");
    const w = await open([reply(wrong, gross, at, file)], FAKE_IMAGE, "payroll");
    await w.save({ [file]: text.replace(gross, wrong) });
    const { status, body } = await w.send("/fix");
    expect(status, body.error).toBe(200);
    expect(w.prompt()).toContain(at + "|" + wrong);
    expect(body.proposal).toMatchObject({ compiled: "ok", scope: [file] });
  });

  it("compares with the last save that compiled, not with the original", async () => {
    const better = source.replace("TX-AMT > ZERO", "TX-AMT > 0");
    const w = await open([reply(typo, good)], FAKE_IMAGE);
    await w.save({ [F]: better });
    await w.save({ [F]: better.replace(good, typo) });
    await w.save({ [F]: better.replace(good, typo).replace("GOBACK.", "GOBACK .") });
    await w.send("/fix");
    const sent = w.prompt();
    expect(sent).toContain("-" + good);
    expect(sent).not.toContain("-           IF TX-AMT > ZERO");
  });

  it("wants an AI change validated before it repairs it", async () => {
    const w = await open(
      [reply(good, good.replace("SUBTRACT TX-AMT", "SUBTRACT  TX-AMT"))],
      FAKE_IMAGE,
    );
    const p = (await w.send("/edit Space it out", { filePath: F })).body.proposal;
    const r = await w.send("/fix it", { proposalId: p.id });
    expect(r.body).toMatchObject({ code: "needs_input" });
    expect(r.body.error).toContain("Validate this change first");
  });

  it("goes on without the compiler when there is a problem to work on", async () => {
    build.mockRejectedValue(new RunnerError("runner_error", "offline"));
    const w = await open([reply(good, good + " ")], FAKE_IMAGE);
    const none = await w.send("/fix", { filePath: F });
    expect(none.body.error).toContain(
      "The saved code was not compiled: the isolated runner did not answer. Describe what's wrong",
    );
    const off = await open([], undefined);
    expect((await off.send("/fix")).body.error).toContain("the isolated runner is not set up.");
    expect((await off.send("/fix The total is wrong")).body.error).toContain("Open a file first");
  });
});

describe("on an imported project, which has no test results", () => {
  const code = (display: string) =>
    [
      "       IDENTIFICATION DIVISION.",
      "       PROGRAM-ID. HELLO.",
      "       PROCEDURE DIVISION.",
      "           " + display,
      "           STOP RUN.",
      "",
    ].join("\n");
  const say = 'DISPLAY "Hello".';
  const pad = "           ";
  beforeEach(() => {
    vi.spyOn(Sandbox.prototype, "open").mockResolvedValue();
    vi.spyOn(Sandbox.prototype, "close").mockResolvedValue();
    let sent: Record<string, string> = {};
    vi.spyOn(Sandbox.prototype, "send").mockImplementation(async (files) => void (sent = files));
    vi.spyOn(Sandbox.prototype, "compile").mockImplementation(async (name) =>
      Object.values(sent).join().includes("DISPLAI")
        ? result(name, { file: Object.keys(sent)[0], line: 4, message: "unexpected DISPLAI" })
        : result(name),
    );
  });
  afterEach(() => vi.restoreAllMocks());
  const start = (steps: Step[], display = say) =>
    open(steps, "sha256:" + "a".repeat(64), "", { "HELLO.COB": code(display) });
  const answer = (from: string, to: string) => reply(pad + from, pad + to, 4, "HELLO.COB");

  it("repairs code that never compiled", async () => {
    const w = await start([answer('DISPLAI "Hello".', say)], 'DISPLAI "Hello".');
    const { body } = await w.send("/fix");
    expect(body.proposal).toMatchObject({ compiled: "ok", scope: ["HELLO.COB"] });
    expect(w.prompt()).toContain("HELLO.COB:4: unexpected DISPLAI");
    expect(w.prompt()).not.toContain('"savedChanges"');
  });

  it("repairs an AI change that does not compile, from the compiler's error", async () => {
    const bad = answer(say, 'DISPLAI "Bye".');
    const w = await start([bad, answer(say, 'DISPLAI  "Bye".'), answer(say, 'DISPLAY "Bye".')]);
    const p = (await w.send("/edit Say goodbye", { filePath: "HELLO.COB" })).body.proposal;
    expect(p).toMatchObject({ compiled: "failed" });
    const { body } = await w.send("/fix", { proposalId: p.id });
    expect(body.proposal).toMatchObject({ compiled: "ok", parentId: p.id, repairs: 1 });
    expect(w.prompt(2)).toContain('"in":"candidateReplacements"');
  });

  it("asks what is wrong with a change that compiles, and then revises it", async () => {
    const w = await start([answer(say, 'DISPLAY "Bye".'), answer(say, 'DISPLAY "Good bye".')]);
    const p = (await w.send("/edit Say goodbye", { filePath: "HELLO.COB" })).body.proposal;
    const none = await w.send("/fix", { proposalId: p.id });
    expect(none.body.error).toContain("no results to compare it with. Describe what's wrong");
    const { body } = await w.send("/fix Two words, please", { proposalId: p.id });
    expect(body).toMatchObject({ action: "revise", proposal: { parentId: p.id, repairs: 0 } });
  });
});

describe.skipIf(!image)("with the real compiler", () => {
  it("brings back the results of the last code that compiled, and can be accepted", async () => {
    const rule = [
      '               IF ACCT-KIND = "S" AND ACCT-BAL - TX-AMT < 1000.00',
      "                   GOBACK",
      "               END-IF",
    ].join("\n");
    const accepted = source.replace(good, rule + "\n" + good);
    const at = accepted.split("\n").indexOf(good) + 1;
    const w = await open([reply(typo, good, at)], image);
    await w.save({ [F]: accepted });
    await w.save({ [F]: accepted.replace(good, typo) });
    const { status, body } = await w.send("/fix");
    expect(status, body.error).toBe(200);
    expect(body.proposal).toMatchObject({ compiled: "ok", fixesSaved: true });
    expect(w.prompt()).toMatch(/src\/WITHDRAW\.cbl:\d+: /);
    const run = await w.validate(body.proposal.id);
    expect(run).toMatchObject({
      verdict: "pass",
      result: {
        comparedWith: "earlier",
        changedFiles: [F],
        characterization: { counts: { total: 10, unchanged: 10 } },
      },
    });
    await w.api
      .post(`${w.root}/proposals/${body.proposal.id}/accept`)
      .send({ revision: await w.revision(), runId: run.result.runId, confirmed: true })
      .expect(200);
    const fixed = await w.api.get(w.base + "/files/content").query({ path: F, side: "working" });
    expect(fixed.body.content.replace(/\r\n/g, "\n")).toBe(accepted);
  }, 120_000);

  it("compares with the original project when no earlier save compiled", async () => {
    const w = await open([reply(typo, good)], image);
    await w.save({ [F]: broken });
    const { body } = await w.send("/fix");
    const run = await w.validate(body.proposal.id);
    expect(run).toMatchObject({ verdict: "pass", result: { comparedWith: "original" } });
  }, 120_000);
});
