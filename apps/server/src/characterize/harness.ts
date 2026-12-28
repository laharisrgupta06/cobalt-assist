import type { Sandbox } from "../cobc/docker.js";
import type { Proposal } from "../ai/tasks/change.js";
/**
 * Validation pipeline for a proposed change (human or AI — it makes no difference):
 * apply → safety check → compile baseline + candidate → build inputs (sample + boundary) →
 * run job chain on both → compare outputs field by field → classify against the change intent.
 */
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  analyzeRepo,
  boundaryRecords,
  builtSources,
  classify,
  collectThresholds,
  compareRecords,
  compareReport,
  inputRecords,
  jobFor,
  unifiedDiff,
  type BoundaryRecord,
  type Counts,
  type DatasetComparison,
  type DatasetResult,
  type InputRecords,
  type IntentSpec,
  type Threshold,
} from "@cobalt/core";
import { buildAll, cobcVersion, type CompileResult } from "../cobc/runner.js";
import { checkCandidate, type DenylistFinding } from "../cobc/denylist.js";
import type { Config } from "../config.js";
import { listFiles, type Workspace, type WorkspaceManager } from "../workspace/manager.js";
import { confine } from "../workspace/paths.js";
import { runJobChain, type StepResult } from "./job-runner.js";
import { copybookLookup, datasetLayout } from "./repo-models.js";

export type StageName =
  | "apply"
  | "safety"
  | "compile-baseline"
  | "compile-candidate"
  | "inputs"
  | "run-baseline"
  | "run-candidate"
  | "compare";

export interface StageEvent {
  stage: StageName;
  status: "start" | "ok" | "fail" | "skip";
  message?: string;
  durationMs?: number;
}

export type Verdict = "pass" | "needs-review" | "blocked" | "compile-failed" | "run-failed";

export interface ValidationRequest {
  workspace: Workspace;
  /** Repo-relative path → full new content. */
  changes: Record<string, string>;
  /** Paths in `changes` that a reviewed proposal declared as new files. */
  newFiles?: string[];
  intent: IntentSpec;
  source: "manual" | "patch" | "ai";
  label: string;
  request?: string;
  /** Test only the job steps that this program's source file needs. For previews: it proves less. */
  program?: string;
  /** Input datasets whose records the caller's rules read. Those that `intent.scope` names are added. */
  inputs?: string[];
  /** The saved code does not compile, and this change is meant to put that right. */
  fixesSaved?: boolean;
  /** Compare with this code instead of the saved code. Only the server sets it. */
  reference?: { dir: string; original: boolean };
}

/** What a run left out, when it tested one program instead of the whole project. */
export interface PartialRun {
  /** The program's source file and PROGRAM-ID. */
  file: string;
  name: string;
  steps: string[];
  /** Job steps that did not run. */
  skipped: string[];
  /** Changed files that no program in this run was built from. */
  untested: string[];
}

export interface ValidationResult {
  executionMode?: "docker" | "native";
  runId: string;
  /** Present only when part of the job was left out; absent means the whole project was tested. */
  only?: PartialRun;
  /** What the change was compared with, when the saved code itself does not compile. */
  comparedWith?: "earlier" | "original";
  impact?: Proposal["impact"];
  model?: Proposal["meta"];
  approval?: { at: string; acknowledged: boolean };
  label: string;
  source: ValidationRequest["source"];
  request?: string;
  startedAt: string;
  finishedAt: string;
  cobcVersion: string;
  intent: IntentSpec;
  changedFiles: string[];
  diff: string;
  safety: DenylistFinding[];
  compile: { baseline: CompileResult[]; candidate: CompileResult[] };
  inputs: {
    dataset?: string;
    sampleRecords: number;
    boundary: Pick<BoundaryRecord, "key" | "label">[];
    thresholds: Threshold[];
  };
  runs: { baseline: StepResult[]; candidate: StepResult[] };
  coverage?: { baseline: ParagraphCoverage; candidate: ParagraphCoverage };
  /** `inputs`: the original input records that the intent or the caller's rules read. */
  characterization?: { datasets: DatasetResult[]; counts: Counts; inputs?: InputRecords };
  verdict: Verdict;
  stages: StageEvent[];
}

