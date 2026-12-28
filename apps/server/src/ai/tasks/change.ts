/**
 * Change workflow: request → intent (AI, validated against output layouts) → proposal (AI edits, anchored and
 * formatted) → validation with up to two compile-repair attempts. All validation is the deterministic harness.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  analyzeImpact,
  applyEdits,
  buildContextPack,
  describePic,
  renderContextPack,
  unifiedDiff,
  type EditResult,
  type ImpactReport,
  type IntentSpec,
  type ProposedEdit,
} from "@cobalt/core";
import { validate, type StageEvent, type ValidationResult } from "../../characterize/harness.js";
import { datasetLayout } from "../../characterize/repo-models.js";
import type { LlmEvent, LlmMeta } from "../llm.js";
import { INTENT_VERSION, intentMessages, intentSchema, OPS } from "../prompts/intent.js";
import {
  EDIT_SCHEMA,
  PROPOSE_VERSION,
  proposeMessages,
  REPAIR_VERSION,
  repairMessages,
} from "../prompts/propose.js";
import { checkCitations, packRanges, type CitationCheck } from "../verify.js";
import { asciiHyphens, fitToBudget } from "../fit.js";
import type { AiDeps } from "./context.js";

export const intentZ = z.object({
  description: z.string(),
  scope: z.array(
    z.object({ dataset: z.string(), field: z.string(), op: z.enum(OPS), value: z.string() }),
  ),
  expectChange: z.array(z.object({ dataset: z.string(), fields: z.array(z.string()) })),
});

const editsZ = z.object({
  rationale: z.string(),
  edits: z.array(
    z.object({
      file: z.string(),
      startLine: z.number().int(),
      endLine: z.number().int(),
      originalText: z.string(),
      replacement: z.string(),
    }),
  ),
  risks: z.array(z.string()),
});

type Catalogue = {
  name: string;
  key?: string;
  report: boolean;
  fields: { name: string; pic: string }[];
}[];

/** Output datasets with their record fields (or report), from the baseline layouts. */
export const outputCatalogue = (deps: AiDeps): Catalogue => catalogue(deps, "output");

/** Input files that a rule may read: those with records and a key to find them by. */
export const inputCatalogue = (deps: AiDeps): Catalogue =>
  catalogue(deps, "input").filter((d) => d.key && !d.report && d.fields.length);

function catalogue(deps: AiDeps, role: "input" | "output"): Catalogue {
  const ws = deps.repo.workspace;
  return Object.entries(ws.manifest.datasets)
    .filter(([, d]) => d.role === role)
    .map(([name, d]) => {
      const layout = datasetLayout(ws.baseline, ws.manifest, d.layout, d.key);
      const fields = layout
        ? layout.data.items
            .filter(
              (i) =>
                i.childIds.length === 0 &&
                i.path[0] === layout.data.items.find((r) => r.id === layout.recordId)?.name,
            )
            .map((i) => ({ name: i.name, pic: i.pic ? describePic(i.pic, i.usage) : "group" }))
        : [];
      return { name, ...(d.key ? { key: d.key } : {}), report: !layout, fields };
    });
}

/** Check an intent against the catalogue; returns problems in plain words. */
export function checkIntent(intent: IntentSpec, deps: AiDeps): string[] {
  const cat = new Map(outputCatalogue(deps).map((c) => [c.name, c]));
  const originals = new Map([...inputCatalogue(deps).map((c) => [c.name, c] as const), ...cat]);
  const issues: string[] = [];
  for (const p of intent.scope) {
    const ds = originals.get(p.dataset);
    if (!ds) issues.push(`scope uses unknown dataset ${p.dataset}`);
    else if (!ds.fields.some((f) => f.name === p.field))
      issues.push(`scope field ${p.field} is not in ${p.dataset}`);
    if (
      !/^-?\d+(\.\d+)?$/.test(p.value) &&
      ds?.fields.find((f) => f.name === p.field)?.pic.match(/\bnumeric\b/)
    )
      issues.push(`scope value '${p.value}' is not a number`);
  }
  for (const e of intent.expectChange) {
    const ds = cat.get(e.dataset);
    if (!ds) issues.push(`expectChange uses unknown dataset ${e.dataset}`);
    else
      for (const f of e.fields)
        if (f !== "*" && !ds.fields.some((x) => x.name === f))
          issues.push(`${f} is not a field of ${e.dataset}`);
  }
  if (intent.scope.length === 0) issues.push("scope is empty: every record would be in scope");
  return issues;
}

