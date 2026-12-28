/**
 * The isolated runner's UI: offered only when the server reports it, plain reasons, where a run happened,
 * testing your own edits (which must not be saved first) and compiling the saved code.
 */
import { scopeKeys } from "@cobalt/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, setDirty } from "../src/api/client";
import { execution, type AiStatus, type Readiness, type ValidationResult } from "../src/api/v1";
import { problemsOf } from "../src/components/ide/BottomPanel";
import { SavedCompileOutput } from "../src/components/ide/CompilerOutput";
import { OwnEditsView } from "../src/components/ide/OwnEditsView";
import { RanInBadge, VerdictBadge } from "../src/components/ide/VerdictBadge";
import { latestCompile, savedDiagnostics } from "../src/ide/diagnostics";
import { evidenceMarkdown } from "../src/ide/evidence";
import { executionOf } from "../src/ide/execution";
import { everyRecord, intentOf, NOTHING, sameEdits } from "../src/ide/ownEdits";
import type { Runner, SavedCompile } from "../src/ide/useRunner";
import {
  isRefusal,
  passingRun,
  validationError,
  type ValidationRun,
} from "../src/ide/useValidation";

const ready: Readiness = {
  workspace: true,
  compiler: "cobc (GnuCOBOL) 3.2.0",
  compilerAvailable: true,
  configured: true,
  models: [],
};
const at = (x: Partial<Readiness>) =>
  executionOf({ project: "payroll", projectServer: true, readiness: { ...ready, ...x } });

const catalogue = [
  { name: "REPORT", report: true, fields: [] },
  {
    name: "PAYSLIPS",
    key: "PAY-ID",
    report: false,
    fields: [
      { name: "PAY-ID", pic: "text (alphanumeric), 6 bytes" },
      { name: "PAY-TAX", pic: "numeric, 9 integer + 2 decimal digits, 11 bytes" },
      { name: "PAY-NET", pic: "numeric, 9 integer + 2 decimal digits, 11 bytes" },
    ],
  },
] as AiStatus["catalogue"];

const result = (mode?: string) =>
  ({
    runId: "RUN",
    startedAt: "2026-12-25T00:00:00Z",
    verdict: "pass",
    changedFiles: ["src/A.cbl"],
    compile: { baseline: [], candidate: [] },
    runs: { baseline: [], candidate: [] },
    safety: [],
    stages: [],
    ...(mode ? { executionMode: mode } : {}),
  }) as unknown as ValidationResult;
const ownRun = (mode?: string): ValidationRun => ({
  proposalId: "own-edits",
  source: "edits",
  summary: "No output should change.",
  startedAt: "2026-12-25T00:00:00Z",
  status: "done",
  changes: { "src/A.cbl": "x" },
  result: result(mode),
});

afterEach(() => {
  setDirty(false);
  vi.unstubAllGlobals();
});

describe("what the runner offers", () => {
  it("offers own-edit tests and saved compiles only when the server reports them", () => {
    const on = at({ mode: "isolated", aiGeneratedExecution: true, standaloneCompilation: true });
    expect([on.manual, on.compile]).toEqual([true, true]);
    for (const x of [
      at({}),
      at({ mode: "reviewed-only", dockerAvailable: false, reason: "runner_error" }),
      executionOf({ project: "analysis", projectServer: true, readiness: ready }),
    ])
      expect([!!x.manual, !!x.compile]).toEqual([false, false]);
  });
  it("explains a stopped Docker in words, and still shows an unknown code as sent", () => {
    const off = at({ dockerAvailable: false, reason: "runner_error" });
    expect(off.detail).toMatch(/Start Docker/);
    expect(at({ dockerAvailable: true, reason: "runner_error" }).detail).not.toMatch(
      /Start Docker/,
    );
    const unknown = at({ dockerAvailable: false, reason: "brand_new" });
    expect([unknown.detail, unknown.quoted, off.quoted]).toEqual(["brand_new", true, undefined]);
  });
  it("separates a runner that never started from one that failed during a run", () => {
    const busy = new ApiError("Runner capacity reached", 503, "busy");
    const slow = new ApiError("Container exec failed", 503, "runner_timeout");
    expect([isRefusal(busy), isRefusal(slow)]).toEqual([true, false]);
    expect(validationError(busy)).toMatch(/^Not run\. .*at capacity.*Runner capacity reached/);
    expect(validationError(slow)).toMatch(/^No result\. .*too long.*Container exec failed/);
    expect(validationError(new ApiError("x", 503, "new_code"))).toMatch(/^No result\. .*failed/);
  });
});

