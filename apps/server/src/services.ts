/**
 * Server services wired together: config, workspace, repository analysis, AI layer and proposal store.
 */
import { join } from "node:path";
import { ResponseCache } from "./ai/cache.js";
import { Governor } from "./ai/governor.js";
import { LlmService } from "./ai/llm.js";
import { OpenAICompatibleProvider } from "./ai/openai-compatible.js";
import type { LlmProvider } from "./ai/provider.js";
import type { AiDeps } from "./ai/tasks/context.js";
import type { Proposal } from "./ai/tasks/change.js";
import { apiKey, type Config } from "./config.js";
import { RepoService } from "./repo-service.js";
import { WorkspaceManager } from "./workspace/manager.js";

export interface EditCheck {
  /** failed-before: the saved code already has these errors, so the edit is not to blame. */
  compiled: "ok" | "failed" | "failed-before" | "unchecked";
  /** The first error, or why it was not compiled. */
  detail?: string;
}

export interface Services extends AiDeps {
  /** Commits approved texts as a new revision. `created` names the files that do not exist yet. */
  commitChanges?: (changes: Record<string, string>, created?: string[]) => string;
  /** Compiles an AI edit in the isolated runner. A compile error is recoverable, a safety refusal is not. */
  checkEdit?: (changes: Record<string, string>, signal: AbortSignal) => Promise<EditCheck>;
  proposals: Map<string, Proposal>;
  /** Receives one line for each AI request that failed. */
  log?: (line: string) => void;
}

export function createServices(
  cfg: Config,
  opts: { provider?: LlmProvider | null; workspaceId?: string } = {},
): Services {
  const manager = new WorkspaceManager(cfg.COBALT_HOME);
  const ws = manager.create(cfg.DEMO_REPO, opts.workspaceId ?? "demo");
  const key = apiKey(cfg);
  const provider =
    opts.provider === null
      ? undefined
      : (opts.provider ??
        (key
          ? new OpenAICompatibleProvider(
              cfg.LLM_PROVIDER,
              cfg.LLM_BASE_URL,
              key,
              cfg.LLM_TIMEOUT_MS,
            )
          : undefined));
  const llm = new LlmService(
    provider,
    new Governor(cfg.LLM_MODELS, cfg.LLM_TPM_BUDGET, cfg.LLM_RPM_BUDGET),
    new ResponseCache(join(cfg.COBALT_HOME, "ai-cache"), cfg.LLM_CACHE === "on"),
  );
  return { cfg, manager, repo: new RepoService(ws), llm, proposals: new Map() };
}
