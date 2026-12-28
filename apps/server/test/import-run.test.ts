/** Imported programs in real containers: compiled, run, stopped and refused through the server's own routes. */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "../src/config.js";
import { projectApp } from "../src/workspace/projects.js";
import { FakeProvider, type Step } from "./fake-provider.js";
import { testEnv } from "./helpers.js";

const image = process.env.COBALT_TEST_IMAGE;
const hello = readFileSync(join(REPO_ROOT, "examples/tiny/HELLO.COB"), "utf8");
const code = (id: string, ...body: string[]) =>
  [
    "       IDENTIFICATION DIVISION.",
    `       PROGRAM-ID. ${id}.`,
    "       PROCEDURE DIVISION.",
    ...body.map((l) => "           " + l),
    "           STOP RUN.",
    "",
  ].join("\n");
const data = (text: string, ...lines: string[]) =>
  text.replace(
    "       PROCEDURE",
    ["       DATA DIVISION.", "       WORKING-STORAGE SECTION.", ...lines, "       PROCEDURE"].join(
      "\n",
    ),
  );

async function project(files: Record<string, string>, steps: Step[] = [], limits = {}) {
  const cfg = {
    ...testEnv().cfg,
    COBALT_RUNNER_IMAGE: image,
    COBC_PATH: "missing-native-cobc",
    LLM_MODELS: ["a"],
    LLM_TPM_BUDGET: 100_000,
    ...limits,
  };
  const api = request(projectApp(cfg, new FakeProvider(steps)));
  const { id } = (await api.post("/api/projects").send({ files }).expect(201)).body;
  const root = "/api/projects/" + id;
  const ready = (await api.get(root + "/ai/v1/readiness").expect(200)).body;
  const { revision } = ready;
  return {
    api,
    root,
    ready,
    revision,
    compile: async () =>
      (
        await api
          .post(root + "/execution/compile")
          .send({ revision })
          .expect(200)
      ).body,
    run: async (program: string, status = 200) =>
      (
        await api
          .post(root + "/execution/run")
          .send({ revision, program, confirmed: true })
          .expect(status)
      ).body,
  };
}

