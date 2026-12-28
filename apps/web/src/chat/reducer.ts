/**
 * Chat view model. A conversation is a list of user and assistant items; an assistant item is built up from
 * the turn's SSE events. Streamed tokens are provisional: `completed` replaces them with the server's text,
 * and `error` / `cancelled` discard them (docs/API_CONTRACTS.md).
 */
import type { AiEvent, Answer, Conversation, MessageRequest } from "../api/v1";

export interface Selection {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
}

export interface UserItem {
  kind: "user";
  id: string;
  text: string;
  filePath?: string;
  selection?: Selection;
  scope?: string[];
  action?: NonNullable<MessageRequest["action"]>;
  proposalId?: string;
  targets?: NonNullable<MessageRequest["targets"]>;
  criteriaId?: string;
  expectation?: NonNullable<MessageRequest["expectation"]>;
  newFiles?: string[];
  repairMode?: "numeric_literal";
}

export type Phase =
  "starting" | "retrieving" | "waiting" | "generating" | "done" | "error" | "cancelled";

export interface AssistantItem {
  kind: "assistant";
  id: string;
  phase: Phase;
  /** Provisional while streaming; the server's final text once done. */
  text: string;
  answer?: Answer;
  context?: { refs: string[]; tokens: number; dropped: number };
  checks?: string[];
  /** Set while the server waits for the provider's rate-limit window (`waiting_for_rate_limit`). */
  wait?: { model: string; waitMs: number; since: number };
  error?: { code: string; error: string };
  /** From a saved conversation rather than this session's stream. */
  restored?: boolean;
  /** The server no longer holds this turn's proposal, or could not be asked about it. */
  proposalIssue?: { kind: "gone" } | { kind: "failed"; message: string };
}

export type ChatItem = UserItem | AssistantItem;

export const PHASE_LABEL: Record<Phase, string> = {
  starting: "Starting",
  retrieving: "Finding relevant code",
  waiting: "Waiting for the provider's rate limit",
  generating: "Writing",
  done: "",
  error: "Failed",
  cancelled: "Stopped",
};

export const isBusy = (a: AssistantItem): boolean =>
  a.phase === "starting" ||
  a.phase === "retrieving" ||
  a.phase === "waiting" ||
  a.phase === "generating";

export function pendingAssistant(id: string): AssistantItem {
  return { kind: "assistant", id, phase: "starting", text: "" };
}

export function applyEvent(a: AssistantItem, e: AiEvent): AssistantItem {
  switch (e.event) {
    case "request_started":
      return { ...a, phase: "starting" };
    case "retrieving_context":
      return { ...a, phase: "retrieving" };
    case "context_ready":
      return {
        ...a,
        context: { refs: e.data.refs, tokens: e.data.tokens, dropped: e.data.dropped },
      };
    case "waiting_for_rate_limit":
      return {
        ...a,
        phase: "waiting",
        wait: { model: e.data.model, waitMs: e.data.waitMs, since: Date.now() },
      };
    case "generating":
      return { ...a, phase: "generating", wait: undefined };
    case "token":
      return { ...a, phase: "generating", wait: undefined, text: a.text + e.data.text };
    case "validation_required":
      return { ...a, checks: e.data.checks };
    case "completed":
      // Provisional tokens are replaced: the server may have normalised citations in the final text.
      return { ...a, phase: "done", wait: undefined, text: e.data.text, answer: e.data };
    case "cancelled":
      return { ...a, phase: "cancelled", text: "", error: e.data };
    case "error":
      return { ...a, phase: "error", text: "", error: e.data };
    default:
      // citation and proposal_ready arrive inside `completed` too; the final answer is the source.
      return a;
  }
}

/** Stream ended without a terminal event (connection dropped). */
export function interrupted(a: AssistantItem, message: string): AssistantItem {
  return isBusy(a)
    ? { ...a, phase: "error", text: "", error: { code: "network", error: message } }
    : a;
}

/**
 * The proposal that a revision or repair was about. Older conversations did not keep it: a revision always
 * has one, so it is the latest before the turn. A repair without one was about the saved code.
 */
function parentOf(c: Conversation, i: number): { proposalId?: string } {
  const turn = c.messages[i]!;
  if (turn.proposalId || turn.action === "repair")
    return turn.proposalId ? { proposalId: turn.proposalId } : {};
  const id = c.messages
    .slice(0, i)
    .reverse()
    .find((t) => t.proposalId)?.proposalId;
  return id ? { proposalId: id } : {};
}

/**
 * Items for a saved conversation. A turn keeps whatever the server stored: always text, citations and
 * meta, and the policy, its review and the proposal when present.
 */
export function itemsFrom(c: Conversation): ChatItem[] {
  return c.messages.map((t, i): ChatItem =>
    t.role === "user"
      ? {
          kind: "user",
          id: `${c.id}:${i}`,
          text: t.text,
          // Kept so Retry and the wider-scope form resend the turn as what it was.
          action: t.action,
          ...(t.action === "revise" || t.action === "repair" ? parentOf(c, i) : {}),
        }
      : {
          kind: "assistant",
          id: `${c.id}:${i}`,
          phase: "done",
          text: t.text,
          answer: t,
          restored: true,
        },
  );
}

/** Citation lookup for Markdown chips: only valid citations from a completed answer may open. */
export function citationState(
  a: AssistantItem,
  c: { file: string; start: number; end: number },
): { status: "verified" | "unverified" | "pending"; reason?: string; clickable: boolean } {
  if (!a.answer) return { status: "pending", clickable: false };
  const hit = a.answer.citations.find(
    (x) => x.file === c.file && x.start === c.start && x.end === c.end,
  );
  if (!hit) return { status: "unverified", reason: "Not checked by the server", clickable: false };
  return hit.valid
    ? { status: "verified", clickable: true }
    : { status: "unverified", reason: hit.reason ?? "Failed the server's check", clickable: false };
}
