import {
  buildLineage,
  type FieldImpact,
  type FieldQuery,
  type LineageIndex,
  type RepoAnalysis,
} from "@cobalt/core";
import { z } from "zod";
import type { Services } from "../services.js";
import { checked, type Criteria } from "./criteria.js";
import { fields } from "./constrained.js";
import { requireValid } from "./sessions.js";
import type { ProposalV1 } from "./drafts.js";
const cache = new WeakMap<RepoAnalysis, { revision: string; index: LineageIndex }>();
export function indexFor(s: Pick<Services, "repo">, revision: string) {
  const a = s.repo.analysis,
    hit = cache.get(a);
  if (hit?.revision === revision) return hit.index;
  const index = buildLineage(a);
  cache.set(a, { revision, index });
  return index;
}
export const queryZ = z.strictObject({
  ids: z.array(z.string()).max(500).optional(),
  file: z.string().optional(),
  paragraph: z.string().optional(),
  start: z.number().int().positive().optional(),
  end: z.number().int().positive().optional(),
  direction: z.enum(["forward", "reverse"]).optional(),
});
export function changeImpact(index: LineageIndex, p: ProposalV1) {
  const ids = new Set<string>();
  for (const e of p.edits)
    for (const id of index.query({
      file: e.file,
      start: e.startLine,
      end: Math.max(e.endLine, e.startLine),
    }).roots)
      ids.add(id);
  for (const { key } of p.semantic) {
    if (key.startsWith("field ") && index.nodes.has(key.slice(6))) ids.add(key.slice(6));
    if (key.startsWith("statement "))
      for (const id of index.query({ paragraph: key.slice(10).replace(/ \d+$/, "") }).roots)
        ids.add(id);
    if (key.startsWith("paragraph "))
      for (const id of index.query({ paragraph: key.slice(10) }).roots) ids.add(id);
  }
  return index.query({ ids: [...ids] });
}
export function policyQuery(
  idx: LineageIndex,
  instruction: string,
  scope: string[] = [],
): FieldQuery {
  const words = new Set(instruction.toUpperCase().split(/[^A-Z0-9-]+/));
  const candidates = [...idx.nodes.values()].filter(
    (n) => n.origin && n.name !== "FILLER" && (!scope.length || scope.includes(n.origin.file)),
  );
  const exact = candidates.filter((n) => words.has(n.name));
  const ranked = candidates
    .filter((n) => n.copybook)
    .map((n) => ({
      n,
      score: n.name.split("-").filter((part) => part.length > 2 && words.has(part)).length,
    }))
    .filter((r) => r.score > 0);
  const best = ranked.reduce((v, r) => Math.max(v, r.score), 0);
  const top = ranked.filter((r) => r.score === best).map((r) => r.n);
  const columns = top.filter((n) => n.tableColumn);
  const matches = exact.length ? exact : columns.length ? columns : top;
  // Multiple program instances of the same COPY declaration are one source.
  const origins = new Map<string, string>();
  for (const n of matches) {
    const key = exact.length ? n.name : "inferred";
    const source = JSON.stringify(n.origin);
    if (origins.has(key) && origins.get(key) !== source) return { ids: [] };
    origins.set(key, source);
  }
  return { ids: matches.length > 500 ? [] : matches.map((n) => n.id) };
}
export function pathEvidence(impact: FieldImpact) {
  const edges = new Map(impact.edges.map((e) => [e.id, e]));
  return impact.outputs.map((o) => ({ ...o, evidence: o.path.map((id) => edges.get(id)!) }));
}
export function hints(impact: FieldImpact, fs: ReturnType<typeof fields>) {
  return pathEvidence(impact)
    .slice(0, 24)
    .map((o) => [
      fs.find((f) => f.field === o.field && f.dataset === o.dataset)?.id,
      o.evidence.map((e) => e.operation).slice(-4),
    ])
    .filter((x) => x[0]);
}
export function repairHints(idx: LineageIndex, p: ProposalV1) {
  const v = p.validation;
  if (!v) return [];
  const missing =
    v.result.characterization?.datasets
      .filter((d) => d.records.some((r) => r.classification === "missing-expected"))
      .map((d) => d.dataset) ?? [];
  const ids = idx.outputs
    .filter(
      (o) =>
        v.assertions.some(
          (x) => x.status === "failed" && x.field === o.field && x.dataset === o.dataset,
        ) || missing.includes(o.dataset),
    )
    .map((o) => o.id);
  const reverse = idx.query({ ids, direction: "reverse" });
  const relevant = new Set(reverse.nodes.map((n) => n.id));
  const targets = p.edits.filter((e) =>
    idx
      .query({ file: e.file, start: e.startLine, end: e.endLine })
      .roots.some((id) => relevant.has(id)),
  );
  return {
    outputs: ids.slice(0, 6),
    candidateLocations: targets.slice(0, 6).map((e) => [e.file, e.startLine]),
    upstream: reverse.edges
      .filter((e) => e.source !== e.target)
      .slice(0, 8)
      .map((e) => [e.origin.file, e.origin.line, e.statement.slice(0, 90)]),
  };
}
const key = (dataset: string, field: string) => dataset + "." + field;
export function review(s: Services, impact: FieldImpact, c: Criteria, instruction = "") {
  const fs = fields(s),
    names = fs.map((f) => key(f.dataset, f.field));
  const proposedFields =
    "expectChange" in c.intent
      ? c.intent.expectChange.flatMap((x) => x.fields.map((f) => key(x.dataset, f)))
      : [];
  const dependencyEvidence = pathEvidence(impact).filter((o) =>
    names.includes(key(o.dataset, o.field)),
  );
  const discovered = [...new Set(dependencyEvidence.map((o) => key(o.dataset, o.field)))];
  const potentiallyMissingFields = discovered.filter((k) => !proposedFields.includes(k));
  const words = new Set(instruction.toUpperCase().split(/[^A-Z0-9-]+/));
  return {
    status: "review_required",
    analysisComplete: false,
    proposedFields,
    mentionedFields: fs.filter((f) => words.has(f.field)).map((f) => key(f.dataset, f.field)),
    discovered,
    potentiallyMissingFields,
    dependencyEvidence,
    unresolvedDependencies: impact.unresolvedDependencies,
    protectedByDefault: names.filter((n) => !proposedFields.includes(n)),
    rules: c.rules,
    roots: impact.roots,
  };
}
export const decisionZ = z.strictObject({
  key: z.string(),
  accept: z.boolean(),
  reason: z.string().trim().min(1).max(500),
});
export function reviewed(
  s: Services,
  impact: FieldImpact,
  c: Criteria,
  decisions: z.infer<typeof decisionZ>[],
) {
  const next = structuredClone(c),
    intent = next.intent;
  requireValid("expectChange" in intent, "Only change policies support field decisions");
  const { potentiallyMissingFields, proposedFields } = review(s, impact, c);
  const allowed = new Set([...potentiallyMissingFields, ...proposedFields]);
  requireValid(
    new Set(decisions.map((x) => x.key)).size === decisions.length &&
      potentiallyMissingFields.every((k) => decisions.some((x) => x.key === k)),
    "Review each suggestion exactly once",
  );
  const catalogue = fields(s);
  for (const d of decisions) {
    const f = catalogue.find((x) => key(x.dataset, x.field) === d.key);
    requireValid(f && allowed.has(d.key) && d.reason.trim(), "Invalid field decision");
    let group = intent.expectChange.find((x) => x.dataset === f.dataset);
    if (!group) {
      group = { dataset: f.dataset, fields: [] };
      intent.expectChange.push(group);
    }
    group.fields = group.fields.filter((x) => x !== f.field);
    if (d.accept) group.fields.push(f.field);
    next.assumptions.push((d.accept ? "Accepted " : "Rejected ") + d.key + " — " + d.reason);
  }
  intent.expectChange = intent.expectChange.filter((x) => x.fields.length);
  return checked(s, next);
}