const SOURCE_RE = /\.(cbl|cob|cobol|cpy|copy)$/i;

export function sourceFiles(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rel of listFiles(dir))
    if (SOURCE_RE.test(rel)) out[rel] = readFileSync(join(dir, rel), "utf8");
  return out;
}

interface ParagraphCoverage {
  hit: number;
  total: number;
  missed: string[];
}
function coverage(
  dir: string,
  ws: Workspace,
  visited: Set<string>,
  partial: boolean,
): ParagraphCoverage {
  const { programs } = analyzeRepo(sourceFiles(dir), ws.manifest);
  // A program that a partial run never built was left out on purpose; it is not a gap in the coverage.
  const built = builtSources({ programs }, ws.manifest);
  const names = programs
    .filter((p) => !partial || built.has(p.model.file))
    .flatMap((p) => p.proc.paragraphs.map((x) => x.id));
  const missed = names.filter((name) => !visited.has(name.toUpperCase()));
  return { hit: names.length - missed.length, total: names.length, missed };
}

async function cachedBuild(
  cfg: Config,
  repoDir: string,
  ws: Workspace,
  version: string,
): Promise<{ bin: string; results: CompileResult[] }> {
  const h = createHash("sha256");
  h.update(
    `${cfg.COBC_PATH}\n${version}\n${JSON.stringify(ws.manifest.executables)}\n${ws.manifest.cobcFlags.join(" ")}\n`,
  );
  for (const [p, c] of Object.entries(sourceFiles(repoDir)).sort(([a], [b]) => a.localeCompare(b)))
    h.update(`${p}\n${c}\n`);
  const dir = join(cfg.COBALT_HOME, "cache", "builds", h.digest("hex").slice(0, 24));
  const meta = join(dir, "compile.json");
  if (existsSync(meta))
    return {
      bin: join(dir, "bin"),
      results: JSON.parse(readFileSync(meta, "utf8")) as CompileResult[],
    };
  const results = await buildAll(
    { cobc: cfg.COBC_PATH, timeoutMs: cfg.COMPILE_TIMEOUT_MS },
    repoDir,
    ws.manifest,
    join(dir, "bin"),
  );
  if (results.every((r) => r.ok)) writeFileSync(meta, JSON.stringify(results));
  return { bin: join(dir, "bin"), results };
}

interface ValidationDeps {
  cfg: Config;
  manager: WorkspaceManager;
  boxes?: { baseline: Sandbox; candidate: Sandbox };
}
export async function validate(
  req: ValidationRequest,
  deps: ValidationDeps,
  onEvent: (e: StageEvent) => void = () => {},
): Promise<ValidationResult> {
  const run = deps.manager.newRun();
  try {
    return await validateRun(req, deps, onEvent, run);
  } finally {
    if (deps.boxes) {
      for (const side of ["baseline", "candidate"])
        rmSync(join(run.dir, side), { force: true, recursive: true });
    }
  }
}

