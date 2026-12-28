import { z } from "zod";
import { Revisions, fingerprint, operationZ } from "./revisions.js";
import { newSourceProblem } from "./source-paths.js";
import { checkProgramTest } from "./program-test.js";
import { confine } from "./paths.js";
import { intelligence } from "../routes/intelligence.js";
import { checkAdded, checkCandidate } from "../cobc/denylist.js";
import { compileProject, planBuild, runProgram } from "../cobc/standalone.js";
import { Fault, requireValid } from "../ai/sessions.js";
import { probe, inSandbox, supported, transient, RunnerError } from "../cobc/docker.js";
import { checkIntent, intentZ } from "../ai/tasks/change.js";
import { sourceFiles, validate } from "../characterize/harness.js";
import type { LlmProvider } from "../ai/provider.js";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import express, { Router, type ErrorRequestHandler } from "express";
import { applyFilePatch, parsePatch } from "@cobalt/core";
import { Governor } from "../ai/governor.js";
import { ResponseCache } from "../ai/cache.js";
import { LlmService } from "../ai/llm.js";
import { OpenAICompatibleProvider } from "../ai/openai-compatible.js";
import { apiKey, REPO_ROOT, type Config } from "../config.js";
import { type Services } from "../services.js";
import { RepoService } from "../repo-service.js";
import { readRoutes } from "../routes/read.js";
import { aiRoutes } from "../routes/ai.js";
import { reviewRoutes } from "../routes/review.js";
import { cobcVersion } from "../cobc/runner.js";
import { importFiles, unzip } from "./import.js";
import { WorkspaceManager } from "./manager.js";
import { describe, errorsIn, savedCode } from "./saved-code.js";
import { boundaries } from "./values.js";

const NO_REFERENCE = "An imported project has no reference results to compare with";

function summary(s: Services) {
  const { workspace: w, analysis: a } = s.repo;
  const meta = join(w.root, "analysis.json");
  const imported = existsSync(meta);
  const info = imported ? JSON.parse(readFileSync(meta, "utf8")) : { issues: [] };
  const calls = a.graph.edges.filter((e) => e.kind === "CALLS" && e.from.startsWith("program:"));
  const ids = a.programs.map((p) => p.model.programId);
  const called = new Set(calls.map((e) => e.to.slice(8)));
  const issues: string[] = [...info.issues];
  for (const callee of called) if (!ids.includes(callee)) issues.push("Unresolved CALL " + callee);
  if (new Set(ids).size !== ids.length || ids.includes(""))
    issues.push("Missing or duplicate PROGRAM-ID");
  const books = a.copybooks.map((c) => c.name);
  if (new Set(books).size !== books.length) issues.push("Ambiguous copybook names");
  const possibleMains = planBuild(a.files).mains.map((u) => u.file);
  if (possibleMains.length !== 1 && !w.manifest.jobSteps.length) issues.push("Confirm entry point");
  if (imported)
    issues.push(
      "Imported projects are compiled and run only in the isolated runner, without data files or comparison.",
    );
  const executionConfigured = imported
    ? !!info.declared && info.issues.length === 0 && supported(info.declared)
    : supported(w.manifest);
  return {
    executionConfigured,
    id: w.id,
    mode: imported ? "analysis" : "sample",
    issues,
    possibleMains,
    calls,
    declared: info.declared,
    suggested: w.manifest,
    programs: a.programs.map(({ model: m }) => ({
      file: m.file,
      id: m.programId,
      selects: m.selects,
      copies: m.copies,
    })),
    copybooks: books,
    diagnostics: a.diagnostics,
  };
}