export async function draftIntent(
  deps: AiDeps,
  request: string,
  onEvent?: (e: LlmEvent) => void,
): Promise<{ intent: IntentSpec; issues: string[]; meta: LlmMeta }> {
  const cat = outputCatalogue(deps);
  const tables = deps.repo.analysis.copybooks.flatMap((c) =>
    c.constantTables.map(
      (t) =>
        `${c.name}.${t.name}: ${t.rows.map((r) => t.columns.map((col) => r[col]).join("@")).join(", ")}`,
    ),
  );
  const catalogue = [
    ...cat.map((c) =>
      c.report
        ? `${c.name} (report, no record layout)`
        : `${c.name} (key ${c.key ?? "?"}): ${c.fields.map((f) => `${f.name} [${f.pic}]`).join("; ")}`,
    ),
    ...(tables.length ? ["", "Decoded constant tables:", ...tables] : []),
  ].join("\n");
  const { value, meta } = await deps.llm.json(
    { messages: intentMessages(request, catalogue), maxTokens: 1500, reasoningEffort: "low" },
    intentSchema(cat.map((c) => c.name)),
    (x) => intentZ.parse(x),
    { purpose: "intent", promptVersion: INTENT_VERSION, ...(onEvent ? { onEvent } : {}) },
  );
  return { intent: value, issues: checkIntent(value, deps), meta };
}

export interface Proposal {
  id: string;
  attempt: number;
  request: string;
  intent: IntentSpec;
  rationale: string;
  risks: string[];
  edits: ProposedEdit[];
  results: EditResult[];
  changes: Record<string, string>;
  diff: string;
  citations: CitationCheck[];
  impact: { seeds: string[]; programs: string[]; datasets: string[]; hazards: string[] };
  context: { refs: string[]; totalTokens: number; dropped: number };
  meta: LlmMeta;
  createdAt: string;
}

export function impactSummary(r: ImpactReport): Proposal["impact"] {
  return {
    seeds: r.seeds,
    programs: r.affected.program.map((p) => p.label),
    datasets: r.affected.dataset.map((d) => d.label),
    hazards: r.hazards
      .filter((h) => h.severity !== "low")
      .map((h) => `[${h.severity}] ${h.origin.file}:${h.origin.line} ${h.message}`),
  };
}

function buildProposal(
  deps: AiDeps,
  base: Omit<Proposal, "results" | "changes" | "diff" | "citations" | "id" | "createdAt">,
  refs: { file: string; start: number; end: number }[],
): Proposal {
  const files = deps.repo.analysis.files;
  const { changes, results } = applyEdits(files, base.edits);
  const diff = Object.entries(changes)
    .map(([f, c]) => unifiedDiff(f, files[f] ?? "", c))
    .join("");
  const p: Proposal = {
    ...base,
    id: randomUUID().slice(0, 12),
    results,
    changes,
    diff,
    citations: checkCitations(base.rationale, refs),
    createdAt: new Date().toISOString(),
  };
  mkdirSync(join(deps.cfg.COBALT_HOME, "proposals"), { recursive: true });
  writeFileSync(
    join(deps.cfg.COBALT_HOME, "proposals", `${p.id}.json`),
    JSON.stringify(p, null, 2),
  );
  return p;
}

export async function propose(
  deps: AiDeps,
  input: { request: string; intent: IntentSpec; seeds?: string[]; bypassCache?: boolean },
  onEvent?: (e: LlmEvent) => void,
): Promise<Proposal> {
  const { analysis, search } = deps.repo;
  const seeds = input.seeds?.length ? input.seeds : deps.repo.seedsForRequest(input.request);
  const impact = analyzeImpact(analysis.graph, seeds, analysis.hazards);
  const summary = impactSummary(impact);
  const impactText = [
    `Affected programs: ${summary.programs.join(", ")}`,
    `Affected output datasets: ${summary.datasets.join(", ")}`,
    "HAZARDS:",
    ...summary.hazards,
  ].join("\n");
  const { pack, messages } = fitToBudget(
    (budget) => {
      const p = buildContextPack(analysis, search, { task: "propose", budget, seeds, impact });
      const m = proposeMessages({
        request: input.request,
        intent: JSON.stringify(input.intent),
        impact: impactText,
        context: renderContextPack(p),
      });
      return { pack: p, messages: m };
    },
    {
      contextBudget: deps.cfg.LLM_CONTEXT_TOKENS,
      maxOutput: deps.cfg.LLM_MAX_OUTPUT_PROPOSE,
      tpm: deps.cfg.LLM_TPM_BUDGET,
    },
  );
  const { value, meta } = await deps.llm.json(
    {
      messages,
      maxTokens: deps.cfg.LLM_MAX_OUTPUT_PROPOSE,
      reasoningEffort: "medium",
    },
    EDIT_SCHEMA,
    (x) => editsZ.parse(x),
    {
      purpose: "propose",
      promptVersion: PROPOSE_VERSION,
      ...(input.bypassCache ? { bypassCache: true } : {}),
      ...(onEvent ? { onEvent } : {}),
    },
  );
  return buildProposal(
    deps,
    {
      attempt: 1,
      request: input.request,
      intent: input.intent,
      rationale: asciiHyphens(value.rationale),
      risks: value.risks,
      edits: value.edits,
      impact: summary,
      context: {
        refs: pack.items.map((i) => i.ref),
        totalTokens: pack.totalTokens,
        dropped: pack.dropped.length,
      },
      meta,
    },
    packRanges(pack),
  );
}

