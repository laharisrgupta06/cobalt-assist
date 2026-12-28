/**
 * Typed client for AI v1 (`/api/ai/v1`, docs/API_CONTRACTS.md). Types come from @cobalt/server only.
 * Streaming turns use POST + SSE through the shared `postSse` reader, with an AbortSignal for Stop.
 */
import type {
  AiEvent,
  AiStatus,
  Answer,
  Assessment,
  CompileResult,
  Conversation,
  Criteria,
  MessageRequest,
  ProgramRun,
  ProposalV1,
  StageEvent,
  ValidationResult,
} from "@cobalt/server";
import type { FieldImpact, FieldQuery, IntentSpec } from "@cobalt/core";
import { ApiError, post, postSse, request } from "./client";

export type {
  AiEvent,
  AiStatus,
  Answer,
  Assessment,
  CompileResult,
  Conversation,
  Criteria,
  FieldImpact,
  FieldQuery,
  MessageRequest,
  ProgramRun,
  ProposalV1,
  StageEvent,
  ValidationResult,
};

/** The deterministic business-impact review attached to a policy answer (`policyReview`). */
export type PolicyReview = NonNullable<Answer["policyReview"]>;
/** What an `/edit` should change, for the developer to confirm before any code is written. */
export type RuleDraft = NonNullable<Answer["ruleDraft"]>;
export type NewFile = NonNullable<Answer["newFile"]>;
export type FieldDecision = { key: string; accept: boolean; reason: string };
export type Target = NonNullable<MessageRequest["targets"]>[number];

/** GET /readiness: local checks only, no inference. */
export interface Readiness {
  workspace: boolean;
  compiler: string;
  compilerAvailable: boolean;
  configured: boolean;
  models: unknown;
  /**
   * Execution permissions from the project server with the Docker runner (docs/ISOLATED_EXECUTION.md on
   * feat/workspace-execution). Absent on servers without it; the UI then never claims isolation.
   */
  mode?: "isolated" | "standalone" | "reviewed-only" | "analysis";
  dockerAvailable?: boolean;
  isolatedRunnerOperational?: boolean;
  nativeCompilerAvailable?: boolean;
  reviewedSampleExecution?: boolean;
  aiGeneratedExecution?: boolean;
  standaloneCompilation?: boolean;
  /** An imported project's programs can run one at a time (POST /execution/run). */
  programRun?: boolean;
  /** The main programs of an imported project. */
  programs?: string[];
  /** Why the isolated runner is not in use (a short code). */
  reason?: string | null;
}

const BASE = "/ai/v1";
const ws = (workspaceId: string) => `${BASE}/workspaces/${encodeURIComponent(workspaceId)}`;

