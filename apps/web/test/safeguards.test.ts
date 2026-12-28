/**
 * Phase 5C safeguards: unsaved edits block every request that acts on the saved revision, edits from an
 * earlier revision are kept, answers say where they came from, and saved proposals and policy reviews are
 * restored without restoring any approval. Answers here are test inputs, never shown in the UI.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, post, postSse, setDirty } from "../src/api/client";
import type { Answer, Criteria, PolicyReview, ProposalV1 } from "../src/api/v1";
import { originOf } from "../src/chat/origin";
import { lookupProposals, ownedBy, recoverable } from "../src/chat/restore";
import { AssistantMessage } from "../src/components/chat/ChatMessage";
import { DiscardDialog } from "../src/components/ide/DiscardDialog";
import { editsKey, keptEdits, mergeEdits, withoutSaved } from "../src/ide/keptEdits";
import { isLocked, restoredReview, stageOf } from "../src/ide/usePolicyReview";

afterEach(() => {
  setDirty(false);
  vi.unstubAllGlobals();
});

describe("unsaved edits", () => {
  const ws = "/ai/v1/workspaces/payroll";
  const blocked = [
    "/change/intent",
    "/change/propose",
    "/change/approve",
    "/change/validate",
    "/change/validate-proposal",
    `${ws}/conversations/c/messages`,
    `${ws}/proposals/p/validate`,
    `${ws}/proposals/p/accept`,
    `${ws}/lineage/review`,
    `${ws}/criteria`,
  ];
  const fetched = () => {
    const f = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", f);
    return f;
  };

  it.each(blocked)("stop %s before anything is sent", async (path) => {
    const f = fetched();
    setDirty(true);
    await expect(post(path, {})).rejects.toMatchObject({ code: "unsaved" });
    await expect(postSse(path, {}, { onEvent: () => undefined })).rejects.toBeInstanceOf(ApiError);
    expect(f).not.toHaveBeenCalled();
  });
  it("do not stop saving, analysis, creating a conversation or rejecting", async () => {
    const f = fetched();
    setDirty(true);
    const free = ["/workspace/files", "/impact", `${ws}/conversations`, `${ws}/proposals/p/reject`];
    for (const p of free) await post(p, {});
    expect(f).toHaveBeenCalledTimes(free.length);
  });
  it("stop nothing once saved", async () => {
    const f = fetched();
    setDirty(false);
    for (const p of blocked) await post(p, {});
    expect(f).toHaveBeenCalledTimes(blocked.length);
  });
});

describe("edits from an earlier revision", () => {
  const storage = (data: Record<string, string>) =>
    ({
      length: Object.keys(data).length,
      key: (i: number) => Object.keys(data)[i] ?? null,
      getItem: (k: string) => data[k] ?? null,
    }) as unknown as Storage;
  it("are found for the same project only, never the open revision or empty ones", () => {
    const edits = JSON.stringify({ "src/A.cbl": "x" });
    const s = storage({
      [editsKey("payroll@new")]: edits,
      [editsKey("payroll@old")]: edits,
      [editsKey("payroll@older")]: "{}",
      [editsKey("payroll@broken")]: "{",
      [editsKey("banking@old")]: edits,
      "cobalt.aiConsent": "{}",
    });
    expect(keptEdits(s, "payroll@new")).toEqual([
      { key: editsKey("payroll@old"), revision: "old", edits: { "src/A.cbl": "x" } },
    ]);
    expect(keptEdits(s, null)).toEqual([]);
    expect(keptEdits(s, "local:demo")).toEqual([]);
  });
  it("are not overwritten by another tab on the same revision", () => {
    // Tab A stored its edit; tab B, which never saw it, then edits another file.
    const both = mergeEdits({ "src/A.cbl": "a" }, {}, { "src/B.cbl": "b" });
    expect(both).toEqual({ "src/A.cbl": "a", "src/B.cbl": "b" });
    // Tab B undoes its own edit only.
    expect(mergeEdits(both, { "src/B.cbl": "b" }, {})).toEqual({ "src/A.cbl": "a" });
    expect(mergeEdits(both, { "src/B.cbl": "b" }, { "src/B.cbl": "b" })).toEqual(both);
  });
  it("survive another tab's save, including a different edit to the same file", () => {
    const stored = { "src/A.cbl": "a", "src/B.cbl": "b" };
    expect(withoutSaved(stored, { "src/A.cbl": "a" })).toEqual({ "src/B.cbl": "b" });
    expect(withoutSaved({ "src/A.cbl": "newer" }, { "src/A.cbl": "a" })).toEqual({
      "src/A.cbl": "newer",
    });
  });
  it("discarding asks first and names the file", () => {
    const html = renderToStaticMarkup(
      createElement(DiscardDialog, {
        created: false,
        path: "src/TAXCALC.cbl",
        onDiscard: () => undefined,
        onCancel: () => undefined,
      }),
    );
    expect(html).toContain("Discard edits to TAXCALC.cbl?");
    expect(html).toContain("Keep edits");
  });
});

describe("where an answer came from", () => {
  const meta = (x: object) =>
    ({
      provider: "groq",
      model: "m",
      cached: false,
      durationMs: 1,
      attempts: [],
      ...x,
    }) as Answer["meta"];
  const shown = (m: Answer["meta"], restored = false) =>
    renderToStaticMarkup(
      createElement(AssistantMessage, {
        item: {
          kind: "assistant",
          id: "a",
          phase: "done",
          text: "t",
          restored,
          answer: {
            role: "assistant",
            text: "t",
            action: "explain",
            citations: [],
            warnings: [],
            ...(m ? { meta: m } : {}),
          } as Answer,
        },
        last: false,
        proposals: [],
        busy: false,
        onCite: () => undefined,
        onStop: () => undefined,
        onRetry: () => undefined,
        onSend: () => undefined,
        status: null,
        onRule: () => Promise.resolve(undefined),
        files: [],
        onTests: () => undefined,
      }),
    );
  it("is live only for a fresh reply from a real provider", () => {
    expect(originOf(meta({}))).toBe("live");
    expect(originOf(meta({ cached: true }))).toBe("cached");
    expect(originOf(meta({ provider: "fake" }))).toBe("fixture");
    expect(originOf(meta({ provider: "fake", cached: true }))).toBe("fixture");
    expect(originOf(undefined)).toBe("analysis");
  });
  it("is labelled on the message", () => {
    expect(shown(meta({}))).toMatch(/>live</);
    const cached = shown(meta({ cached: true, cachedAt: "2026-12-24T10:00:00Z" }));
    expect(cached).toContain("cached");
    expect(cached).not.toMatch(/>live</);
    const fixture = shown(meta({ provider: "fake" }));
    expect(fixture).toContain("test fixture, not AI");
    expect(fixture).not.toMatch(/>live</);
    expect(shown(undefined)).toContain("analyser only (no AI)");
    expect(shown(meta({}), true)).toContain("from saved conversation");
  });
});

describe("a stopped answer", () => {
  it("says that nothing changed, not the browser's abort text", () => {
    const html = renderToStaticMarkup(
      createElement(AssistantMessage, {
        item: {
          kind: "assistant",
          id: "a",
          phase: "cancelled",
          text: "",
          error: { code: "cancelled", error: "signal is aborted without reason" },
        },
        last: true,
        proposals: [],
        busy: false,
        onCite: () => undefined,
        onStop: () => undefined,
        onRetry: () => undefined,
        onSend: () => undefined,
        status: null,
        onRule: () => Promise.resolve(undefined),
        files: [],
        onTests: () => undefined,
      }),
    );
    expect(html).toContain("Your code was not changed.");
    expect(html).toContain("Retry");
    expect(html).not.toContain("aborted");
  });
});

describe("proposal recovery", () => {
  const p = {
    id: "P",
    workspaceId: "payroll",
    conversationId: "C",
    revision: "R",
    status: "pending",
  } as ProposalV1;
  const at = { workspaceId: "payroll", revision: "R" };
  it("needs the same project and revision, and a pending status", () => {
    expect(recoverable(p, at)).toBe(true);
    expect(recoverable({ ...p, revision: "R2" }, at)).toBe(false);
    expect(recoverable({ ...p, workspaceId: "banking" }, at)).toBe(false);
    for (const status of ["accepted", "rejected", "superseded"] as const)
      expect(recoverable({ ...p, status }, at)).toBe(false);
  });
  it("does not use a proposal from another conversation", async () => {
    const own = (c: string) => (x: ProposalV1) => ownedBy(x, "payroll", c);
    expect((await lookupProposals(["P"], async () => p, own("C"))).get("P")).toEqual({ found: p });
    expect((await lookupProposals(["P"], async () => p, own("D"))).get("P")).toHaveProperty(
      "failed",
    );
  });
});

describe("a saved policy review", () => {
  const criteria = { intent: { kind: "business_rule_change" } } as unknown as Criteria;
  const review = { reviewId: "V", potentiallyMissingFields: [] } as unknown as PolicyReview;
  const decisions = [{ key: "PAYSLIPS.PAY-NET-MON", accept: true, reason: "derived" }];
  it("restores decisions, the draft and the confirmation", () => {
    expect(restoredReview(criteria, review)).toEqual({ criteria, review, decisions: {} });
    const s = restoredReview(criteria, {
      ...review,
      decisions,
      draftCriteria: criteria,
      criteriaId: "ID",
    });
    expect(s.decisions).toEqual({ "PAYSLIPS.PAY-NET-MON": { accept: true, reason: "derived" } });
    expect(s.draft).toBe(criteria);
    expect(s.criteriaId).toBe("ID");
    expect(isLocked(s)).toBe(true);
  });
  it("reports its stage and stays open until confirmed", () => {
    expect(stageOf(review)).toBe("open");
    expect(stageOf({ draftCriteria: criteria })).toBe("drafted");
    expect(stageOf({ draft: criteria, criteriaId: "ID" })).toBe("confirmed");
    expect(isLocked({ review })).toBe(false);
  });
});
