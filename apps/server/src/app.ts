import { intelligence } from "./routes/intelligence.js";
import { reviewRoutes } from "./routes/review.js";
/**
 * Express application: read-only analysis routes and AI routes under /api.
 */
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { CORE_VERSION } from "@cobalt/core";
import { cobcVersion } from "./cobc/runner.js";
import { aiRoutes } from "./routes/ai.js";
import { readRoutes } from "./routes/read.js";
import type { Services } from "./services.js";
import { PathError } from "./workspace/paths.js";

export type AppDeps = Services;

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "2mb" }));
  app.get("/api/health", async (_req, res) => {
    res.json({
      ok: true,
      core: CORE_VERSION,
      cobc: await cobcVersion({ cobc: deps.cfg.COBC_PATH, timeoutMs: 10_000 }),
      ai: deps.llm.configured,
    });
  });
  app.use("/api", readRoutes(deps));
  app.use("/api", reviewRoutes(deps));
  app.use("/api/ai/v1", intelligence(deps));
  app.use("/api", aiRoutes(deps));
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status =
      err instanceof PathError ? 400 : (err as { code?: string }).code === "ENOENT" ? 404 : 500;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  });
  return app;
}
