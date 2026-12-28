import { isDeepStrictEqual } from "node:util";
import { analyzeRepo } from "@cobalt/core";
import {
  queryZ,
  indexFor,
  review,
  reviewed as decide,
  decisionZ,
  changeImpact,
  repairHints,
} from "../ai/lineage.js";
import { RunnerError } from "../cobc/docker.js";
import { cobcVersion } from "../cobc/runner.js";
import { Router, type ErrorRequestHandler } from "express";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { Sessions, snapshot, guard, Fault, requireValid } from "../ai/sessions.js";
import { respond } from "../ai/assistant.js";
import {
  messageZ,
  createZ,
  revisionZ,
  type AiStatus,
  type StreamPayloads,
  type EventName,
} from "../ai/contracts.js";
import {
  criteriaZ,
  checked,
  assess,
  fieldsFor,
  inputFieldsFor,
  inputsOf,
  type Criteria,
} from "../ai/criteria.js";
import { draft, type ProposalV1 } from "../ai/drafts.js";
import { inputCatalogue, outputCatalogue } from "../ai/tasks/change.js";
import { LlmUnavailableError } from "../ai/llm.js";
import { aiFailure, failureLine } from "../ai/failures.js";
import { ProviderError } from "../ai/provider.js";
import { cobol } from "../ai/language.js";
import type { Services } from "../services.js";
import { datasetLayout } from "../characterize/repo-models.js";
import { validate } from "../characterize/harness.js";
import { openSse } from "../sse.js";