export const v1 = {
  status: () => request<AiStatus>(`${BASE}/status`),
  conversations: (workspaceId: string) =>
    request<Conversation[]>(`${ws(workspaceId)}/conversations`),
  conversation: (workspaceId: string, id: string) =>
    request<Conversation>(`${ws(workspaceId)}/conversations/${encodeURIComponent(id)}`),
  createConversation: (workspaceId: string, revision: string, title?: string) =>
    post<Conversation>(`${ws(workspaceId)}/conversations`, {
      revision,
      ...(title ? { title } : {}),
    }),
  deleteConversation: (workspaceId: string, id: string) =>
    request<void>(`${ws(workspaceId)}/conversations/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  cancel: (workspaceId: string, id: string) =>
    request<void>(`${ws(workspaceId)}/conversations/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
    }),
  proposal: (workspaceId: string, id: string) =>
    request<ProposalV1>(`${ws(workspaceId)}/proposals/${encodeURIComponent(id)}`),
  rejectProposal: (workspaceId: string, id: string, revision: string) =>
    post<ProposalV1>(`${ws(workspaceId)}/proposals/${encodeURIComponent(id)}/reject`, { revision }),
  /** Runs the real compile, regression and business checks on a copy; never applies the change. */
  validateProposal: (workspaceId: string, id: string, revision: string) =>
    post<Assessment>(`${ws(workspaceId)}/proposals/${encodeURIComponent(id)}/validate`, {
      revision,
    }),
  /** Writes a proposal with a passing, reviewed run into the server's working copy. */
  acceptProposal: (workspaceId: string, id: string, revision: string, runId: string) =>
    post<ProposalV1>(`${ws(workspaceId)}/proposals/${encodeURIComponent(id)}/accept`, {
      revision,
      runId,
      confirmed: true,
    }),
  readiness: () => request<Readiness>(`${BASE}/readiness`),
  lineage: (workspaceId: string, revision: string, query: FieldQuery) =>
    post<FieldImpact>(`${ws(workspaceId)}/lineage`, { revision, query }),
  lineageReview: (
    workspaceId: string,
    revision: string,
    query: FieldQuery,
    criteria: Criteria,
    decisions?: FieldDecision[],
    reviewId?: string,
  ) =>
    post<PolicyReview & { draftCriteria?: Criteria }>(`${ws(workspaceId)}/lineage/review`, {
      revision,
      query,
      reviewId,
      criteria,
      ...(decisions ? { decisions } : {}),
    }),
  confirmCriteria: (workspaceId: string, revision: string, criteria: Criteria, reviewId?: string) =>
    post<{ criteriaId: string }>(`${ws(workspaceId)}/criteria`, {
      revision,
      confirmed: true,
      reviewId,
      criteria,
    }),
};

/** The isolated runner's own routes; servers without it answer 404 and the UI does not offer them. */
export const execution = {
  /** Compiles the saved revision in the runner. Approves nothing. */
  compile: (revision: string) =>
    post<{ revision: string; ok: boolean; results: CompileResult[] }>("/execution/compile", {
      revision,
    }),
  /** Runs one main program of an imported project, after the person pressed Run program. */
  run: (revision: string, program: string) =>
    post<ProgramRun>("/execution/run", { revision, program, confirmed: true }),
  /**
   * Runs unsaved edits (full file texts) against the saved revision in the runner. `confirmed` states that
   * the person reviewed them. With `program`, only the jobs that this source file needs are run. A preview
   * only: it cannot be used to accept or approve anything.
   */
  preview: (
    revision: string,
    changes: Record<string, string>,
    intent: IntentSpec,
    program?: string,
  ) =>
    post<ValidationResult>("/execution/validate", {
      revision,
      confirmed: true,
      changes,
      intent,
      ...(program ? { program } : {}),
    }),
};

const EVENTS = new Set<AiEvent["event"]>([
  "request_started",
  "retrieving_context",
  "context_ready",
  "waiting_for_rate_limit",
  "generating",
  "token",
  "citation",
  "proposal_ready",
  "validation_required",
  "completed",
  "cancelled",
  "error",
]);

/** Narrow a raw SSE frame to a typed AI event; unknown events are ignored. */
export function toAiEvent(event: string, data: unknown): AiEvent | null {
  if (!EVENTS.has(event as AiEvent["event"]) || typeof data !== "object" || data === null)
    return null;
  return { event, data } as AiEvent;
}

/** Send one message and stream the turn. Resolves when the stream ends. */
export function streamMessage(
  workspaceId: string,
  conversationId: string,
  body: MessageRequest,
  onEvent: (e: AiEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  return postSse(
    `${ws(workspaceId)}/conversations/${encodeURIComponent(conversationId)}/messages/stream`,
    body,
    {
      signal,
      onEvent: (name, data) => {
        const e = toAiEvent(name, data);
        if (e) onEvent(e);
      },
    },
  );
}

/** The `code` of an API failure body (`{error, code}`), when the server sent one. */
export function failureCode(e: unknown): string | undefined {
  return e instanceof ApiError ? e.code : undefined;
}