describe("where a run happened", () => {
  const html = (mode?: string) =>
    renderToStaticMarkup(createElement(RanInBadge, { run: ownRun(mode) }));
  it("is shown only when the server says so", () => {
    expect(html("docker")).toContain("ran in Docker");
    expect(html("native")).toContain("ran without Docker");
    expect(html()).toBe("");
  });
  it("is in the exported evidence, with your edits never called AI output", () => {
    const md = evidenceMarkdown(ownRun("docker"));
    expect(md).toContain("Ran in: isolated Docker runner");
    expect(md).toContain("not AI output");
    expect(evidenceMarkdown(ownRun())).toContain("Ran in: not provided");
  });
});

describe("what your edits should change", () => {
  it("expects no output change by default, over every record", () => {
    expect(intentOf(NOTHING, catalogue).intent).toEqual({
      description: "No output should change.",
      scope: [{ dataset: "PAYSLIPS", field: "PAY-ID", op: ">=", value: "" }],
      expectChange: [],
    });
    expect(everyRecord([])).toBeNull();
    expect(intentOf(NOTHING, []).problem).toMatch(/no output records/);
  });
  it("groups the chosen outputs and applies the condition", () => {
    const where = { dataset: "PAYSLIPS", field: "PAY-TAX", op: ">" as const, value: " 100 " };
    const outputs = ["PAYSLIPS.PAY-TAX", "REPORT.*", "PAYSLIPS.PAY-NET"];
    const { intent } = intentOf({ kind: "some", outputs, where: [where] }, catalogue);
    expect(intent?.scope).toEqual([{ ...where, value: "100" }]);
    expect(intent?.expectChange).toEqual([
      { dataset: "PAYSLIPS", fields: ["PAY-TAX", "PAY-NET"] },
      { dataset: "REPORT", fields: ["*"] },
    ]);
  });
  it("matches all conditions against original statements and enforces the four-condition limit", () => {
    const dataset = "STATEMENTS";
    const bank = [
      {
        name: dataset,
        report: false,
        key: "OUT-ID",
        fields: ["OUT-ID", "OUT-KIND", "OUT-STATUS", "OUT-BAL"].map((name) => ({
          name,
          pic: name === "OUT-BAL" ? "numeric" : "text",
        })),
      },
    ];
    const outputs = ["STATEMENTS.OUT-STATUS", "STATEMENTS.OUT-BAL"];
    const where = [
      { dataset, field: "OUT-KIND", op: "=" as const, value: " S " },
      { dataset, field: "OUT-STATUS", op: "=" as const, value: "ACCEPT" },
      { dataset, field: "OUT-BAL", op: "<" as const, value: " 1000.00 " },
      { dataset, field: "OUT-BAL", op: ">=" as const, value: "999.99" },
    ];
    const rows = [
      ["0002", "S", "ACCEPT", "1000.00"],
      ["0003", "S", "ACCEPT", "999.00"],
      ["0004", "C", "ACCEPT", "999.00"],
      ["0005", "S", "REJECT", "999.00"],
      ["0009", "S", "ACCEPT", "999.99"],
    ].map(([key, kind, status, bal]) => ({
      key: key!,
      status: "unchanged" as const,
      diffs: [],
      before: { "OUT-KIND": kind!, "OUT-STATUS": status!, "OUT-BAL": bal! },
    }));
    const build = (conditions: typeof where) =>
      intentOf({ kind: "some", outputs, where: conditions }, bank);
    const three = build(where.slice(0, 3)).intent!;
    expect([...scopeKeys(three.scope, { STATEMENTS: rows })]).toEqual(["0003", "0009"]);
    expect([...scopeKeys(build(where).intent!.scope, { STATEMENTS: rows })]).toEqual(["0009"]);
    expect(build([...where, where[0]!]).problem).toMatch(/four/);
    expect(build([...where.slice(0, 3), { ...where[3]!, value: "invalid" }]).problem).toMatch(
      /digits/,
    );
  });
  it("says what is missing instead of sending a guess", () => {
    const some = { kind: "some" as const, outputs: ["PAYSLIPS.PAY-TAX"], where: [] };
    const where = { dataset: "PAYSLIPS", field: "PAY-TAX", op: ">" as const, value: "" };
    expect(intentOf({ ...some, outputs: [] }, catalogue).problem).toMatch(/at least one/);
    expect(intentOf({ ...some, where: [{ ...where, field: "" }] }, catalogue).problem).toMatch(
      /field/,
    );
    expect(intentOf({ ...some, where: [where] }, catalogue).problem).toMatch(/value/);
    expect(
      intentOf({ ...some, where: [{ ...where, value: "30,00,000" }] }, catalogue).problem,
    ).toMatch(/digits only/);
    expect(intentOf(some, catalogue).problem).toBeUndefined();
  });
});