function projectRouter(s: Services, store: Revisions, scenario?: string) {
  const r = Router();
  const ws = s.repo.workspace;
  const revision = ws.revision!;
  const identity = () => ({ workspaceId: ws.id, revision, modified: !store.head().clean });
  r.get("/summary", (_q, res) => res.json({ ...summary(s), ...identity() }));
  r.get("/workspace", (_q, res) => res.json({ ...identity(), ...store.difference() }));
  r.put("/workspace/files", (q, res) => {
    if (q.body?.revision !== revision) throw new Fault(409, "stale", "Refresh workspace");
    const created = z.array(z.string()).max(40).optional().safeParse(q.body.created);
    if (!created.success) throw new Fault(400, "invalid", "Expected the paths of new files");
    res.json(store.save(revision, q.body.changes, false, created.data));
  });
  r.post("/workspace/files/operation", (q, res) => {
    if (q.body?.revision !== revision) throw new Fault(409, "stale", "Refresh workspace");
    const op = operationZ.safeParse(q.body.operation);
    if (!op.success) throw new Fault(400, "invalid", "Expected one create, rename or delete");
    res.json(store.operate(revision, op.data));
  });
  r.post("/workspace/reset", (q, res) => {
    if (q.body?.confirm !== true) return res.sendStatus(400);
    if (q.body.revision !== undefined && q.body.revision !== revision)
      throw new Fault(409, "stale", "Refresh workspace");
    res.set("X-Workspace-Revision", store.reset(revision).revision).sendStatus(204);
  });
  r.get("/files/content", (q, res, next) => {
    if (q.query.side !== "baseline") return next();
    const path = String(q.query.path ?? "");
    // A file added later has no original. Say so instead of failing to open it.
    if (
      !existsSync(confine(store.source.baseline, path)) &&
      Object.hasOwn(s.repo.analysis.files, path)
    )
      return res.json({ path, side: "baseline", content: "", created: true });
    res.json({
      path,
      side: "baseline",
      content: s.manager.readFile(store.source, "baseline", path),
    });
  });
  const approved: { request: string; intent: unknown; changes: Record<string, string> }[] = [];
  const image = s.cfg.COBALT_RUNNER_IMAGE;
  const sources = s.repo.analysis.files;
  const limits = { compileMs: s.cfg.COMPILE_TIMEOUT_MS, runMs: s.cfg.RUN_TIMEOUT_MS };
  const reviewedBaseline = () =>
    !!scenario && store.head().clean && fingerprint(ws.baseline) === fingerprint(s.cfg.DEMO_REPO);
  const allowed = (changes: Record<string, string>) =>
    reviewedBaseline() && approved.some((a) => isDeepStrictEqual(changes, a.changes));
  const capabilities = async (native: string) => {
    const status = await probe(image);
    store.current(revision);
    const nativeCompilerAvailable = !native.startsWith("unavailable");
    const isolated = !!scenario && supported(ws.manifest) && status.isolatedRunnerOperational;
    const standalone = !scenario && status.isolatedRunnerOperational;
    const reviewedSampleExecution = reviewedBaseline() && nativeCompilerAvailable;
    return {
      ...identity(),
      ...status,
      nativeCompilerAvailable,
      compiler: status.version ?? native,
      compilerAvailable: nativeCompilerAvailable || status.isolatedRunnerOperational,
      executionConfigured: summary(s).executionConfigured,
      reviewedSampleExecution,
      aiGeneratedExecution: isolated,
      standaloneCompilation: isolated || standalone,
      programRun: standalone,
      ...(scenario ? {} : { programs: planBuild(sources).mains.map((u) => u.file) }),
      mode: isolated
        ? "isolated"
        : standalone
          ? "standalone"
          : reviewedSampleExecution
            ? "reviewed-only"
            : "analysis",
    };
  };
  const controlled: typeof validate = async (req, deps, events) => {
    store.current(revision);
    if (!scenario) throw new Fault(403, "restricted", NO_REFERENCE);
    if (
      !req.changes ||
      typeof req.changes !== "object" ||
      !Object.keys(req.changes).length ||
      Object.entries(req.changes).some(
        ([path, data]) =>
          !(req.newFiles?.includes(path)
            ? !newSourceProblem(path, ws.manifest, Object.keys(s.repo.analysis.files), [
                ws.baseline,
              ])
            : Object.hasOwn(s.repo.analysis.files, path)) ||
          typeof data !== "string" ||
          data.includes("\0") ||
          Buffer.byteLength(data) > 2097152,
      )
    )
      throw new Fault(400, "invalid", "Expected existing workspace sources");
    const runner = image && supported(ws.manifest) ? await probe(image) : undefined;
    if (image && runner?.isolatedRunnerOperational) {
      store.current(revision);
      // Results cannot be compared with saved code that does not compile, so use the last that did.
      const reference = req.fixesSaved ? await saved.lastWorking() : undefined;
      const result = await inSandbox(image, (baseline) =>
        inSandbox(image, (candidate) =>
          validate({ ...req, reference }, { ...deps, boxes: { baseline, candidate } }, events),
        ),
      );
      store.current(revision);
      return result;
    }
    store.current(revision);
    if (
      req.program ||
      !allowed(req.changes) ||
      (req.source === "manual" &&
        !approved.some(
          (a) =>
            isDeepStrictEqual(a.intent, req.intent) && isDeepStrictEqual(a.changes, req.changes),
        ))
    ) {
      // A configured runner that is only slow or busy is not a permission problem.
      if (runner?.reason && transient(runner.reason))
        throw new RunnerError(
          runner.reason,
          "The isolated runner is not ready yet. Try again shortly",
        );
      throw new Fault(
        403,
        "restricted",
        "Isolated runner unavailable. Only reviewed sample patches can execute",
      );
    }
    const result = await validate(req, deps, events);
    store.current(revision);
    return result;
  };
  const saved = savedCode({
    store,
    revision,
    trustOriginal: !!scenario,
    ...(image && (!scenario || supported(ws.manifest))
      ? {
          compile: (files, signal) =>
            scenario
              ? inSandbox(image, (box) =>
                  box.build(
                    ws.manifest,
                    files,
                    s.cfg.COMPILE_TIMEOUT_MS,
                    Object.keys(files),
                    signal,
                    true,
                  ),
                )
              : compileProject(image, files, limits, undefined, signal),
        }
      : {}),
  });
  s.checkSaved = saved.check;
  s.lastWorking = saved.lastWorking;
  if (scenario) {
    s.checkEdit = async (changes, signal) => {
      store.current(revision);
      const baseline = sourceFiles(ws.baseline);
      const files = { ...baseline, ...changes };
      const denied = checkCandidate(files, baseline)[0];
      requireValid(!denied, denied?.message ?? "Unsafe edit");
      if (!image || !supported(ws.manifest)) return { compiled: "unchecked" };
      try {
        const results = await inSandbox(image, (box) => {
          signal.throwIfAborted();
          return box.build(
            ws.manifest,
            files,
            s.cfg.COMPILE_TIMEOUT_MS,
            Object.keys(changes),
            signal,
          );
        });
        store.current(revision);
        const failed = results.find((r) => !r.ok);
        if (!failed) return { compiled: "ok" };
        const diagnostic = failed.diagnostics.find((d) => d.severity === "error");
        if (diagnostic) return { compiled: "failed", detail: describe(diagnostic) };
        if (failed.timedOut || failed.exitCode !== 1) return { compiled: "unchecked" };
        return { compiled: "failed", detail: "cobc rejected " + failed.executable };
      } catch (error) {
        if (!(error instanceof RunnerError)) throw error;
        store.current(revision);
        return { compiled: "unchecked" };
      }
    };
  } else {
    s.checkEdit = async (changes, signal) => {
      store.current(revision);
      const files = { ...sources, ...changes };
      const denied = checkAdded(files, sources)[0];
      requireValid(!denied, denied?.message ?? "Unsafe edit");
      const unchecked = (why: string) =>
        ({ compiled: "unchecked", detail: "Not compiled: " + why }) as const;
      if (!image) return unchecked("the isolated runner is not set up.");
      const changed = Object.keys(changes);
      try {
        const after = await compileProject(image, files, limits, changed, signal);
        store.current(revision);
        if (after.every((x) => x.ok)) return { compiled: "ok" };
        if (after.some((x) => x.timedOut)) return unchecked("the compiler took too long.");
        // Only a failure needs the second look: did the saved code fail in the same way?
        const saved = errorsIn(await compileProject(image, sources, limits, changed, signal));
        store.current(revision);
        const known = saved.map((e) => e.file + ":" + e.message);
        const fresh = errorsIn(after).find((e) => {
          const at = known.indexOf(e.file + ":" + e.message);
          if (at >= 0) known.splice(at, 1);
          return at < 0;
        });
        return fresh
          ? { compiled: "failed", detail: describe(fresh) }
          : { compiled: "failed-before", detail: describe(saved[0]!) };
      } catch (error) {
        if (!(error instanceof RunnerError)) throw error;
        store.current(revision);
        return unchecked("the isolated runner did not answer.");
      }
    };
  }
  r.use("/ai/v1", intelligence(s, controlled, capabilities));
  r.post("/execution/compile", async (q, res) => {
    store.current(q.body?.revision);
    if (!image || (scenario && !supported(ws.manifest)))
      throw new Fault(403, "restricted", "Compiling needs the isolated runner");
    const results = scenario
      ? await inSandbox(image, (box) =>
          box.build(ws.manifest, sourceFiles(ws.baseline), s.cfg.COMPILE_TIMEOUT_MS),
        )
      : await compileProject(image, sources, limits);
    store.current(revision);
    res.json({ ...identity(), results, ok: results.every((r) => r.ok) });
  });
  // One program of an import, after a click, only ever in the isolated runner.
  r.post("/execution/run", async (q, res) => {
    store.current(q.body?.revision);
    if (scenario)
      throw new Fault(403, "restricted", "A sample runs as a whole job: validate a change instead");
    if (!image) throw new Fault(403, "restricted", "Running a program needs the isolated runner");
    if (q.body.confirmed !== true) throw new Fault(400, "confirmation", "Confirm the run first");
    const unit = planBuild(sources).mains.find((u) => u.file === q.body.program);
    if (!unit) throw new Fault(400, "invalid", "Choose a main program of this project");
    const result = await runProgram(image, sources, unit, limits);
    store.current(revision);
    res.json({ ...identity(), ...result });
  });
  r.post("/execution/validate", async (q, res) => {
    store.current(q.body?.revision);
    if (!scenario) throw new Fault(403, "restricted", NO_REFERENCE);
    if (q.body?.confirmed !== true)
      throw new Fault(400, "confirmation", "Review the manual change first");
    const intent = intentZ.parse(q.body.intent);
    const issues = checkIntent(intent, s);
    if (issues.length) throw new Fault(400, "intent", issues.join(", "));
    const { changes, program } = q.body;
    if (program !== undefined) checkProgramTest(s, program, changes, intent);
    const result = await controlled(
      { workspace: ws, source: "manual", label: "Manual preview", changes, intent, program },
      s,
    );
    res.json(result);
  });
  r.get("/tests/boundaries", (_q, res) => res.json(boundaries(s.repo.analysis)));
  r.get("/health", async (_q, res) =>
    res.json({
      ok: true,
      cobc: await cobcVersion({ cobc: s.cfg.COBC_PATH, timeoutMs: 5000 }),
      ai: s.llm.configured,
    }),
  );
  r.use(readRoutes(s));
  if (!scenario) {
    r.use((_q, res) => res.status(403).json({ error: "Not available for an imported project" }));
    return r;
  }
  const read = (file: string) => readFileSync(join(scenario, file), "utf8");
  const draft = (name: string) => {
    const changes: Record<string, string> = {};
    for (const fp of parsePatch(read(name))) {
      const source = s.manager.readFile(store.source, "baseline", fp.path);
      const patched = applyFilePatch(source, fp);
      // Match AI v1's source EOL convention on the trusted draft only. Keep submitted bytes exact.
      changes[fp.path] = source.includes("\r\n") ? patched.replaceAll("\n", "\r\n") : patched;
    }
    const intent = JSON.parse(read("intent.json"));
    return { request: intent.description, intent, changes };
  };
  approved.push(draft("reference.patch"));
  if (existsSync(join(scenario, "naive.patch"))) approved.unshift(draft("naive.patch"));
  r.get("/change/draft", (q, res) =>
    res.json(q.query.variant === "reference" ? approved.at(-1) : approved[0]),
  );
  r.get("/export", (_q, res) =>
    res.attachment(ws.id + ".json").json({ id: ws.id, changes: store.head().approved }),
  );
  // Explicit route allow-list. No proposal or arbitrary source reaches the compiler.
  const review = reviewRoutes(s);
  r.post("/change/validate", (q, res, next) => {
    if (
      q.body?.proposalId ||
      !allowed(q.body?.changes) ||
      !approved.some(
        (a) =>
          isDeepStrictEqual(q.body?.changes, a.changes) &&
          isDeepStrictEqual(q.body?.intent, a.intent),
      )
    )
      return res.status(403).json({ error: "Only reviewed sample patches can run" });
    return review(q, res, next);
  });
  r.post("/change/approve", review);
  r.post(["/explain", "/change/intent", "/change/intent/check", "/change/propose"], aiRoutes(s));
  return r;
}

