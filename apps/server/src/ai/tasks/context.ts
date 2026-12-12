/** Shared dependencies for AI tasks. */
import type { Config } from "../../config.js";
import type { RepoService } from "../../repo-service.js";
import type { WorkspaceManager } from "../../workspace/manager.js";
import type { LlmService } from "../llm.js";

export interface AiDeps {
  cfg: Config;
  repo: RepoService;
  llm: LlmService;
  manager: WorkspaceManager;
}
