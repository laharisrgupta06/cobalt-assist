import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Router } from "express";
import { z } from "zod";
import { analyzeImpact, applyFilePatch, parsePatch } from "@cobalt/core";
import {
  checkIntent,
  impactSummary,
  intentZ,
  validateProposal,
  type Proposal,
} from "../ai/tasks/change.js";
import { validate, type ValidationResult } from "../characterize/harness.js";
import { writeEvidence, renderEvidenceMarkdown } from "../evidence/report.js";
import type { Services } from "../services.js";
import { openSse } from "../sse.js";

const input = z.object({
  request: z.string().trim().min(1),
  intent: intentZ,
  changes: z.record(z.string(), z.string()),
  proposalId: z.string().optional(),
});
export function reviewRoutes(s: Services) {
  const r = Router();
  const ws = s.repo.workspace;
  const a = s.repo.analysis;
  let revision = 0;
  let pending: { result: ValidationResult; changes: Record<string, string> } | undefined;
  function invalidate() {
    revision++;
    pending = undefined;
  }

  r.get("/change/draft", (_req, res) => {
    const read = (file: string) =>
      readFileSync(join(s.cfg.DEMO_REPO, "scenarios", "budget-2027", file), "utf8");
    const changes: Record<string, string> = {};
    for (const fp of parsePatch(read("naive.patch")))
      changes[fp.path] = applyFilePatch(s.manager.readFile(ws, "baseline", fp.path), fp);
    res.json({ changes, intent: intentZ.parse(JSON.parse(read("intent.json"))) });
  });
  r.post("/change/validate", async (req, res) => {
    const parsed = input.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid change or intent" });
    const { request, intent, proposalId, changes } = parsed.data;
    const issues = checkIntent(intent, s);
    const paths = Object.keys(changes);
    if (issues.length || !paths.length || paths.some((f) => !Object.hasOwn(a.files, f)))
      return res.status(400).json({ error: issues.join("; ") || "Choose existing COBOL sources" });
    let proposal: Proposal | undefined = proposalId ? s.proposals.get(proposalId) : undefined;
    if (
      proposalId &&
      (!proposal ||
        proposal.request !== request ||
        JSON.stringify(proposal.intent) !== JSON.stringify(intent) ||
        JSON.stringify(proposal.changes) !== JSON.stringify(changes) ||
        proposal.results.some((x) => x.status === "rejected"))
    )
      return res.status(409).json({ error: "Proposal is stale or has rejected anchors" });
    invalidate();
    const ticket = revision;
    const stream = openSse(res);
    try {
      let result: ValidationResult;
      let attempts: { proposalId: string; verdict: string }[] = [];
      if (proposal) {
        const out = await validateProposal(s, proposal, intent, (e) => stream.send(e.type, e));
        proposal = out.proposal;
        result = out.result;
        attempts = out.attempts;
        s.proposals.set(proposal.id, proposal);
      } else {
        result = await validate(
          { workspace: ws, changes, intent, request, source: "manual", label: "Developer change" },
          s,
          (stage) => stream.send("stage", { stage, attempt: 1 }),
        );
      }
      if (ticket !== revision || ws.isCurrent?.() === false)
        throw new Error("Workspace changed. Validate again.");
      const candidate = proposal?.changes ?? changes;
      const seeds = [...a.graph.nodes.values()]
        .filter(
          (n) =>
            n.origin &&
            Object.hasOwn(candidate, n.origin.file) &&
            (n.kind === "copybook" || n.kind === "program"),
        )
        .map((n) => n.id);
      result.impact = impactSummary(analyzeImpact(a.graph, seeds, a.hazards));
      if (proposal) result.model = proposal.meta;
      if (
        result.characterization &&
        result.changedFiles.length &&
        !proposal?.results.some((x) => x.status === "rejected")
      )
        pending = { result, changes: candidate };
      stream.send("done", { result, proposal, attempts, reviewable: !!pending });
    } catch (err) {
      stream.send("error", { error: err instanceof Error ? err.message : String(err) });
    } finally {
      stream.end();
    }
  });
  r.post("/change/approve", (req, res) => {
    if (!pending || pending.result.runId !== req.body?.runId)
      return res.status(409).json({ error: "Validate this change again" });
    const { result, changes } = pending;
    const flagged = result.verdict === "needs-review";
    if (flagged && req.body.acknowledged !== true)
      return res.status(409).json({ error: "Acknowledge unexpected and missing changes first" });
    if (Object.keys(s.manager.changedFiles(ws)).length)
      return res.status(409).json({
        error: "This demo already has approved edits. Reset before approving another change.",
      });
    result.approval = { at: new Date().toISOString(), acknowledged: flagged };

    try {
      if (s.commitChanges) res.set("X-Workspace-Revision", s.commitChanges(changes));
      else
        for (const [file, content] of Object.entries(changes))
          s.manager.writeWorkingFile(ws, file, content);
      writeEvidence(s.cfg.COBALT_HOME, result);
    } catch (error) {
      if (!s.commitChanges) s.manager.reset(ws.id);

      throw error;
    }
    invalidate();
    res.json({ report: renderEvidenceMarkdown(result) });
  });
  r.post("/workspace/reset", (req, res) => {
    if (req.body?.confirm !== true) return res.sendStatus(400);
    invalidate();
    s.proposals.clear();
    s.manager.reset(ws.id);
    res.sendStatus(204);
  });
  return r;
}