export function projectApp(cfg: Config, scripted?: LlmProvider, log?: (line: string) => void) {
  const app = express();
  const home = join(cfg.COBALT_HOME, "projects");
  const manager = new WorkspaceManager(home);
  const key = apiKey(cfg);
  const governor = new Governor(cfg.LLM_MODELS, cfg.LLM_TPM_BUDGET, cfg.LLM_RPM_BUDGET);
  const provider = key
    ? new OpenAICompatibleProvider(cfg.LLM_PROVIDER, cfg.LLM_BASE_URL, key, cfg.LLM_TIMEOUT_MS)
    : undefined;
  const samples = new Map([
    ["payroll", ["demo-repo", "budget-2027"]],
    ["banking", ["examples/banking-system", "minimum-balance"]],
  ] as const);
  const cache = new Map<string, Router>();
  function get(id: string) {
    const old = cache.get(id);
    if (old) return old;
    const spec = samples.get(id as "payroll" | "banking");
    const root = join(home, "workspaces", id);
    if (!spec && (!/^[a-f0-9-]{36}$/.test(id) || !existsSync(join(root, "analysis.json")))) return;
    const path = spec ? join(REPO_ROOT, spec[0]) : "";
    const source = spec && !existsSync(root) ? manager.create(path, id) : manager.get(id);
    const store = new Revisions(source);
    const ws = store.open();
    const scoped = { ...cfg, DEMO_REPO: path, COBALT_HOME: join(root, "state") };
    // AI v1 refuses a request that does not name the provider the user agreed to. Answers about an
    // imported project are never cached. Its code runs only in the isolated runner and cannot be accepted.
    const llm = new LlmService(
      scripted ?? provider,
      governor,
      new ResponseCache(join(root, "ai-cache"), !!spec && cfg.LLM_CACHE === "on"),
    );
    const commitChanges = (changes: Record<string, string>, created?: string[]) => {
      const next = store.save(ws.revision!, changes, true, created);
      cache.delete(id);
      return next.revision;
    };
    const service: Services = {
      commitChanges,
      llm,
      cfg: scoped,
      manager,
      repo: new RepoService(ws),
      proposals: new Map(),
      log,
    };
    const router = projectRouter(
      service,
      store,
      spec ? join(path, "scenarios", spec[1]) : undefined,
    );
    if (!spec && cache.size >= 10) {
      for (const key of cache.keys())
        if (key !== "banking" && key !== "payroll") {
          cache.delete(key);
          break;
        }
    }
    const dispatch = Router();
    dispatch.use((q, res, next) => {
      if (!ws.isCurrent()) {
        cache.delete(id);
        return get(id)!(q, res, next);
      }
      return router(q, res, next);
    });
    cache.set(id, dispatch);
    return dispatch;
  }
  app.disable("x-powered-by");
  app.get("/projects", (_q, res) => res.sendFile(join(REPO_ROOT, "scripts/projects.html")));
  app.use(express.static(join(REPO_ROOT, "apps/web/dist"), { dotfiles: "deny" }));
  app.use(express.json({ limit: "20mb" }));
  app.get("/api/health", async (_q, res) =>
    res.json({
      ok: true,
      cobc: await cobcVersion({ cobc: cfg.COBC_PATH, timeoutMs: 5000 }),
      ai: !!provider,
    }),
  );
  app.get("/api/projects", (_q, res) =>
    res.json([
      ...samples.keys(),
      ...(existsSync(join(home, "workspaces"))
        ? readdirSync(join(home, "workspaces")).filter((n) => /^[a-f0-9-]{36}$/.test(n))
        : []),
    ]),
  );
  app.post(
    "/api/projects",
    express.raw({ type: "application/zip", limit: "20mb" }),
    async (q, res) => {
      const files = q.is("application/zip") ? await unzip(q.body) : q.body?.files;
      if (!files || Array.isArray(files) || typeof files !== "object") return res.sendStatus(400);
      const ws = importFiles(home, files);
      res.status(201).json({ id: ws.id, mode: "analysis" });
    },
  );
  app.use("/api/projects/:id", (q, res, next) => {
    const router = get(q.params.id);
    if (!router) return res.sendStatus(404);
    router(q, res, next);
  });
  app.use("/api", (q, res, next) => get("payroll")!(q, res, next));
  const errors: ErrorRequestHandler = (err, _q, res, _next) => {
    if (err instanceof RunnerError)
      return res.status(503).json({ code: err.code, error: err.message });
    if (err instanceof Fault)
      return res.status(err.status).json({ code: err.code, error: err.message });
    res
      .status(err.status === 413 ? 413 : 400)
      .json({ error: err instanceof Error ? err.message : "Invalid request" });
  };
  app.use(errors);
  return app;
}
