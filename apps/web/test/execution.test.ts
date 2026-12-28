/**
 * Execution states, refused runs, stored evidence, automatic policy scope and restored proposals: a
 * refusal is never shown as a result, and nothing the server did not report is claimed.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApiError } from "../src/api/client";
import type { Assessment, ProposalV1, Readiness } from "../src/api/v1";
import { lookupProposals, proposalIds, standingOf, withProposals } from "../src/chat/restore";
import type { ChatItem } from "../src/chat/reducer";
import { widerRequest } from "../src/components/chat/AnswerExtras";
import { ProposalBar } from "../src/components/ide/ProposalBar";
import { ProposalValidation } from "../src/components/ide/ProposalValidation";
import { runOutput } from "../src/components/ide/RunOutputs";
import { evidenceMarkdown } from "../src/ide/evidence";
import {
  executionOf,
  importNote,
  isImport,
  NOT_COMPARED,
  resultOf,
  verdictOf,
  isTransient,
  recheckDelay,
} from "../src/ide/execution";
import { untouched } from "../src/ide/proposals";
import { policyScope } from "../src/ide/policyScope";
import { isRefusal, passingRun, storedRun, type ValidationRun } from "../src/ide/useValidation";

const ready: Readiness = {
  workspace: true,
  compiler: "cobc (GnuCOBOL) 3.2.0",
  compilerAvailable: true,
  configured: true,
  models: [],
};
const base = { project: "payroll", readiness: ready, projectServer: true } as const;

describe("execution state", () => {
  it("is reviewed samples only on the project server, with a hint but no block", () => {
    const x = executionOf(base);
    expect(x.kind).toBe("reviewed-only");
    expect(x.block).toBeNull();
    expect(x.hint).toMatch(/probably refuse/);
    expect(x.sample).toBe(true);
  });
  it("never claims isolation or a Docker problem the server did not report", () => {
    for (const projectServer of [true, false])
      for (const compilerAvailable of [true, false]) {
        const x = executionOf({
          ...base,
          projectServer,
          readiness: { ...ready, compilerAvailable },
        });
        expect(["isolated", "docker-unavailable"]).not.toContain(x.kind);
      }
  });
  it("shows isolated execution only while its runner is reachable", () => {
    const at = (x: Partial<Readiness>) => executionOf({ ...base, readiness: { ...ready, ...x } });
    const on = { dockerAvailable: true, isolatedRunnerOperational: true };
    expect(at({ ...on, mode: "isolated", aiGeneratedExecution: true }).kind).toBe("isolated");
    // Docker answers, but the runner is not turned on: still reviewed samples only.
    const off = at({ dockerAvailable: true, mode: "reviewed-only", reason: "disabled" });
    expect(off.kind).toBe("reviewed-only");
    expect(off.detail).toMatch(/not turned on/);
    const d = at({
      mode: "reviewed-only",
      dockerAvailable: false,
      aiGeneratedExecution: false,
      nativeCompilerAvailable: true,
      reason: "docker_unavailable",
    });
    expect(d.kind).toBe("docker-unavailable");
    expect(d.block).toMatch(/Docker/);
    expect(d.sample).toBe(true);
  });
  it("calls a slow or busy runner temporary, and asks again a limited number of times", () => {
    const at = (reason: string, x: Partial<Readiness> = {}) => ({
      ...ready,
      mode: "reviewed-only" as const,
      dockerAvailable: true,
      aiGeneratedExecution: false,
      reason,
      ...x,
    });
    const slow = executionOf({ ...base, readiness: at("runner_timeout") });
    expect(slow).toMatchObject({ kind: "runner-waiting", label: "Runner starting", block: null });
    expect(executionOf({ ...base, readiness: at("busy") }).label).toBe("Runner busy");
    // A runner that is not set up is not going to appear by waiting.
    for (const reason of ["disabled", "runner_error", "docker_unavailable"]) {
      expect(isTransient(at(reason))).toBe(false);
      expect(recheckDelay(at(reason), 0)).toBeNull();
    }
    expect(recheckDelay(at("busy"), 0)).toBeGreaterThan(0);
    expect(recheckDelay(at("busy"), 50)).toBeNull();
    expect(recheckDelay(at("busy", { aiGeneratedExecution: true }), 0)).toBeNull();
    expect(recheckDelay(null, 0)).toBeNull();
  });
  it("blocks validation without a compiler and quotes the server", () => {
    const x = executionOf({
      ...base,
      readiness: { ...ready, compilerAvailable: false, compiler: "unavailable: ENOENT" },
    });
    expect(x.kind).toBe("compiler-unavailable");
    expect(x.detail).toBe("unavailable: ENOENT");
    expect(x.block).not.toBeNull();
  });
  it("compiles and runs imported projects only with the isolated runner, and never compares them", () => {
    const readiness = {
      ...ready,
      mode: "standalone" as const,
      isolatedRunnerOperational: true,
      standaloneCompilation: true,
      programRun: true,
      programs: ["HELLO.COB"],
    };
    const x = executionOf({ ...base, project: "analysis", readiness });
    expect(x).toMatchObject({
      kind: "standalone",
      label: "Compile and run",
      compile: true,
      programs: ["HELLO.COB"],
      block: NOT_COMPARED,
      sample: false,
    });
    expect(x.manual).toBeUndefined();
    expect(x.why).toMatch(/only in Docker/);
    expect(recheckDelay(readiness, 0)).toBeNull();
    // Older servers do not know these fields, and the compiler on this machine is never used instead.
    for (const old of [ready, { ...readiness, programRun: false }])
      expect(
        executionOf({ ...base, project: "analysis", readiness: old }).programs,
      ).toBeUndefined();
    const down = { ...ready, dockerAvailable: false, reason: "runner_error" };
    expect(executionOf({ ...base, project: "analysis", readiness: down })).toMatchObject({
      kind: "analysis-only",
      detail: "Docker is installed but not answering. Start Docker, then check again.",
    });
  });
  it("offers AI but never execution for imported projects without Docker", () => {
    const x = executionOf({ ...base, project: "analysis" });
    expect(x.kind).toBe("analysis-only");
    expect(x.available.join()).toMatch(/AI explanations and change suggestions \(only after you/);
    expect(x.available.join()).not.toMatch(/Compil|polic/);
    expect(x.block).toBe(NOT_COMPARED);
    for (const readiness of [null, { ...ready, configured: false }])
      expect(executionOf({ ...base, project: "analysis", readiness }).available.join()).not.toMatch(
        /AI/,
      );
  });
  it("is unknown until the server answers, and on a server that states no rules", () => {
    expect(executionOf({ ...base, readiness: null }).kind).toBe("unknown");
    expect(executionOf({ ...base, projectServer: false }).kind).toBe("unknown");
  });
  it("does not offer the sample in Banking", () => {
    const x = executionOf({ ...base, project: "banking" });
    expect(x.sample).toBe(false);
    expect(x.available.join()).not.toMatch(/sample/);
  });
});

const assessment = {
  verdict: "pass",
  assertions: [],
  coverage: [],
  result: { runId: "RUN", startedAt: "2026-12-24T00:00:00Z", verdict: "pass" },
} as unknown as Assessment;
const proposal = {
  id: "P",
  revision: "R",
  status: "pending",
  summary: "s",
  changes: {},
  originals: {},
  diff: "",
  validation: assessment,
} as unknown as ProposalV1;
const refused: ValidationRun = {
  proposalId: "P",
  summary: "s",
  startedAt: "2026-12-24T00:00:00Z",
  status: "refused",
  error: "Not run: only reviewed samples",
};

describe("a suggestion for an imported project", () => {
  const nothing = () => undefined;
  const show = (
    project: "analysis" | "banking",
    compiled?: ProposalV1["compiled"],
    readiness: Readiness = ready,
  ) => {
    const execution = executionOf({ ...base, project, readiness });
    const validation = createElement(ProposalValidation, {
      run: undefined,
      execution,
      compiled,
      block: null,
      repairs: 0,
      numberRepair: false,
      canAccept: false,
      accepting: false,
      busy: false,
      onValidate: nothing,
      onRepair: nothing,
      onAccept: nothing,
      onResults: nothing,
      onExecution: nothing,
    });
    const p = { ...proposal, edits: [], warnings: [], scope: [], newFiles: [] };
    return renderToStaticMarkup(
      createElement(ProposalBar, {
        proposal: { ...p, requiredValidation: ["compile"] } as unknown as ProposalV1,
        file: null,
        loading: [],
        conflicts: [],
        notice: null,
        restored: true,
        fixture: false,
        revising: null,
        runnable: !isImport(execution),
        onAccept: nothing,
        onReject: nothing,
        onRevise: nothing,
        onOpen: nothing,
        onDiff: nothing,
        validation,
      }),
    );
  };
  it("is marked as not validated and offers no validation or server accept", () => {
    const html = show("analysis");
    expect(html).toContain("Not compiled: imported code is never compiled or run without Docker.");
    expect(html).toContain("Apply locally");
    expect(html).toContain("Nothing was applied.");
    expect(html).not.toMatch(/>Validate|Not validated yet|Required before approval|accept/i);
  });
  it("says what the compiler found, and that nothing was compared", () => {
    const docker = { ...ready, programRun: true, programs: ["A.cbl"] };
    for (const compiled of ["ok", "failed", "failed-before", "unchecked"] as const) {
      const html = show("analysis", compiled, docker);
      expect(html).toContain(importNote(compiled).text);
      expect(html).toContain("run the program");
      expect(html).not.toMatch(/>Validate|Not validated yet|Required before approval|accept/i);
    }
    expect(importNote("ok").text).toBe("Compiled in Docker. Its results were not compared.");
  });
  it("leaves bundled projects as they were", () => {
    const html = show("banking");
    expect(html).toMatch(/Validate/);
    expect(html).toContain("Required before approval: compile.");
    expect(html).toContain("Nothing was applied; validate it again before accepting.");
    expect(html).not.toContain("imported code");
  });
});

describe("repairing a failed proposal", () => {
  const bar = (repairs: number, numberRepair = true) =>
    renderToStaticMarkup(
      createElement(ProposalValidation, {
        run: {
          ...refused,
          status: "done",
          error: undefined,
          assessment: { ...assessment, verdict: "needs-review", business: "failed" },
        } as unknown as ValidationRun,
        execution: executionOf(base),
        block: null,
        repairs,
        numberRepair,
        canAccept: false,
        accepting: false,
        busy: false,
        onValidate: () => undefined,
        onRepair: () => undefined,
        onAccept: () => undefined,
        onResults: () => undefined,
        onExecution: () => undefined,
      }),
    );
  it("offers a repair until the server's limit", () => {
    for (const n of [0, 1]) {
      expect(bar(n)).toContain("Ask AI to repair");
      expect(bar(n)).not.toContain("Press Revise");
    }
  });
  it("offers the one-number repair only when the server can do it", () => {
    expect(bar(0)).toContain("Repair one number only");
    expect(bar(0, false)).not.toContain("Repair one number only");
    expect(bar(0, false)).toContain("Ask AI to repair");
  });
  it("points to Revise once both repairs are used", () => {
    expect(bar(2)).not.toMatch(/Ask AI to repair|Repair one number only/);
    expect(bar(2)).toContain("Press Revise");
    expect(bar(2)).toContain("Validate again");
  });
});

describe("a refused validation", () => {
  it("covers the server's refusals but not a lost connection", () => {
    expect(isRefusal(new ApiError("x", 403, "restricted"))).toBe(true);
    expect(isRefusal(new ApiError("Analysis only", 403))).toBe(true);
    expect(isRefusal(new ApiError("x", 0, "unsaved"))).toBe(true);
    expect(isRefusal(new Error("network"))).toBe(false);
    expect(isRefusal(new ApiError("boom", 500))).toBe(false);
  });
  it("has no result, even if one is attached by mistake", () => {
    const odd = { ...refused, assessment };
    expect(resultOf(odd)).toBeUndefined();
    expect(verdictOf(odd)).toBeUndefined();
    expect(passingRun(odd)).toBeNull();
  });
  it("is worded as not validated in the bar, the log and the export", () => {
    const bar = renderToStaticMarkup(
      createElement(ProposalValidation, {
        run: refused,
        execution: executionOf(base),
        block: null,
        repairs: 0,
        numberRepair: false,
        canAccept: false,
        accepting: false,
        busy: false,
        onValidate: () => undefined,
        onRepair: () => undefined,
        onAccept: () => undefined,
        onResults: () => undefined,
        onExecution: () => undefined,
      }),
    );
    const log = renderToStaticMarkup(
      createElement(
        "div",
        null,
        runOutput("validation", refused, () => undefined),
      ),
    );
    for (const html of [bar, log]) {
      expect(html).toContain("Not validated");
      expect(html).toContain("only reviewed samples");
      expect(html).not.toMatch(/Passed|verified/);
    }
    expect(bar).toContain("What can this server run?");
    expect(evidenceMarkdown(refused)).toContain("not validated");
  });
});

describe("an incomplete proposal", () => {
  it("lists requested files the proposal leaves alone", () => {
    const p = {
      scope: ["copybooks/TAXSLAB.cpy", "src/FORM16.cbl"],
      changes: { "src/FORM16.cbl": "" },
    };
    expect(untouched(p)).toEqual(["copybooks/TAXSLAB.cpy"]);
  });

  it("does not list the open file when /generate only had to write a new one", () => {
    const open = "src/WITHDRAW.cbl";
    const p = (description: string, kind = "code_generation", scope = [open]) =>
      ({
        scope,
        filePath: open,
        newFiles: ["copybooks/FEES.cpy"],
        changes: { "copybooks/FEES.cpy": "" },
        criteria: { intent: { kind, description } },
      }) as unknown as ProposalV1;
    expect(untouched(p("/generate A copybook with the fees"))).toEqual([]);
    // A file that the message names, another attached file, and an edit are still reported.
    expect(untouched(p("/generate the fees, and use them in @src/WITHDRAW.cbl"))).toEqual([open]);
    expect(untouched(p("/generate x", undefined, [open, "src/A.cbl"]))).toEqual(["src/A.cbl"]);
    expect(untouched(p("/edit Move the fees", "structural_refactor"))).toEqual([open]);
  });
});

describe("stored evidence", () => {
  it("is shown but cannot be used to accept", () => {
    const run = storedRun(proposal)!;
    expect(verdictOf(run)).toBe("pass");
    expect(run.stored).toBe(true);
    expect(passingRun(run)).toBeNull();
    expect(storedRun({ ...proposal, validation: undefined } as ProposalV1)).toBeNull();
  });
});

describe("policy scope", () => {
  const files = ["src/TAXCALC.cbl", "src/FORM16.cbl", "copybooks/TAXSLAB.cpy", "cobalt.json"];
  const repo = {
    programs: [{ id: "TAXCALC", file: "src/TAXCALC.cbl", paragraphs: 1, dataItems: 1, copies: [] }],
    copybooks: [{ name: "TAXSLAB", file: "copybooks/TAXSLAB.cpy", tables: [] }],
  };
  const src = ["      *    COPY FORM16.", "           COPY TAXSLAB.", "           STOP RUN."].join(
    "\n",
  );
  const at = (m: Parameters<typeof policyScope>[0]) => policyScope(m, repo, files, () => src);
  it("is empty when nothing was pointed at", () => {
    expect(at({ text: "Add a 35 percent rate" })).toEqual([]);
  });
  it("takes copybooks named in the text and the attached file", () => {
    expect(at({ text: "Add a row to TAXSLAB", filePath: "src/FORM16.cbl" })).toEqual([
      "copybooks/TAXSLAB.cpy",
      "src/FORM16.cbl",
    ]);
  });
  it("leaves out data files that a word happens to name, which the server refuses", () => {
    const all = [...files, "data/ACCOUNTS.dat", "copybooks/ACCOUNT.cpy"];
    const m = { text: "Apply to current accounts", filePath: "src/FORM16.cbl" };
    expect(policyScope(m, repo, all, () => src)).toEqual(["src/FORM16.cbl"]);
    // Nor does a data file hide the copybook of the same name.
    const same = ["copybooks/TXN.cpy", "data/TXN.dat"];
    expect(policyScope({ text: "Limit TXN" }, { ...repo, copybooks: [] }, same, () => src)).toEqual(
      ["copybooks/TXN.cpy"],
    );
  });
  it("takes COPY statements in the selection, but not commented ones", () => {
    const selection = { startLine: 1, startColumn: 1, endLine: 2, endColumn: 5 };
    expect(at({ text: "Raise it", filePath: "src/TAXCALC.cbl", selection })).toEqual([
      "copybooks/TAXSLAB.cpy",
      "src/TAXCALC.cbl",
    ]);
  });
  it("adds the files that declare the policy's fields, which the server needs in scope", () => {
    const withCopies = {
      ...repo,
      programs: [
        { ...repo.programs[0]!, id: "TAXCALC", file: "src/TAXCALC.cbl", copies: ["TAXSLAB"] },
      ],
    };
    const m = { text: "Minimum using SLAB-RATE", filePath: "src/TAXCALC.cbl" };
    const both = ["src/TAXCALC.cbl", "copybooks/TAXSLAB.cpy"];
    expect(policyScope(m, withCopies, files, () => src)).toEqual(both);
    const declared = (n: string) => (n === "SLAB-RATE" ? "copybooks/TAXSLAB.cpy" : undefined);
    expect(policyScope(m, { ...repo, programs: [] }, files, () => src, declared)).toEqual(both);
    // With nothing pointed at, the server searches every file.
    expect(policyScope({ text: m.text }, repo, files, () => src, declared)).toEqual([]);
  });
  it("drops paths outside the project", () => {
    expect(at({ text: "x", scope: ["../secret.cpy", "src/FORM16.cbl"] })).toEqual([
      "src/FORM16.cbl",
    ]);
  });
});

describe("a wider scope after a revision", () => {
  it("starts a fresh edit that repeats the earlier instructions", () => {
    const user = (action: "revise" | "edit", proposalId?: string) =>
      ({ kind: "user", id: "u", text: "Add a comment above it", action, proposalId }) as const;
    const chain = [
      { id: "A", instruction: "Rename X to Y." },
      { id: "B", instruction: "Keep PIC aligned", parentId: "A" },
    ];
    expect(widerRequest(user("revise", "B"), chain)).toEqual({
      text: "Rename X to Y. Keep PIC aligned. Add a comment above it.",
      action: "edit",
      fresh: true,
    });
    expect(widerRequest(user("edit"), chain)).toEqual({
      text: "Add a comment above it",
      action: "edit",
      fresh: false,
    });
  });
});

describe("restored proposals", () => {
  const turn = (proposalId: string) =>
    ({
      kind: "assistant",
      id: proposalId,
      phase: "done",
      text: "",
      restored: true,
      answer: { action: "edit", proposalId, citations: [], warnings: [] },
    }) as unknown as ChatItem;
  it("loads each proposal by id and marks the ones the server dropped", async () => {
    const items = [turn("P"), turn("GONE"), turn("DOWN")];
    const found = await lookupProposals(proposalIds(items), async (id) => {
      if (id === "P") return proposal;
      if (id === "GONE") throw new ApiError("Unknown proposal", 404, "missing");
      throw new Error("offline");
    });
    const [ok, gone, down] = withProposals(items, found) as Extract<
      ChatItem,
      { kind: "assistant" }
    >[];
    expect(ok!.answer?.proposal?.id).toBe("P");
    expect(gone!.proposalIssue).toEqual({ kind: "gone" });
    expect(down!.proposalIssue).toEqual({ kind: "failed", message: "offline" });
  });
  it("is open only for a pending proposal of the loaded revision", () => {
    expect(standingOf(proposal, "R")).toBe("open");
    expect(standingOf(proposal, "NEW")).toBe("stale");
    expect(standingOf(proposal, "R", { kind: "gone" })).toBe("expired");
    expect(standingOf({ ...proposal, status: "superseded" }, "R")).toBe("superseded");
  });
});