describe("testing your own edits", () => {
  const server = (body: unknown) => {
    const calls: { url: string; body: unknown }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify(body), { status: 200 });
    });
    return calls;
  };
  it("is sent while edits are unsaved; compiling the saved code is not", async () => {
    const calls = server(result("docker"));
    setDirty(true);
    const { intent } = intentOf(NOTHING, catalogue);
    await execution.preview("R", { "src/A.cbl": "x" }, intent!);
    expect(calls).toEqual([
      {
        url: "/api/execution/validate",
        body: { revision: "R", confirmed: true, changes: { "src/A.cbl": "x" }, intent },
      },
    ]);
    await expect(execution.compile("R")).rejects.toMatchObject({ code: "unsaved" });
    expect(calls).toHaveLength(1);
  });
  it("does not blame your edits when the saved code is what fails to compile", () => {
    const failed = (candidate: boolean[]) => {
      const run = ownRun("docker");
      const side = (oks: boolean[]) => oks.map((ok) => ({ ok, diagnostics: [] }));
      const compile = { baseline: side([candidate.length > 0]), candidate: side(candidate) };
      run.result = {
        ...run.result,
        verdict: "compile-failed",
        compile,
      } as unknown as ValidationResult;
      return run;
    };
    const badge = (run: ValidationRun) =>
      renderToStaticMarkup(createElement(VerdictBadge, { run }));
    expect(badge(failed([]))).toContain("Saved code does not compile");
    expect(evidenceMarkdown(failed([]))).toContain("the change itself was not compiled");
    expect(badge(failed([false]))).toContain("Compilation failed");
    expect(evidenceMarkdown(failed([false]))).not.toContain("the change itself was not compiled");
  });
  it("can never be used to accept a change", () => {
    expect(passingRun(ownRun("docker"))).toBeNull();
  });
  it("knows when the edits moved on after a run", () => {
    expect(sameEdits({ a: "1" }, { a: "1" })).toBe(true);
    const later: Record<string, string>[] = [{}, { a: "2" }, { b: "1" }, { a: "1", b: "1" }];
    for (const now of later) expect(sameEdits({ a: "1" }, now)).toBe(false);
    expect(sameEdits(undefined, {})).toBe(false);
  });
  it("needs a review first, and explains itself without edits", () => {
    const runner = {
      catalogue,
      expect: NOTHING,
      compile: null,
      run: undefined,
      created: [],
      tests: [],
      outdated: false,
    } as unknown as Runner;
    const view = (files: string[]) =>
      renderToStaticMarkup(
        createElement(OwnEditsView, { runner, files, onCompare: vi.fn(), onResults: vi.fn() }),
      );
    expect(view(["src/A.cbl"])).toMatch(/<button[^>]*disabled=""[^>]*>.*Test edits/);
    expect(view(["src/A.cbl"])).toContain("I have reviewed these edits");
    expect(view([])).toContain("before saving");
    expect(view([])).not.toContain("Test edits<");
  });
});

describe("compiling the saved code", () => {
  const d = { file: "src/A.cbl", line: 4, severity: "error", message: "syntax error" };
  const compile = {
    startedAt: "2026-12-25T01:00:00Z",
    status: "done",
    ok: false,
    results: [
      {
        executable: "a",
        ok: false,
        exitCode: 1,
        durationMs: 5,
        command: ["cobc", "-x"],
        stdout: "",
        stderr: "src/A.cbl:4: error: syntax error",
        diagnostics: [d],
      },
    ],
  } as unknown as SavedCompile;
  it("is replaced by a newer validation run and the other way round", () => {
    expect(latestCompile(compile, ownRun())).toBe(compile);
    expect(latestCompile(compile, { ...ownRun(), startedAt: "2026-12-25T02:00:00Z" })).toBeNull();
    expect(latestCompile(null, null)).toBeNull();
  });
  it("puts diagnostics in Problems and on files without unsaved edits only", () => {
    expect(problemsOf(null, [], ownRun(), compile)).toEqual([
      { ...d, source: "cobc (saved code)" },
    ]);
    expect(savedDiagnostics(compile, "src/A.cbl", false)).toHaveLength(1);
    expect(savedDiagnostics(compile, "src/A.cbl", true)).toEqual([]);
    expect(savedDiagnostics(compile, "src/B.cbl", false)).toEqual([]);
  });
  it("shows the compiler's own words, and no build when there is no result", () => {
    const html = (c: SavedCompile) =>
      renderToStaticMarkup(createElement(SavedCompileOutput, { c, onOpen: vi.fn() }));
    expect(html(compile)).toContain("src/A.cbl:4: error: syntax error");
    expect(html(compile)).toContain("0/1 compiled");
    const failed = html({ startedAt: compile.startedAt, status: "error", error: "No result. X" });
    expect(failed).toContain("No result. X");
    expect(failed).not.toContain("compiled ·");
    expect(failed).not.toMatch(/\d\/\d compiled/);
  });
});
