import { z } from "zod";
import type { IntentSpec, RepoAnalysis, ProposedEdit } from "@cobalt/core";
import type { ValidationResult, ValidationRequest } from "../characterize/harness.js";
import type { Answer } from "./assistant.js";
import type { Criteria } from "./criteria.js";
import type { outputCatalogue } from "./tasks/change.js";
import type { LanguageAdapter } from "./language.js";
import type { Services } from "../services.js";
import type { CitationCheck } from "./verify.js";
import type { LlmMeta } from "./llm.js";
export const actions = [
  "question",
  "explain",
  "lookup",
  "impact",
  "debug",
  "plan",
  "generate",
  "edit",
  "refactor",
  "test",
  "repair",
  "revise",
  "assertions",
] as const;
export const revisionZ = z.strictObject({ revision: z.string().min(1) });
const line = z.number().int().positive();
export const createZ = revisionZ.extend({ title: z.string().trim().min(1).max(120).optional() });
export const messageZ = revisionZ.extend({
  instruction: z.string().trim().min(1).max(4000),
  provider: z.string().optional(),
  action: z.enum(actions).optional(),
  filePath: z.string().optional(),
  selection: z
    .strictObject({ startLine: line, endLine: line, startColumn: line, endColumn: line })
    .optional(),
  targets: z
    .array(z.strictObject({ file: z.string(), start: line, end: line }))
    .min(1)
    .max(12)
    .optional(),
  scope: z.array(z.string()).max(12).optional(),
  newFiles: z.array(z.string()).max(6).optional(),
  proposalId: z.string().optional(),
  criteriaId: z.string().optional(),
  /** For an edit. "ask": draft a rule first. "nothing": no result may change. "none": go on without a rule. */
  expectation: z.enum(["ask", "nothing", "none"]).optional(),
  repairMode: z.literal("numeric_literal").optional(),
  bypassCache: z.boolean().optional(),
});
export type MessageRequest = z.infer<typeof messageZ>;
export type CreateConversation = z.infer<typeof createZ>;
export type Action = (typeof actions)[number];
export type Citation = CitationCheck & { revision: string };
export interface AiStatus {
  workspaceId: string;
  revision: string;
  provider: string;
  destination: string;
  configured: boolean;
  models: string[];
  language: string;
  capabilities: LanguageAdapter<RepoAnalysis>["capabilities"];
  catalogue: ReturnType<typeof outputCatalogue>;
  /** Input files whose original values a rule may read. */
  inputs: ReturnType<typeof outputCatalogue>;
}
export type ConfirmCriteria = { revision: string; confirmed: true; criteria: Criteria };
export type CriteriaReceipt = { criteriaId: string };
export type ProposalRequest = { revision: string };
export interface StreamPayloads {
  request_started: { conversationId: string };
  retrieving_context: { action: Action };
  context_ready: ContextInfo;
  waiting_for_rate_limit: { model: string; waitMs: number };
  generating: { action: Action };
  token: { text: string };
  citation: Citation;
  proposal_ready: { proposalId: string };
  validation_required: { checks: string[] };
  completed: Answer;
  cancelled: ApiFailure;
  error: ApiFailure;
}
export type EventName = keyof StreamPayloads;
export type AiEvent = { [K in EventName]: { event: K; data: StreamPayloads[K] } }[EventName];
export type AcceptRequest = ProposalRequest & { runId: string; confirmed: true };
export interface ApiFailure {
  code: string;
  error: string;
}
export interface ContextInfo {
  refs: string[];
  symbols: string[];
  tokens: number;
  dropped: number;
}
export interface Turn {
  criteria?: Criteria;
  policyReview?: ReturnType<typeof import("./lineage.js").review> & {
    reviewId?: string;
    decisions?: z.infer<typeof import("./lineage.js").decisionZ>[];
    draftCriteria?: Criteria;
    criteriaId?: string;
  };
  proposal?: import("./drafts.js").ProposalV1;
  /** What an edit should change, for the developer to confirm. No code has been written yet. */
  ruleDraft?: import("./rule-draft.js").RuleDraft;
  /** /generate without a file name: the developer confirms or changes the suggested one. */
  newFile?: import("./commands.js").NewFile;
  verification?: { source: "verified" | "unverified"; interpretation: boolean };
  role: "user" | "assistant";
  text: string;
  action: Action;
  citations: Citation[];
  context?: ContextInfo;
  meta?: LlmMeta;
  /** On an answer, the change that it holds. On a revision or repair, the change that it was about. */
  proposalId?: string;
  warnings: string[];
}
export interface Conversation {
  id: string;
  workspaceId: string;
  revision: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: Turn[];
  summary: string;
  proposals: string[];
  pendingProposalIds?: string[];
  lastValidation?: Pick<ValidationResult, "runId" | "verdict">;
}
export interface Draft {
  id: string;
  workspaceId: string;
  revision: string;
  instruction: string;
  summary: string;
  assumptions: string[];
  warnings: string[];
  edits: (ProposedEdit & { explanation: string })[];
  changes: Record<string, string>;
  originals: Record<string, string>;
  diff: string;
  status: "accepted" | "pending" | "superseded" | "rejected";
  intent: IntentSpec;
  requiredValidation: string[];
}
export interface WorkspacePort {
  resolve(id: string): Services;
  snapshot(id: string): { revision: string; analysis: RepoAnalysis };
  execute(request: ValidationRequest): Promise<ValidationResult>;
}