function failure(e: unknown, s: Services) {
  if (e instanceof RunnerError) return new Fault(503, e.code, e.message);
  if (e instanceof Fault) return e;
  if (e instanceof z.ZodError)
    return new Fault(
      400,
      "invalid",
      e.issues.map((i) => i.path.join(".") + " " + i.message).join(", "),
    );
  if (e instanceof LlmUnavailableError || e instanceof ProviderError) return aiFailure(e, s.cfg);
  // The deadline for a whole answer, over all tries.
  if (e instanceof Error && e.name === "TimeoutError")
    return aiFailure(new LlmUnavailableError("deadline", "timeout"), s.cfg);
  return new Fault(500, "internal", "Could not complete request");
}
export function intelligence(
  s: Services,
  execute: typeof validate = validate,
  readiness?: (native: string) => Promise<Record<string, unknown>>,
) {
  const router = Router(),
    r = Router();
  const ws = s.repo.workspace,
    revision = snapshot(s);
  const sessions = new Sessions(s.cfg.COBALT_HOME, ws.id, revision);
  const criteriaDir = join(s.cfg.COBALT_HOME, "criteria", ws.id, revision);
  function loadCriteria(id: string) {
    if (!z.uuid().safeParse(id).success) return;
    const path = join(criteriaDir, id + ".json");
    if (existsSync(path)) return checked(s, JSON.parse(readFileSync(path, "utf8")));
  }
  const drafts = sessions.drafts;
  // A previous process's execution environment may differ. Require a fresh run to accept.
  const reviewed = new Set<string>();
  const busy = new Set<string>();
  const check = (id: string) => guard(s, id, revision);
  function get(id: string) {
    const p = drafts.get(id);
    if (!p) throw new Fault(404, "missing", "Unknown proposal");
    return p;
  }
  function lock(p: ProposalV1) {
    if (busy.has(p.id) || p.status !== "pending")
      throw new Fault(409, "inactive", "Proposal unavailable");
    busy.add(p.id);
  }
  router.get("/readiness", async (_, res) => {
    let workspace = true;
    try {
      check(revision);
    } catch {
      workspace = false;
    }
    const compiler = await cobcVersion({ cobc: s.cfg.COBC_PATH, timeoutMs: 5000 });
    res.json({
      workspace,
      compiler,
      compilerAvailable: !compiler.startsWith("unavailable"),
      ...(await readiness?.(compiler)),
      configured: s.llm.configured,
      models: s.llm.governor.status(),
    });
  });
  router.get("/status", (_req, res) =>
    res.json({
      workspaceId: ws.id,
      revision,
      provider: s.llm.providerId,
      destination: new URL(s.cfg.LLM_BASE_URL).origin,
      configured: s.llm.configured,
      models: s.cfg.LLM_MODELS,
      language: cobol.id,
      capabilities: cobol.capabilities,
      catalogue: outputCatalogue(s),
      inputs: inputCatalogue(s),
    } satisfies AiStatus),
  );
  router.use(
    "/workspaces/:workspaceId",
    (req, _res, next) => {
      if (req.params.workspaceId !== ws.id) throw new Fault(404, "missing", "Unknown workspace");
      next();
    },
    r,
  );
  r.get("/conversations", (_, res) => res.json([...sessions.conversations.values()]));
  r.post("/conversations", (req, res) => {
    const m = createZ.parse(req.body);
    check(m.revision);
    res.status(201).json(sessions.create(m.title));
  });
  r.get("/conversations/:id", (req, res) => {
    const c = sessions.get(req.params.id);
    const pending = new Map(
      [...drafts].filter(
        ([, p]) =>
          p.conversationId === c.id &&
          p.workspaceId === ws.id &&
          p.revision === revision &&
          p.status === "pending",
      ),
    );
    // Include older pending IDs even after their messages rotate out of context.
    res.json({
      ...c,
      pendingProposalIds: [...pending.keys()],
      messages: c.messages.map((turn) => {
        const p = turn.proposalId && pending.get(turn.proposalId);
        if (!p) return turn;
        const validation =
          p.validation && reviewed.has(p.validation.result.runId) ? p.validation : undefined;
        return { ...turn, proposal: { ...p, validation } };
      }),
    });
  });
  r.delete("/conversations/:id", (req, res) => {
    const c = sessions.get(req.params.id);
    sessions.active.get(c.id)?.abort();
    sessions.conversations.delete(c.id);
    for (const [id, p] of drafts) if (p.conversationId === c.id) drafts.delete(id);
    sessions.save();
    res.sendStatus(204);
  });
  r.post("/conversations/:id/cancel", (req, res) => {
    sessions.active.get(sessions.get(req.params.id).id)?.abort();
    res.sendStatus(204);
  });
  r.post("/conversations/:id/messages{/stream}", async (req, res) => {
    const m = messageZ.parse(req.body);
    check(m.revision);
    const c = sessions.get(String(req.params.id));
    if (sessions.active.has(c.id)) throw new Fault(409, "busy", "Generation in progress");
    const parent = m.proposalId ? get(m.proposalId) : undefined;
    const approved = m.criteriaId ? loadCriteria(m.criteriaId) : undefined;
    requireValid(!m.criteriaId || (approved && !parent), "Unknown or immutable criteria");
    if (parent) {
      requireValid(parent.conversationId === c.id, "Different conversation");
      lock(parent);
    }
    const control = new AbortController();
    sessions.active.set(c.id, control);
    res.once("close", () => control.abort());
    const stream = req.path.endsWith("/stream") ? openSse(res) : undefined;
    const emit = <K extends EventName>(name: K, data: StreamPayloads[K]) => {
      if (!res.destroyed) stream?.send(name, data);
    };
    try {
      emit("request_started", { conversationId: c.id });
      const answer = await respond(s, c, m, control.signal, emit, parent, approved);
      control.signal.throwIfAborted();
      check(m.revision);
      if (answer.policyReview && answer.criteria) answer.policyReview.reviewId = randomUUID();
      const { proposal, impact, ...turn } = answer;
      if (proposal) {
        if (parent) parent.status = "superseded";
        drafts.set(proposal.id, proposal);
      }
      sessions.commit(c, m, turn);
      for (const x of turn.citations) emit("citation", x);
      if (proposal) {
        emit("proposal_ready", { proposalId: proposal.id });
        emit("validation_required", { checks: proposal.requiredValidation });
      }
      if (stream) emit("completed", answer);
      else res.json(answer);
    } catch (e) {
      const err = control.signal.aborted ? new Fault(409, "cancelled", "Cancelled") : failure(e, s);
      const line = failureLine(e, err.code);
      if (line && !control.signal.aborted) s.log?.(line);
      if (!stream) throw err;
      emit(err.code === "cancelled" ? "cancelled" : "error", {
        code: err.code,
        error: err.message,
      });
    } finally {
      if (parent) busy.delete(parent.id);
      sessions.active.delete(c.id);
      stream?.end();
    }
  });
  r.post("/lineage", (req, res) => {
    const b = revisionZ
      .extend({ query: queryZ.optional(), proposalId: z.string().optional() })
      .parse(req.body);
    check(b.revision);
    const idx = indexFor(s, revision);
    if (b.proposalId) {
      const p = get(b.proposalId);
      res.json({ ...changeImpact(idx, p), repairContext: repairHints(idx, p) });
      return;
    }
    res.json(idx.query(b.query ?? {}));
  });
  // Session files are scoped to the current workspace and immutable revision.
  function pendingReview(id: string) {
    for (const c of sessions.conversations.values()) {
      const turn = c.messages.find((t) => t.policyReview?.reviewId === id);
      if (turn?.policyReview) {
        if (turn.policyReview.criteriaId)
          throw new Fault(409, "inactive", "Review already confirmed");
        return turn;
      }
    }
    throw new Fault(404, "missing", "Unknown review for this revision");
  }
  r.post("/lineage/review", (req, res) => {
    const b = revisionZ
      .extend({
        reviewId: z.uuid().optional(),
        query: queryZ,
        criteria: criteriaZ,
        decisions: z.array(decisionZ).optional(),
      })
      .parse(req.body);
    check(b.revision);
    const impact = indexFor(s, revision).query({ ...b.query, direction: "forward" });
    const c = checked(s, b.criteria);
    const result = {
      ...review(s, impact, c),
      draftCriteria: b.decisions ? decide(s, impact, c, b.decisions) : undefined,
    };
    if (b.reviewId) {
      const turn = pendingReview(b.reviewId);
      requireValid(
        isDeepStrictEqual(turn.criteria, c) &&
          isDeepStrictEqual(turn.policyReview?.roots, result.roots),
        "Review criteria or roots changed",
      );
      if (b.decisions) {
        Object.assign(turn.policyReview!, {
          decisions: b.decisions,
          draftCriteria: result.draftCriteria,
        });
        sessions.save();
      }
    }
    res.json(result);
  });
  r.post("/criteria", (req, res) => {
    const b = revisionZ
      .extend({ confirmed: z.literal(true), reviewId: z.uuid().optional(), criteria: criteriaZ })
      .parse(req.body);
    check(b.revision);
    let rules: Criteria;
    try {
      rules = checked(s, b.criteria);
    } catch (e) {
      throw new Fault(400, "invalid", e instanceof Error ? e.message : "Invalid criteria");
    }
    const linked = b.reviewId ? pendingReview(b.reviewId).policyReview : undefined;
    if (linked)
      requireValid(
        isDeepStrictEqual(linked.draftCriteria, rules),
        "Confirm the reviewed draft exactly",
      );
    const id = randomUUID(),
      dir = criteriaDir;
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, id + ".json"), JSON.stringify(rules), { flag: "wx" });

    if (linked) {
      linked.criteriaId = id;
      sessions.save();
    }
    res.json({ criteriaId: id });
  });
  r.get("/proposals/:id", (req, res) => res.json(get(req.params.id)));
  r.post("/proposals/:id/accept", (req, res) => {
    const b = revisionZ
      .extend({ runId: z.string().min(1), confirmed: z.literal(true) })
      .parse(req.body);
    check(b.revision);
    const p = get(req.params.id);
    if (
      !reviewed.has(b.runId) ||
      p.validation?.result.runId !== b.runId ||
      p.validation.verdict !== "pass"
    )
      throw new Fault(409, "unvalidated", "Review a passing run first");
    lock(p);
    try {
      if (s.commitChanges) res.set("X-Workspace-Revision", s.commitChanges(p.changes, p.newFiles));
      else
        for (const [file, text] of Object.entries(p.changes))
          s.manager.writeWorkingFile(ws, file, text);
      p.status = "accepted";
      sessions.save();
      res.json(p);
    } catch (error) {
      p.status = "pending";
      if (!s.commitChanges) s.manager.reset(ws.id);
      throw error;
    } finally {
      busy.delete(p.id);
    }
  });
  r.post("/proposals/:id/reject", (req, res) => {
    check(revisionZ.parse(req.body).revision);
    const p = get(req.params.id);
    lock(p);
    p.status = "rejected";
    sessions.save();
    busy.delete(p.id);
    res.json(p);
  });
  r.post("/proposals/:id/validate", async (req, res) => {
    check(revisionZ.parse(req.body).revision);
    const p = get(req.params.id);
    lock(p);
    try {
      // Recheck persisted anchors and scope before handing changes to the runner.
      const rebuilt = draft(
        s,
        p.conversationId,
        {
          revision,
          instruction: p.instruction,
          scope: p.scope,
          newFiles: p.newFiles,
          filePath: p.filePath,
          selection: p.selection,
        },
        checked(s, p.criteria),
        { summary: p.summary, edits: p.edits, warnings: [], assumptions: p.assumptions },
      );
      requireValid(
        JSON.stringify(rebuilt.changes) === JSON.stringify(p.changes),
        "Draft changed. Regenerate.",
      );
      p.validation = undefined;
      const result = await execute(
        {
          workspace: ws,
          changes: p.changes,
          newFiles: p.newFiles,
          source: "ai",
          label: p.id,
          intent: rebuilt.intent,
          inputs: inputsOf(p.criteria),
          fixesSaved: p.fixesSaved,
          request: p.instruction,
        },
        s,
      );
      check(p.revision);
      const sources = new Set(ws.manifest.executables.flatMap((x) => [x.main, ...x.link]));
      // A new copybook is covered only if a built program of the candidate copies it.
      const built = p.newFiles.length
        ? analyzeRepo({ ...s.repo.analysis.files, ...p.changes }, ws.manifest).programs
        : [];
      const uncovered = Object.keys(p.changes).filter(
        (f) =>
          !sources.has(f) &&
          !(p.newFiles.includes(f)
            ? built.some(
                (x) => sources.has(x.model.file) && x.model.copies.some((c) => c.file === f),
              )
            : s.repo.analysis.programs.some(
                (x) =>
                  sources.has(x.model.file) && x.model.data.items.some((i) => i.origin.file === f),
              )),
      );
      p.validation = assess(
        result,
        p.criteria,
        fieldsFor(s),
        uncovered.map((f) => "Build coverage unknown for " + f),
        inputFieldsFor(s),
      );
      for (const rule of p.criteria.rules) {
        const ds = ws.manifest.datasets[rule.dataset]!;
        const layout = datasetLayout(ws.baseline, ws.manifest, ds.layout, ds.key);
        const record = layout?.data.items.find((i) => i.id === layout.recordId);
        const matches = layout?.data.items.filter(
          (i) => i.name === rule.field && i.path[0] === record?.name,
        );
        if (matches?.length === 1)
          for (const row of p.validation.assertions)
            if (row.id === rule.id) row.source = { ...matches[0]!.origin, revision };
      }
      const c = sessions.get(p.conversationId);
      c.lastValidation = { runId: result.runId, verdict: p.validation.verdict };
      sessions.save();
      const dir = join(s.cfg.COBALT_HOME, "ai-validation", ws.id);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, result.runId + ".json"), JSON.stringify(p));
      reviewed.add(result.runId);
      res.json(p.validation);
    } finally {
      busy.delete(p.id);
    }
  });
  const errors: ErrorRequestHandler = (e, _req, res, _next) => {
    const err = failure(e, s);
    res.status(err.status).json({ code: err.code, error: err.message });
  };
  router.use(errors);
  return router;
}
