export { createApp, type AppDeps } from "./app.js";
export { loadConfig, REPO_ROOT, type Config } from "./config.js";
export { WorkspaceManager, listFiles, type Workspace } from "./workspace/manager.js";
export { confine, PathError } from "./workspace/paths.js";
export { buildAll, cobcVersion, type CompileResult } from "./cobc/runner.js";
export type { ProgramRun } from "./cobc/standalone.js";
export { parseDiagnostics, type CobcDiagnostic } from "./cobc/diagnostics.js";
export { checkCandidate, type DenylistFinding } from "./cobc/denylist.js";
export { runJobChain, type JobRun, type StepResult } from "./characterize/job-runner.js";
export {
  validate,
  type ValidationRequest,
  type ValidationResult,
  type PartialRun,
  type StageEvent,
  type Verdict,
} from "./characterize/harness.js";
export { renderEvidenceMarkdown, writeEvidence } from "./evidence/report.js";
export { apiKey } from "./config.js";
export {
  OpenAICompatibleProvider,
  rateFromHeaders,
  modelParams,
  toProviderError,
} from "./ai/openai-compatible.js";
export {
  ProviderError,
  type LlmProvider,
  type ChatRequest,
  type ChatMessage,
  type Usage,
  type RateInfo,
  type JsonSchemaSpec,
  type StreamChunk,
} from "./ai/provider.js";
export { createServices, type Services } from "./services.js";
export { RepoService } from "./repo-service.js";
export { Governor, type ModelStatus } from "./ai/governor.js";
export { ResponseCache, cacheKey, type CacheEntry } from "./ai/cache.js";
export {
  LlmService,
  LlmUnavailableError,
  type LlmEvent,
  type LlmMeta,
  type CallOptions,
} from "./ai/llm.js";
export {
  verifyAnswer,
  checkCitations,
  unknownIdentifiers,
  packRanges,
  type Verification,
  type CitationCheck,
} from "./ai/verify.js";
export {
  explain,
  explainContext,
  type ExplainInput,
  type ExplainResult,
} from "./ai/tasks/explain.js";
export {
  draftIntent,
  checkIntent,
  outputCatalogue,
  propose,
  repair,
  validateProposal,
  type Proposal,
  type ValidateEvent,
} from "./ai/tasks/change.js";

export type * from "./ai/contracts.js";

export type { Answer } from "./ai/assistant.js";
export type { ProposalV1 } from "./ai/drafts.js";
export type { Criteria, Assessment } from "./ai/criteria.js";
export type { LanguageAdapter } from "./ai/language.js";
