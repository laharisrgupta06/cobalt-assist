/**
 * Proposal lifecycle and business-policy review logic: rate-limit waiting, completed-text replacement,
 * /policy routing, scope-expansion refs, field decisions (never preselected), the policy diff and the
 * passing-run rule for server accept.
 */
import { describe, expect, it } from "vitest";
import type { AiEvent, Conversation, Criteria, PolicyReview } from "../src/api/v1";
import { parseRef } from "../src/components/chat/AnswerExtras";
import { applyEvent, isBusy, itemsFrom, pendingAssistant } from "../src/chat/reducer";
import { policyCommand } from "../src/chat/useChat";
import { decisionsToSend, policyDiff } from "../src/ide/usePolicyReview";
import { parseTabId, tabId, tabTitle } from "../src/ide/tabs";
import { passingRun, type ValidationRun } from "../src/ide/useValidation";

const ev = (e: AiEvent) => e;

describe("streamed turn", () => {
  it("waits for the rate limit as a busy phase and resumes on generating", () => {
    let a = pendingAssistant("a");
    a = applyEvent(a, ev({ event: "waiting_for_rate_limit", data: { model: "m", waitMs: 4000 } }));
    expect(a.phase).toBe("waiting");
    expect(a.wait?.model).toBe("m");
    expect(isBusy(a)).toBe(true);
    a = applyEvent(a, ev({ event: "generating", data: { action: "explain" } }));
    expect(a.phase).toBe("generating");
    expect(a.wait).toBeUndefined();
  });

  it("replaces provisional tokens with the completed text", () => {
    let a = pendingAssistant("a");
    a = applyEvent(a, ev({ event: "token", data: { text: "See (src/A.cbl 3-4)" } }));
    const done = {
      role: "assistant",
      text: "See [[src/A.cbl:3-4]]",
      action: "explain",
      citations: [],
      warnings: [],
    } as unknown as Extract<AiEvent, { event: "completed" }>["data"];
    a = applyEvent(a, ev({ event: "completed", data: done }));
    expect(a.text).toBe("See [[src/A.cbl:3-4]]");
    expect(a.phase).toBe("done");
  });
});

describe("/policy", () => {
  it("strips the client-side command", () => {
    expect(policyCommand("/policy Raise the top rate")).toBe("Raise the top rate");
    expect(policyCommand("/POLICY  x")).toBe("x");
    expect(policyCommand("/edit x")).toBeNull();
  });
});

describe("scope expansion refs", () => {
  it("parses file:start-end and rejects anything else", () => {
    expect(parseRef("src/PAYROLL.cbl:70-82")).toEqual({
      file: "src/PAYROLL.cbl",
      start: 70,
      end: 82,
    });
    expect(parseRef("src/A.cbl:9-3")).toBeNull();
    expect(parseRef("TAXCALC")).toBeNull();
  });
});

const review = {
  proposedFields: ["PAYSLIPS.PAY-TDS-MON"],
  potentiallyMissingFields: ["PAYSLIPS.PAY-NET-MON", "DEPTRPT.*"],
} as unknown as PolicyReview;

describe("field decisions", () => {
  it("requires a decision and a reason for every suggested field", () => {
    expect(decisionsToSend(review, {})).toMatch(/Decide on PAYSLIPS.PAY-NET-MON/);
    expect(
      decisionsToSend(review, {
        "PAYSLIPS.PAY-NET-MON": { accept: true, reason: "" },
        "DEPTRPT.*": { accept: false, reason: "x" },
      }),
    ).toMatch(/reason for PAYSLIPS.PAY-NET-MON/);
  });

  it("sends every suggestion and only explicit removals of AI fields", () => {
    const out = decisionsToSend(review, {
      "PAYSLIPS.PAY-NET-MON": { accept: true, reason: "Net pay subtracts withholding" },
      "DEPTRPT.*": { accept: false, reason: "Report out of scope" },
      "PAYSLIPS.PAY-TDS-MON": { accept: null, reason: "" },
    });
    expect(out).toEqual([
      { key: "PAYSLIPS.PAY-NET-MON", accept: true, reason: "Net pay subtracts withholding" },
      { key: "DEPTRPT.*", accept: false, reason: "Report out of scope" },
    ]);
  });
});

describe("policy diff", () => {
  const base = {
    intent: {
      kind: "business_rule_change",
      description: "d",
      scope: [],
      expectChange: [{ dataset: "PAYSLIPS", fields: ["PAY-TDS-MON"] }],
    },
    rules: [],
    examples: [],
    assumptions: [],
  } as unknown as Criteria;
  it("lists added and removed expected fields and new assumptions", () => {
    const after = structuredClone(base) as Criteria & { intent: { expectChange: unknown[] } };
    after.intent.expectChange = [{ dataset: "PAYSLIPS", fields: ["PAY-NET-MON"] }];
    after.assumptions = ["Accepted PAYSLIPS.PAY-NET-MON — reason"];
    expect(policyDiff(base, after)).toEqual({
      added: ["PAYSLIPS.PAY-NET-MON"],
      removed: ["PAYSLIPS.PAY-TDS-MON"],
      assumptions: ["Accepted PAYSLIPS.PAY-NET-MON — reason"],
    });
  });
});

describe("server accept", () => {
  const run = (verdict: string, status: ValidationRun["status"] = "done") =>
    ({
      proposalId: "p",
      summary: "",
      startedAt: "",
      status,
      assessment: { verdict, result: { runId: "RUN" } },
    }) as unknown as ValidationRun;
  it("needs a finished run with a passing top-level verdict", () => {
    expect(passingRun(run("pass"))).toBe("RUN");
    expect(passingRun(run("needs-review"))).toBeNull();
    expect(passingRun(run("pass", "running"))).toBeNull();
    expect(passingRun(undefined)).toBeNull();
  });
});

describe("policy tab", () => {
  it("round-trips", () => {
    expect(tabId({ kind: "policy" })).toBe("policy");
    expect(parseTabId("policy")).toEqual({ kind: "policy" });
    expect(tabTitle({ kind: "policy" })).toBe("Business impact review");
  });
});

it("asks again about the same change after a reload, and not about an older one", () => {
  const turn = (role: "user" | "assistant", action: string, proposalId?: string) => ({
    role,
    action,
    text: "",
    citations: [],
    warnings: [],
    ...(proposalId ? { proposalId } : {}),
  });
  const parents = (...messages: object[]) =>
    itemsFrom({ id: "C", messages } as unknown as Conversation).flatMap((i) =>
      i.kind === "user" ? [i.proposalId] : [],
    );
  const first = [turn("user", "edit"), turn("assistant", "edit", "P1")];
  expect(parents(...first, turn("user", "repair", "P1"))).toEqual([undefined, "P1"]);
  // This /fix was about the saved code.
  expect(parents(...first, turn("user", "repair"))).toEqual([undefined, undefined]);
  expect(parents(...first, turn("user", "revise"))).toEqual([undefined, "P1"]);
});