export async function repair(
  deps: AiDeps,
  prev: Proposal,
  failed: ValidationResult,
  onEvent?: (e: LlmEvent) => void,
): Promise<Proposal> {
  const { analysis, search } = deps.repo;
  const diagnostics = failed.compile.candidate
    .filter((c) => !c.ok)
    .map((c) => `${c.command.join(" ")}\n${c.stdout}${c.stderr}`.trim())
    .join("\n\n");
  const files = [...new Set(prev.edits.map((e) => e.file))];
  const seeds = files.flatMap((f) => {
    const cb = analysis.copybooks.find((c) => c.file === f);
    if (cb) return [`copybook:${cb.name}`];
    return [...analysis.graph.nodes.values()]
      .filter((n) => n.kind === "paragraph" && n.origin?.file === f)
      .map((n) => n.id);
  });
  const { pack, messages } = fitToBudget(
    (budget) => {
      const p = buildContextPack(analysis, search, { task: "repair", budget, seeds });
      const m = repairMessages({
        request: prev.request,
        previous: JSON.stringify(prev.edits),
        diagnostics,
        context: renderContextPack(p),
      });
      return { pack: p, messages: m };
    },
    {
      contextBudget: deps.cfg.LLM_CONTEXT_TOKENS,
      maxOutput: deps.cfg.LLM_MAX_OUTPUT_PROPOSE,
      tpm: deps.cfg.LLM_TPM_BUDGET,
    },
  );
  const { value, meta } = await deps.llm.json(
    {
      messages,
      maxTokens: deps.cfg.LLM_MAX_OUTPUT_PROPOSE,
      reasoningEffort: "medium",
    },
    EDIT_SCHEMA,
    (x) => editsZ.parse(x),
    { purpose: "repair", promptVersion: REPAIR_VERSION, ...(onEvent ? { onEvent } : {}) },
  );
  return buildProposal(
    deps,
    {
      attempt: prev.attempt + 1,
      request: prev.request,
      intent: prev.intent,
      rationale: asciiHyphens(value.rationale),
      risks: value.risks,
      edits: value.edits,
      impact: prev.impact,
      context: {
        refs: pack.items.map((i) => i.ref),
        totalTokens: pack.totalTokens,
        dropped: pack.dropped.length,
      },
      meta,
    },
    packRanges(pack),
  );
}

export type ValidateEvent =
  | { type: "stage"; attempt: number; stage: StageEvent }
  | { type: "repair"; attempt: number; proposalId: string }
  | { type: "llm"; event: LlmEvent };

/** Validate a proposal; on compile failure ask the model to repair it (at most `maxRepairs` times). */
export async function validateProposal(
  deps: AiDeps,
  proposal: Proposal,
  intent: IntentSpec,
  onEvent: (e: ValidateEvent) => void = () => {},
  maxRepairs = 2,
): Promise<{
  result: ValidationResult;
  proposal: Proposal;
  attempts: { proposalId: string; verdict: string }[];
}> {
  let current = proposal;
  const attempts: { proposalId: string; verdict: string }[] = [];
  for (;;) {
    const result = await validate(
      {
        workspace: deps.repo.workspace,
        changes: current.changes,
        intent,
        source: "ai",
        label: `AI proposal ${current.id} (attempt ${current.attempt})`,
        request: current.request,
      },
      { cfg: deps.cfg, manager: deps.manager },
      (stage) => onEvent({ type: "stage", attempt: current.attempt, stage }),
    );
    attempts.push({ proposalId: current.id, verdict: result.verdict });
    if (result.verdict !== "compile-failed" || attempts.length > maxRepairs)
      return { result, proposal: current, attempts };
    current = await repair(deps, current, result, (event) => onEvent({ type: "llm", event }));
    onEvent({ type: "repair", attempt: current.attempt, proposalId: current.id });
  }
}
