/**
 * Typed client for AI v1 (`/api/ai/v1`, docs/API_CONTRACTS.md). Types come from @cobalt/server only.
 * Streaming turns use POST + SSE through the shared `postSse` reader, with an AbortSignal for Stop.
 */
import type {
  AiEvent,
  AiStatus,
  Answer,
  Conversation,
  MessageRequest,
  ProposalV1,
} from "@cobalt/server";
import { ApiError, post, postSse, request } from "./client";

export type { AiEvent, AiStatus, Answer, Conversation, MessageRequest, ProposalV1 };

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
};

const EVENTS = new Set<AiEvent["event"]>([
  "request_started",
  "retrieving_context",
  "context_ready",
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
