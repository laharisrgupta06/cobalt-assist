/**
 * Express application. Routes beyond /api/health arrive in Gate 5.
 */
import express, { type Express } from "express";
import { CORE_VERSION } from "@cobalt/core";
import { cobcVersion } from "./cobc/runner.js";
import type { Config } from "./config.js";
import type { WorkspaceManager } from "./workspace/manager.js";

export interface AppDeps {
  cfg: Config;
  manager: WorkspaceManager;
}

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "2mb" }));
  app.get("/api/health", async (_req, res) => {
    res.json({
      ok: true,
      core: CORE_VERSION,
      cobc: await cobcVersion({ cobc: deps.cfg.COBC_PATH, timeoutMs: 10_000 }),
    });
  });
  return app;
}