describe.skipIf(!image)("an imported project in Docker", () => {
  it("compiles and runs the tiny example, and nothing without a click or on old code", async () => {
    const p = await project({ "HELLO.COB": hello });
    expect(p.ready).toMatchObject({
      mode: "standalone",
      standaloneCompilation: true,
      programRun: true,
      aiGeneratedExecution: false,
      programs: ["HELLO.COB"],
    });
    const built = await p.compile();
    expect(built.ok).toBe(true);
    expect(built.results).toMatchObject([{ executable: "HELLO.COB", ok: true, diagnostics: [] }]);
    expect(await p.run("HELLO.COB")).toMatchObject({
      program: "HELLO.COB",
      ok: true,
      exitCode: 0,
      stdout: "Hello from a new project\n",
      stderr: "",
      timedOut: false,
      truncated: false,
    });
    const post = (body: object) => p.api.post(p.root + "/execution/run").send(body);
    await post({ revision: p.revision, program: "HELLO.COB" }).expect(400);
    await post({ revision: "old", program: "HELLO.COB", confirmed: true }).expect(409);
    await p.run("OTHER.COB", 400);
  }, 60_000);

  it("builds subfolders, spaces, copybooks, called programs and Windows line ends", async () => {
    const p = await project({
      "my programs/main prog.cbl": data(
        code(
          "MAINP",
          "MOVE 12.5 TO CASH.",
          'CALL "ADDTAX" USING CASH.',
          "DISPLAY CASH.",
          "MOVE 3 TO RETURN-CODE.",
        ),
        "       COPY money.",
      ).replaceAll("\n", "\r\n"),
      "my programs/tax/addtax.cob": code("ADDTAX", "ADD 1 TO CASH.", "GOBACK.")
        .replace("DIVISION.\n           ADD", "DIVISION USING CASH.\n           ADD")
        .replace(
          "       PROCEDURE",
          '       DATA DIVISION.\n       LINKAGE SECTION.\n       COPY "MONEY.cpy".\n       PROCEDURE',
        ),
      "shared books/Money.cpy": "       01 CASH PIC 9(5)V99.\n",
      "notes.txt": "not code",
    });
    expect(p.ready.programs).toEqual(["my programs/main prog.cbl"]);
    expect((await p.compile()).results).toMatchObject([{ ok: true }]);
    expect(await p.run("my programs/main prog.cbl")).toMatchObject({
      ok: false,
      exitCode: 3,
      stdout: "00013.50\n",
      stderr: "",
    });
  }, 60_000);

  it("shows a compile error on its real line, also inside a copybook, and builds the rest", async () => {
    const p = await project({
      "bad.cbl": hello.replace("HELLO", "BAD").replace("DISPLAY", "DISPLAI"),
      "deep/uses book.cbl": data(code("USES", 'DISPLAY "x".'), "       COPY BROKEN."),
      "deep/Broken.cpy": "       01 GOOD PIC 9.\n       01 BAD PIK 9.\n",
      "good.cbl": hello.replace("HELLO", "GOOD"),
      "sub.cbl": code("SUBX", "ADD 1 TO NOWHERE.").replace(
        "DIVISION.\n           ADD",
        "DIVISION USING A.\n           ADD",
      ),
      "folder copy.cbl": data(code("FOLDER"), '       COPY "deep/Broken.cpy".'),
    });
    const { ok, results } = await p.compile();
    expect(ok).toBe(false);
    const by = Object.fromEntries(results.map((r: { executable: string }) => [r.executable, r]));
    const first = (name: string) =>
      by[name].diagnostics.find((d: { severity: string }) => d.severity === "error");
    expect(first("bad.cbl")).toMatchObject({ file: "bad.cbl", line: 4 });
    expect(first("deep/uses book.cbl")).toMatchObject({ file: "deep/Broken.cpy", line: 2 });
    expect(by["good.cbl"].ok).toBe(true);
    expect(first("sub.cbl")).toMatchObject({ file: "sub.cbl" });
    expect(by["sub.cbl"].syntaxOnly).toEqual(["sub.cbl"]);
    expect(first("folder copy.cbl")).toMatchObject({ file: "folder copy.cbl", line: 5 });
    expect(JSON.stringify(results)).not.toMatch(/P000\d|BROKEN\.CPY/);
    // A program that does not compile is not run, and says why.
    const run = await p.run("bad.cbl");
    expect(run).toMatchObject({ ok: false, exitCode: null });
    expect(run.build.diagnostics[0]).toMatchObject({ file: "bad.cbl", line: 4 });
  }, 60_000);

  it("builds eight programs, and checks every other one even after an error", async () => {
    const mains = Array.from({ length: 9 }, (_, i) => [`m${i}.cbl`, code("M" + i, 'DISPLAY "x".')]);
    const taking = (id: string, line: string) =>
      code(id, line).replace("DIVISION.\n           ", "DIVISION USING A.\n           ");
    const p = await project({
      ...Object.fromEntries(mains),
      "x1.cbl": taking("X1", "ADD 1 TO NOWHERE."),
      "x2.cbl": taking("X2", "ADD 1 TO ELSEWHERE."),
    });
    const { results } = await p.compile();
    expect(results).toHaveLength(9);
    expect(results.slice(0, 8).every((r: { ok: boolean }) => r.ok)).toBe(true);
    const last = results[8];
    expect(last).toMatchObject({ ok: false, syntaxOnly: ["m8.cbl", "x1.cbl", "x2.cbl"] });
    const text = last.diagnostics.map((d: { file: string; message: string }) => d.file + d.message);
    expect(text.join()).toMatch(/x1\.cbl.*NOWHERE.*x2\.cbl.*ELSEWHERE/);
  }, 60_000);

  it("stops an endless loop and endless output, keeps what was printed, and shows a crash", async () => {
    const p = await project(
      {
        "loop.cbl": code(
          "LOOPER",
          'DISPLAY "started".',
          "PERFORM FOREVER",
          "CONTINUE",
          "END-PERFORM.",
        ),
        "flood.cbl": code("FLOOD", "PERFORM FOREVER", 'DISPLAY "more"', "END-PERFORM."),
        "crash.cbl": data(
          code("CRASH", 'DISPLAY "before".', 'CALL "SUBC" USING N.', 'DISPLAY "after".'),
          "       01 N PIC 9 VALUE 0.",
        ),
        "subc.cbl": code("SUBC", "MOVE T(9:N) TO T.", "GOBACK.")
          .replace("DIVISION.\n           MOVE", "DIVISION USING N.\n           MOVE")
          .replace(
            "       PROCEDURE",
            "       DATA DIVISION.\n       WORKING-STORAGE SECTION.\n       01 P USAGE POINTER.\n       LINKAGE SECTION.\n       01 N PIC 9.\n       01 T PIC X(9).\n       PROCEDURE",
          ),
        "asks.cbl": data(code("ASKS", "ACCEPT A.", 'DISPLAY "[" A "]".'), "       01 A PIC X(3)."),
      },
      [],
      { RUN_TIMEOUT_MS: 3000 },
    );
    const loop = await p.run("loop.cbl");
    expect(loop).toMatchObject({ ok: false, timedOut: true, exitCode: null, stdout: "started\n" });
    const flood = await p.run("flood.cbl");
    expect(flood).toMatchObject({ ok: false, truncated: true, timedOut: false });
    expect(flood.stdout.slice(0, 10)).toBe("more\nmore\n");
    const crash = await p.run("crash.cbl");
    expect(crash).toMatchObject({ ok: false, timedOut: false });
    expect(crash.stdout).toBe("before\n");
    expect(crash.exitCode).toBeGreaterThan(0);
    expect(crash.stderr).toContain("subc.cbl");
    // Nobody can type here, so the program gets nothing instead of waiting.
    expect(await p.run("asks.cbl")).toMatchObject({ ok: true, stdout: "[   ]\n" });
  }, 90_000);

  it("refuses system calls with their line, but still compiles them", async () => {
    const p = await project({
      "evil.cbl": code("EVIL", 'DISPLAY "x".', 'CALL "SYSTEM" USING "id".'),
    });
    expect((await p.compile()).ok).toBe(true);
    const run = await p.run("evil.cbl");
    expect(run).toMatchObject({ ok: false, stdout: "", exitCode: null });
    expect(run.refused).toEqual([
      { file: "evil.cbl", line: 5, message: 'CALL "SYSTEM" is not allowed' },
    ]);
  }, 60_000);

  const edit = (file: string, line: string, replacement: string, at: number): Step => ({
    text: JSON.stringify({
      summary: "Changed.",
      warnings: [],
      assumptions: [],
      edits: [
        { file, startLine: at, endLine: at, originalText: line, replacement, explanation: "x" },
      ],
    }),
  });
  it("compiles an AI edit, and does not blame it for an error that was already there", async () => {
    const line = '           DISPLAY "Hello from a new project".';
    const ask = async (files: Record<string, string>, replacement: string) => {
      const p = await project(files, [edit("HELLO.COB", line, replacement, 4)]);
      const v1 = `${p.root}/ai/v1/workspaces/${p.ready.workspaceId}/conversations`;
      const { id } = (await p.api.post(v1).send({ revision: p.revision }).expect(201)).body;
      const { body } = await p.api.post(`${v1}/${id}/messages`).send({
        revision: p.revision,
        provider: "fake",
        instruction: "/edit Say goodbye",
        filePath: "HELLO.COB",
      });
      return body;
    };
    const good = await ask({ "HELLO.COB": hello }, '           DISPLAY "Goodbye".');
    expect(good.proposal).toMatchObject({ compiled: "ok" });
    const bad = await ask({ "HELLO.COB": hello }, '           DISPLAI "Goodbye".');
    expect(bad.proposal).toMatchObject({ compiled: "failed" });
    expect(bad.proposal.warnings[0]).toMatch(/^Does not compile: HELLO\.COB: 4: /);
    const old = await ask(
      {
        "HELLO.COB": hello.replace(
          "           STOP RUN.",
          "           ADD 1 TO NOWHERE.\n           STOP RUN.",
        ),
      },
      '           DISPLAY "Goodbye".',
    );
    expect(old.proposal).toMatchObject({ compiled: "failed-before" });
    expect(old.proposal.warnings[0]).toMatch(
      /^The saved code already does not compile: HELLO\.COB: 5: /,
    );
  }, 90_000);

  it("leaves no container behind", async () => {
    const p = await project({ "HELLO.COB": hello });
    const running = () =>
      execFileSync("docker", ["ps", "-aq", "--filter", "label=cobalt.disposable=true"], {
        encoding: "utf8",
      })
        .split("\n")
        .filter(Boolean);
    const before = running();
    await p.run("HELLO.COB");
    expect(running().filter((id) => !before.includes(id))).toEqual([]);
  }, 60_000);
});
