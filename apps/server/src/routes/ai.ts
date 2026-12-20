import { resolve, join } from "node:path";
import { REPO_ROOT } from "../config.js";
/**
 * AI routes: explanation (SSE), intent drafting, proposals and AI-proposal validation with repair (SSE).
 */
import { Router } from "express";
import type { IntentSpec } from "@cobalt/core";
import { explain, type ExplainInput } from "../ai/tasks/explain.js";
import { checkIntent, draftIntent, propose, validateProposal } from "../ai/tasks/change.js";
import { LlmUnavailableError } from "../ai/llm.js";
import { writeEvidence } from "../evidence/report.js";
import type { Services } from "../services.js";
import { openSse } from "../sse.js";

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function aiRoutes(s: Services): Router {
  const r = Router();
  // Imported projects need explicit provider consent through v1.
  r.use(
    ["/explain", "/change/intent", "/change/propose", "/change/validate-proposal"],
    (req, res, next) => {
      if (req.path === "/check" || resolve(s.cfg.DEMO_REPO) === join(REPO_ROOT, "demo-repo"))
        return next();
      res.status(403).json({ error: "Use AI v1 and confirm the provider for imported projects" });
    },
  );

  r.post("/explain", async (req, res) => {
    const sse = openSse(res);
    try {
      const result = await explain(
        s,
        req.body as ExplainInput,
        (delta) => sse.send("delta", { text: delta }),
        (event) => sse.send("status", event),
      );
      sse.send("done", result);
    } catch (err) {
      sse.send("error", { error: message(err), unavailable: err instanceof LlmUnavailableError });
    }
    sse.end();
  });

  r.post("/change/intent", async (req, res) => {
    const { request } = (req.body ?? {}) as { request?: string };
    if (!request?.trim()) {
      res.status(400).json({ error: "request is required" });
      return;
    }
    try {
      const seeds = s.repo.seedsForRequest(request);
      const out = await draftIntent(s, request);
      res.json({ ...out, seeds });
    } catch (err) {
      res.status(err instanceof LlmUnavailableError ? 503 : 500).json({ error: message(err) });
    }
  });

  r.post("/change/intent/check", (req, res) => {
    res.json({ issues: checkIntent(req.body as IntentSpec, s) });
  });

  r.post("/change/propose", async (req, res) => {
    const body = (req.body ?? {}) as {
      request?: string;
      intent?: IntentSpec;
      seeds?: string[];
      bypassCache?: boolean;
    };
    if (!body.request || !body.intent) {
      res.status(400).json({ error: "request and intent are required" });
      return;
    }
    try {
      const p = await propose(s, {
        request: body.request,
        intent: body.intent,
        ...(body.seeds ? { seeds: body.seeds } : {}),
        ...(body.bypassCache ? { bypassCache: true } : {}),
      });
      s.proposals.set(p.id, p);
      res.json(p);
    } catch (err) {
      res.status(err instanceof LlmUnavailableError ? 503 : 500).json({ error: message(err) });
    }
  });

  r.post("/change/validate-proposal", async (req, res) => {
    const { proposalId, intent } = (req.body ?? {}) as { proposalId?: string; intent?: IntentSpec };
    const p = proposalId ? s.proposals.get(proposalId) : undefined;
    const sse = openSse(res);
    if (!p) {
      sse.send("error", { error: `unknown proposal ${proposalId ?? ""}` });
      sse.end();
      return;
    }
    try {
      const out = await validateProposal(s, p, intent ?? p.intent, (e) => sse.send(e.type, e));
      s.proposals.set(out.proposal.id, out.proposal);
      const evidence = writeEvidence(s.cfg.COBALT_HOME, out.result);
      sse.send("done", { ...out, evidence: evidence.markdown });
    } catch (err) {
      sse.send("error", { error: message(err), unavailable: err instanceof LlmUnavailableError });
    }
    sse.end();
  });
  return r;
}
