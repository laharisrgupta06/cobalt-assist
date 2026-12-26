/**
 * Creating, renaming and deleting source files: each is one new revision, the protected original never
 * changes, and files named in cobalt.json stay. Includes files declared by an AI proposal. The answers here
 * come from a scripted provider, never from a model.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "../src/config.js";
import { projectApp } from "../src/workspace/projects.js";
import { FakeProvider } from "./fake-provider.js";
import { testEnv } from "./helpers.js";

const bank = "/api/projects/banking";
const text = "       01  BANK-RULES.\n           05  LIMIT-MIN       PIC 9(5) VALUE 1000.\n";
const source = (file: string) =>
  readFileSync(join(REPO_ROOT, "examples/banking-system", file), "utf8");

async function open(prefix = bank, cfg = testEnv().cfg) {
  const api = request(projectApp(cfg));
  let { revision } = (await api.get(prefix + "/workspace").expect(200)).body;
  const operate = async (operation: unknown, status = 200) => {
    const { body } = await api
      .post(prefix + "/workspace/files/operation")
      .send({ revision, operation })
      .expect((r) => {
        if (r.status !== status) throw new Error(r.status + " " + JSON.stringify(r.body));
      });
    if (status === 200) revision = body.revision;
    return body;
  };
  const files = async () =>
    ((await api.get(prefix + "/files")).body as { path: string }[]).map((f) => f.path);
  const workspace = async () => (await api.get(prefix + "/workspace")).body;
  return { api, cfg, prefix, operate, files, workspace, revision: () => revision };
}

describe("file operations", () => {
  it("creates, renames, deletes and restores, one revision each", async () => {
    const w = await open();
    const first = w.revision();
    await w.operate({ type: "create", path: "copybooks/LIMITS.cpy", text });
    expect(w.revision()).not.toBe(first);
    expect(await w.workspace()).toMatchObject({
      modified: true,
      added: ["copybooks/LIMITS.cpy"],
      removed: [],
    });
    const content = async (path: string, side: string) =>
      (await w.api.get(bank + "/files/content").query({ path, side })).body;
    expect((await content("copybooks/LIMITS.cpy", "working")).content).toBe(text);
    expect(await content("copybooks/LIMITS.cpy", "baseline")).toMatchObject({
      content: "",
      created: true,
    });

    await w.operate({ type: "rename", from: "copybooks/LIMITS.cpy", to: "copybooks/RULES.cpy" });
    expect(await w.files()).toContain("copybooks/RULES.cpy");
    expect(await w.files()).not.toContain("copybooks/LIMITS.cpy");
    await w.operate({ type: "rename", from: "copybooks/RULES.cpy", to: "copybooks/rules.cpy" });
    expect(await w.files()).toContain("copybooks/rules.cpy");

    await w.operate({ type: "delete", path: "copybooks/rules.cpy" });
    expect(await w.workspace()).toMatchObject({ modified: false, added: [], removed: [] });

    const twin = { type: "create", path: "src/EXTRA.cbl", text: source("src/INTEREST.cbl") };
    expect((await w.operate(twin, 400)).error).toContain("PROGRAM-ID BANKINT");
    await w.operate({ ...twin, text: twin.text.replace("BANKINT", "EXTRA") });
    await w.operate({ type: "create", path: "src/EMPTY.cbl", text: "" });
    await w.api
      .post(bank + "/workspace/reset")
      .send({ revision: w.revision(), confirm: true })
      .expect(204);
    expect(await w.files()).not.toContain("src/EXTRA.cbl");
    expect((await w.workspace()).modified).toBe(false);
  }, 30000);

  it("survives a restart and never touches the original", async () => {
    const w = await open();
    await w.operate({ type: "create", path: "copybooks/LIMITS.cpy", text });
    const again = await open(bank, w.cfg);
    expect(await again.files()).toContain("copybooks/LIMITS.cpy");
    const root = join(w.cfg.COBALT_HOME, "projects/workspaces/banking/baseline/copybooks");
    expect(existsSync(join(root, "ACCOUNT.cpy"))).toBe(true);
    expect(existsSync(join(root, "LIMITS.cpy"))).toBe(false);
  }, 30000);

  it("keeps the files that cobalt.json names and lists them for the Explorer", async () => {
    const w = await open();
    const repo = (await w.api.get(bank + "/repo")).body;
    expect(repo.folders).toEqual({ program: ["src"], copybook: ["copybooks"] });
    expect(repo.required).toEqual(
      expect.arrayContaining(["src/PROCESS.cbl", "src/WITHDRAW.cbl", "copybooks/ACCOUNT.cpy"]),
    );
    for (const op of [
      { type: "delete", path: "src/WITHDRAW.cbl" },
      { type: "rename", from: "copybooks/ACCOUNT.cpy", to: "copybooks/ACCT.cpy" },
    ])
      expect((await w.operate(op, 400)).error).toContain("cobalt.json names");
    expect((await w.workspace()).modified).toBe(false);
  }, 30000);

  it("refuses unsafe paths, wrong folders, duplicates and unknown requests", async () => {
    const w = await open();
    for (const path of [
      "../LIMITS.cpy",
      "/tmp/LIMITS.cpy",
      "copybooks/../src/NEW.cbl",
      "copybooks//LIMITS.cpy",
      "copybooks\\LIMITS.cpy",
      "copybooks/a b.cpy",
      "copybooks/con.cpy",
      "copybooks/LIMITS.sh",
      "copybooks/LIMITS.cpy\0",
      "data/LIMITS.cpy",
      "src/LIMITS.cpy",
      "copybooks/NEW.cbl",
      "copybooks/account.CPY",
      "cobalt.json",
    ])
      await w.operate({ type: "create", path, text }, 400);
    await w.operate({ type: "create", path: "copybooks/A.cpy", text: "a\0b" }, 400);
    await w.operate({ type: "delete", path: "cobalt.json" }, 400);
    await w.operate({ type: "delete", path: "data/ACCOUNTS.dat" }, 400);
    await w.operate({ type: "delete", path: "copybooks/NONE.cpy" }, 400);
    await w.operate({ type: "chmod", path: "copybooks/ACCOUNT.cpy" }, 400);
    await w.operate({ type: "create", path: "copybooks/LIMITS.cpy", text });
    for (const to of ["copybooks/LIMITS.cpy", "copybooks/TXN.cpy", "src/LIMITS.cbl", "../L.cpy"])
      await w.operate({ type: "rename", from: "copybooks/LIMITS.cpy", to }, 400);
    expect((await w.workspace()).added).toEqual(["copybooks/LIMITS.cpy"]);
  }, 30000);

  it("refuses an outdated revision", async () => {
    const w = await open();
    const old = w.revision();
    await w.operate({ type: "create", path: "copybooks/LIMITS.cpy", text });
    await w.api
      .post(bank + "/workspace/files/operation")
      .send({ revision: old, operation: { type: "delete", path: "copybooks/LIMITS.cpy" } })
      .expect(409);
    expect(await w.files()).toContain("copybooks/LIMITS.cpy");
  }, 30000);

  it("saves new files only when they are declared as new", async () => {
    const w = await open();
    const save = (changes: unknown, created?: unknown) =>
      w.api.put(bank + "/workspace/files").send({ revision: w.revision(), changes, created });
    await save({ "copybooks/LIMITS.cpy": text }).expect(400);
    await save({ "../LIMITS.cpy": text }, ["../LIMITS.cpy"]).expect(400);
    await save({ "copybooks/ACCOUNT.cpy": text }, ["copybooks/ACCOUNT.cpy"]).expect(400);
    await save({ "copybooks/LIMITS.cpy": text }, "copybooks/LIMITS.cpy").expect(400);
    const pair = { "copybooks/ONE.cpy": text, "copybooks/one.CPY": text };
    await save(pair, Object.keys(pair)).expect(400);
    await save({ "copybooks/LIMITS.cpy": text }, ["copybooks/LIMITS.cpy"]).expect(200);
    expect(await w.files()).toContain("copybooks/LIMITS.cpy");
  }, 30000);

  it("works for an imported project but keeps its last program and its manifest's files", async () => {
    const { cfg } = testEnv();
    const files = {
      "app/MAIN.cbl": source("src/INTEREST.cbl"),
      "app/SPARE.cbl": source("src/STATEMENT.cbl"),
    };
    const { id } = (await request(projectApp(cfg)).post("/api/projects").send({ files })).body;
    const w = await open("/api/projects/" + id, cfg);
    // No copybook folder, so copybooks go beside the programs.
    expect((await w.api.get(w.prefix + "/repo")).body.folders.copybook).toEqual(["."]);
    await w.operate({ type: "create", path: "LIMITS.cpy", text });
    await w.operate({ type: "rename", from: "SPARE.cbl", to: "OTHER.cbl" });
    await w.operate({ type: "delete", path: "OTHER.cbl" });
    expect((await w.operate({ type: "delete", path: "MAIN.cbl" }, 400)).error).toContain(
      "at least one program",
    );
    expect(await w.workspace()).toMatchObject({ added: ["LIMITS.cpy"], removed: ["SPARE.cbl"] });

    const named = {
      "cobalt.json": source("cobalt.json"),
      "src/PROCESS.cbl": source("src/PROCESS.cbl"),
      "src/OWN.cbl": source("src/INTEREST.cbl"),
    };
    const second = (await request(projectApp(cfg)).post("/api/projects").send({ files: named }))
      .body;
    const x = await open("/api/projects/" + second.id, cfg);
    await x.operate({ type: "delete", path: "src/PROCESS.cbl" }, 400);
    await x.operate({ type: "delete", path: "src/OWN.cbl" });
  }, 30000);
});

describe("files an AI proposal creates", () => {
  const book = "copybooks/LIMITS.cpy",
    file = "src/WITHDRAW.cbl";
  const lines = source(file).split(/\r?\n/);
  const at = lines.findIndex((l) => l.includes("LINKAGE")) + 1;
  const edit = (
    f: string,
    start: number,
    end: number,
    originalText: string,
    replacement: string,
  ) => ({
    file: f,
    startLine: start,
    endLine: end,
    originalText,
    replacement,
    explanation: "scripted",
  });
  const answer = (edits: unknown[]) => ({
    text: JSON.stringify({ summary: "scripted", assumptions: [], warnings: [], edits }),
  });
  const image = process.env.COBALT_TEST_IMAGE;

  async function propose(edits: unknown[], newFiles: string[]) {
    const { cfg } = testEnv();
    cfg.COBALT_RUNNER_IMAGE = image;
    const api = request(
      projectApp(
        { ...cfg, LLM_MODELS: ["a"], LLM_TPM_BUDGET: 100000 },
        new FakeProvider([answer(edits)]),
      ),
    );
    const root = bank + "/ai/v1/workspaces/banking";
    const { revision } = (await api.get(bank + "/ai/v1/status")).body;
    const chat = (await api.post(root + "/conversations").send({ revision })).body;
    const { body } = await api
      .post(`${root}/conversations/${chat.id}/messages`)
      .send({
        revision,
        action: "edit",
        provider: "fake",
        instruction: "Move the limit into a copybook",
        scope: [file],
        newFiles,
      })
      .expect(200);
    const act = (what: string, extra = {}) =>
      api.post(`${root}/proposals/${body.proposal.id}/${what}`).send({ revision, ...extra });
    return { api, proposal: body.proposal, act, revision };
  }

  it.skipIf(!image)(
    "validates and accepts a declared copybook that a built program copies",
    async () => {
      const copy = lines[at - 1]!;
      const p = await propose(
        [
          edit(book, 1, 0, "", text.trimEnd()),
          edit(file, at, at, copy, "       WORKING-STORAGE SECTION.\n       COPY LIMITS.\n" + copy),
        ],
        [book],
      );
      // The web app tells a new file from a changed one by `newFiles`.
      expect(p.proposal).toMatchObject({ newFiles: [book], originals: { [book]: "" } });
      const { body } = await p.act("validate").expect(200);
      expect(JSON.stringify(body.coverage)).not.toContain(book);
      const accepted = await p.act("accept", { runId: body.result.runId, confirmed: true });
      expect({ verdict: body.verdict, status: accepted.status }).toEqual({
        verdict: "pass",
        status: 200,
      });
      const saved = await p.api.get(bank + "/workspace");
      expect(saved.body).toMatchObject({ modified: true, added: [book] });
    },
    120000,
  );

  it.skipIf(!image)(
    "never passes a new program that nothing builds",
    async () => {
      const f = "src/EXTRA.cbl";
      const p = await propose([edit(f, 1, 0, "", source("src/INTEREST.cbl").trimEnd())], [f]);
      const { body } = await p.act("validate").expect(200);
      expect(body.verdict).not.toBe("pass");
      expect(JSON.stringify(body)).toContain(f);
      await p.act("accept", { runId: body.result.runId, confirmed: true }).expect(409);
      expect((await p.api.get(bank + "/workspace")).body.added).toEqual([]);
    },
    120000,
  );

  it("does not let the manual test route bring in new files", async () => {
    const api = request(projectApp(testEnv().cfg));
    const { revision } = (await api.get(bank + "/workspace")).body;
    const { intent } = (await api.get(bank + "/change/draft")).body;
    await api
      .post(bank + "/execution/validate")
      .send({ revision, intent, confirmed: true, changes: { [book]: text }, newFiles: [book] })
      .expect(400);
  }, 30000);
});