async function validateRun(
  req: ValidationRequest,
  deps: ValidationDeps,
  onEvent: (e: StageEvent) => void,
  run: ReturnType<WorkspaceManager["newRun"]>,
): Promise<ValidationResult> {
  const { cfg, boxes } = deps;
  const job = req.program ? jobFor(req.workspace.manifest, req.program) : undefined;
  if (req.program && !job) throw new Error(`No job step runs ${req.program}`);
  const partial = !!job?.skipped.length;
  const ws = partial ? { ...req.workspace, manifest: job!.manifest } : req.workspace;
  const stages: StageEvent[] = [];
  const emit = (e: StageEvent): void => {
    stages.push(e);
    onEvent(e);
  };
  const timed = async <T>(stage: StageName, fn: () => Promise<T> | T): Promise<T> => {
    emit({ stage, status: "start" });
    const t0 = Date.now();
    const v = await fn();
    emit({ stage, status: "ok", durationMs: Date.now() - t0 });
    return v;
  };
  const startedAt = new Date().toISOString();
  const version =
    boxes?.baseline.version ?? (await cobcVersion({ cobc: cfg.COBC_PATH, timeoutMs: 10_000 }));
  const result: ValidationResult = {
    executionMode: boxes ? "docker" : "native",
    runId: run.id,
    label: req.label,
    source: req.source,
    ...(req.request ? { request: req.request } : {}),
    ...(req.reference
      ? { comparedWith: req.reference.original ? ("original" as const) : ("earlier" as const) }
      : {}),
    startedAt,
    finishedAt: startedAt,
    cobcVersion: version,
    intent: req.intent,
    changedFiles: [],
    diff: "",
    safety: [],
    compile: { baseline: [], candidate: [] },
    inputs: { sampleRecords: 0, boundary: [], thresholds: [] },
    runs: { baseline: [], candidate: [] },
    verdict: "pass",
    stages,
  };
  const finish = (verdict: Verdict): ValidationResult => {
    result.verdict = verdict;
    result.finishedAt = new Date().toISOString();
    writeFileSync(join(run.dir, "result.json"), JSON.stringify(result, null, 2));
    return result;
  };

  // 1. Apply the change to a candidate copy; the workspace baseline is never touched.
  const baseDir = join(run.dir, "baseline");
  const candDir = join(run.dir, "candidate");
  await timed("apply", () => {
    cpSync(req.reference?.dir ?? ws.baseline, baseDir, { recursive: true });
    cpSync(ws.baseline, candDir, { recursive: true });
    for (const [rel, content] of Object.entries(req.changes)) {
      const before = existsSync(join(candDir, rel))
        ? readFileSync(confine(candDir, rel), "utf8")
        : "";
      if (before === content) continue;
      writeFileSync(confine(candDir, rel), content);
      result.changedFiles.push(rel);
      result.diff += unifiedDiff(rel, before, content);
    }
    writeFileSync(join(run.dir, "intent.json"), JSON.stringify(req.intent, null, 2));
    if (partial) {
      const after = analyzeRepo(sourceFiles(candDir), ws.manifest);
      const built = builtSources(after, ws.manifest);
      result.only = {
        file: req.program!,
        name: after.programs.find((p) => p.model.file === req.program)?.model.programId ?? "",
        steps: job!.steps,
        skipped: job!.skipped,
        untested: result.changedFiles.filter((f) => !built.has(f)),
      };
    }
  });

  // 2. Static safety check before any candidate code runs.
  result.safety = await timed("safety", () =>
    checkCandidate(sourceFiles(candDir), sourceFiles(baseDir)),
  );
  if (result.safety.length > 0) {
    emit({
      stage: "safety",
      status: "fail",
      message: `${result.safety.length} blocked construct(s)`,
    });
    return finish("blocked");
  }

  // 3. Compile.
  const build = async (dir: string, box?: Sandbox) =>
    box
      ? { bin: "", results: await box.build(ws.manifest, sourceFiles(dir), cfg.COMPILE_TIMEOUT_MS) }
      : cachedBuild(cfg, dir, ws, version);
  const baseBuild = await timed("compile-baseline", () => build(baseDir, boxes?.baseline));
  result.compile.baseline = baseBuild.results;
  if (boxes && !baseBuild.results.every((r) => r.ok)) {
    emit({ stage: "compile-baseline", status: "fail", message: "Baseline compilation failed" });
    return finish("compile-failed");
  }
  const candBuild = await timed("compile-candidate", () => build(candDir, boxes?.candidate));
  result.compile.candidate = candBuild.results;
  if (!baseBuild.results.every((r) => r.ok) || !candBuild.results.every((r) => r.ok)) {
    emit({ stage: "compile-candidate", status: "fail", message: "compilation failed" });
    return finish("compile-failed");
  }

  // 4. Inputs: sample datasets plus boundary records derived from thresholds in both versions of the code.
  const inputs = await timed("inputs", () => {
    const content: Record<string, string> = {};
    for (const [name, ds] of Object.entries(ws.manifest.datasets)) {
      if (ds.role === "input" && ds.path)
        content[name] = readFileSync(join(baseDir, ds.path), "utf8");
    }
    const b = ws.manifest.boundaryInputs;
    if (b) {
      const lookups = [copybookLookup(baseDir, ws.manifest), copybookLookup(candDir, ws.manifest)];
      const thresholds = collectThresholds(b.thresholds, lookups);
      const offsetItem = b.measure.offset
        ? lookups[0]?.(b.measure.offset.copybook)?.data.items.find(
            (i) => i.name === b.measure.offset?.constant.toUpperCase(),
          )
        : undefined;
      const ds = ws.manifest.datasets[b.dataset];
      const layout = ds ? datasetLayout(baseDir, ws.manifest, ds.layout, ds.key) : undefined;
      if (!layout) throw new Error(`boundary dataset ${b.dataset} has no record layout`);
      const recs = boundaryRecords(b, thresholds, offsetItem?.value?.text ?? "0", layout);
      const existing = content[b.dataset] ?? "";
      result.inputs.sampleRecords = existing.split("\n").filter((l) => l.length > 0).length;
      content[b.dataset] = existing + recs.map((r) => `${r.text}\n`).join("");
      result.inputs = {
        ...result.inputs,
        dataset: b.dataset,
        boundary: recs.map((r) => ({ key: r.key, label: r.label })),
        thresholds,
      };
    }
    return content;
  });

  // 5. Run the job chain on both versions with identical inputs.
  const baseRun = await timed("run-baseline", () =>
    boxes
      ? boxes.baseline.run(ws.manifest, inputs, cfg.RUN_TIMEOUT_MS)
      : runJobChain(
          ws.manifest,
          baseBuild.bin,
          join(run.dir, "io-baseline"),
          inputs,
          cfg.RUN_TIMEOUT_MS,
        ),
  );
  if (boxes && !baseRun.ok) {
    result.runs.baseline = baseRun.steps;
    emit({ stage: "run-baseline", status: "fail", message: "Baseline job failed" });
    return finish("run-failed");
  }
  const candRun = await timed("run-candidate", () =>
    boxes
      ? boxes.candidate.run(ws.manifest, inputs, cfg.RUN_TIMEOUT_MS)
      : runJobChain(
          ws.manifest,
          candBuild.bin,
          join(run.dir, "io-candidate"),
          inputs,
          cfg.RUN_TIMEOUT_MS,
        ),
  );
  result.runs = { baseline: baseRun.steps, candidate: candRun.steps };
  if (!baseRun.ok || !candRun.ok) {
    emit({ stage: "run-candidate", status: "fail", message: "a job step failed" });
    return finish("run-failed");
  }

  if (baseRun.visited.size && candRun.visited.size) {
    result.coverage = {
      baseline: coverage(baseDir, ws, baseRun.visited, partial),
      candidate: coverage(candDir, ws, candRun.visited, partial),
    };
  }
  // 6. Compare outputs and classify against the intent.
  result.characterization = await timed("compare", () => {
    const comparisons: DatasetComparison[] = [];
    for (const [name, ds] of Object.entries(ws.manifest.datasets)) {
      if (ds.role !== "output") continue;
      const before = baseRun.outputs[name] ?? "";
      const after = candRun.outputs[name] ?? "";
      const layout = datasetLayout(baseDir, ws.manifest, ds.layout, ds.key);
      comparisons.push(
        layout
          ? { dataset: name, records: compareRecords(layout, before, after) }
          : { dataset: name, report: compareReport(before, after) },
      );
    }
    const read: InputRecords = {};
    for (const name of new Set([
      ...req.intent.scope.map((p) => p.dataset),
      ...(req.inputs ?? []),
    ])) {
      const ds = ws.manifest.datasets[name];
      if (ds?.role !== "input" || !ds.key) continue;
      const layout = datasetLayout(baseDir, ws.manifest, ds.layout, ds.key);
      if (layout) read[name] = inputRecords(layout, inputs[name] ?? "");
    }
    return {
      ...classify(req.intent, comparisons, read),
      ...(Object.keys(read).length ? { inputs: read } : {}),
    };
  });
  const c = result.characterization.counts;
  mkdirSync(run.dir, { recursive: true });
  return finish(c.unexpected === 0 && c.missingExpected === 0 ? "pass" : "needs-review");
}
