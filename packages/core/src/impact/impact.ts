/**
 * Deterministic impact analysis: breadth-first propagation over the code graph from seed nodes.
 * Every affected node carries the chain of edges ("why path") that reached it.
 */
import type { Origin } from "../types.js";
import type { CodeGraph, EdgeKind, GraphEdge, NodeKind } from "../graph/types.js";
import type { Hazard } from "./hazards.js";

export interface ImpactStep {
  from: string;
  to: string;
  kind: EdgeKind | "SEED";
  origin?: Origin;
}

export interface ImpactEntry {
  id: string;
  kind: NodeKind;
  label: string;
  program?: string;
  origin?: Origin;
  why: ImpactStep[];
}

export interface ImpactReport {
  seeds: string[];
  affected: Record<NodeKind, ImpactEntry[]>;
  hazards: Hazard[];
}

/**
 * Traversal states:
 *  full    — the node's value/definition may change (data) or must be re-checked (copybook)
 *  partial — a data group containing a changed field (propagates outward only, not to siblings)
 *  control — a paragraph whose control flow depends on a change: all its writes are affected
 *  reads   — a paragraph that reads a changed field without depending on it for control
 *  touch   — listed as affected; not expanded further (programs, input files)
 */
type State = "full" | "partial" | "control" | "reads" | "touch";

interface Visit {
  id: string;
  state: State;
}

const RANK: Record<State, number> = { touch: 0, reads: 1, partial: 2, control: 3, full: 4 };

function next(g: CodeGraph, v: Visit): [Visit, GraphEdge, "out" | "in"][] {
  const n = g.node(v.id);
  if (!n) return [];
  const out: [Visit, GraphEdge, "out" | "in"][] = [];
  const go = (e: GraphEdge, dir: "out" | "in", state: State): void => {
    out.push([{ id: dir === "out" ? e.to : e.from, state }, e, dir]);
  };
  const owner = n.program ? `program:${n.program}` : undefined;
  if (owner && v.state !== "touch" && n.kind !== "program")
    go({ from: v.id, to: owner, kind: "CONTAINS" }, "out", "touch");
  switch (n.kind) {
    case "copybook":
      for (const e of g.incoming(v.id, ["INCLUDES"]))
        go(e, "in", g.node(e.from)?.kind === "copybook" ? "full" : "touch");
      for (const e of g.outgoing(v.id, ["DEFINES"])) go(e, "out", "full");
      break;
    case "data":
      // A partly changed group only partly changes what it flows into; field-level edges carry the precise path.
      for (const e of g.outgoing(v.id, ["DATAFLOW"]))
        go(e, "out", v.state === "full" ? "full" : "partial");
      for (const e of g.outgoing(v.id, ["RECORD_OF"])) go(e, "out", "full");
      for (const e of g.outgoing(v.id, ["CHILD_OF"])) go(e, "out", "partial");
      for (const e of g.outgoing(v.id, ["REDEFINES"])) go(e, "out", "full");
      for (const e of g.incoming(v.id, ["REDEFINES"])) go(e, "in", "full");
      if (v.state === "full") {
        for (const e of g.incoming(v.id, ["CHILD_OF"])) go(e, "in", "full");
        for (const e of g.incoming(v.id, ["READS_FIELD"]))
          go(e, "in", e.meta?.control ? "control" : "reads");
      }
      break;
    case "paragraph":
      if (v.state === "control" || v.state === "full") {
        for (const e of g.outgoing(v.id, ["WRITES_FIELD"])) go(e, "out", "full");
        for (const e of g.outgoing(v.id, ["PERFORMS"])) go(e, "out", "control");
      }
      break;
    case "file": {
      const written = g.incoming(v.id, ["WRITES_FILE"]).length > 0;
      if (written && v.state === "full")
        for (const e of g.outgoing(v.id, ["BOUND_TO"])) go(e, "out", "full");
      // An input file reached through a dataset: its records contain changed data (field-level flow is precise).
      if (v.state === "full" && !written)
        for (const e of g.incoming(v.id, ["RECORD_OF"])) go(e, "in", "partial");
      break;
    }
    case "dataset":
      for (const e of g.incoming(v.id, ["BOUND_TO"])) {
        const reader = g.incoming(e.from, ["READS_FILE"]).length > 0;
        if (reader) go(e, "in", "full");
      }
      break;
    case "program":
      break;
  }
  return out;
}

export function analyzeImpact(g: CodeGraph, seeds: string[], hazards: Hazard[] = []): ImpactReport {
  const best = new Map<string, State>();
  const why = new Map<string, ImpactStep[]>();
  const queue: Visit[] = [];
  for (const s of seeds) {
    if (!g.node(s)) continue;
    const kind = g.node(s)?.kind;
    const state: State = kind === "paragraph" ? "control" : kind === "program" ? "touch" : "full";
    best.set(s, state);
    why.set(s, [{ from: s, to: s, kind: "SEED" }]);
    queue.push({ id: s, state });
  }
  while (queue.length > 0) {
    const v = queue.shift() as Visit;
    for (const [nv, e] of next(g, v)) {
      const prev = best.get(nv.id);
      if (prev !== undefined && RANK[prev] >= RANK[nv.state]) continue;
      best.set(nv.id, nv.state);
      why.set(nv.id, [
        ...(why.get(v.id) ?? []),
        { from: v.id, to: nv.id, kind: e.kind, ...(e.origin ? { origin: e.origin } : {}) },
      ]);
      queue.push(nv);
    }
  }
  const affected: ImpactReport["affected"] = {
    program: [],
    copybook: [],
    paragraph: [],
    data: [],
    file: [],
    dataset: [],
  };
  for (const [id] of best) {
    const n = g.node(id);
    if (!n) continue;
    affected[n.kind].push({
      id,
      kind: n.kind,
      label: n.label,
      ...(n.program ? { program: n.program } : {}),
      ...(n.origin ? { origin: n.origin } : {}),
      why: why.get(id) ?? [],
    });
  }
  for (const list of Object.values(affected))
    list.sort((a, b) => a.why.length - b.why.length || a.id.localeCompare(b.id));
  const hit = new Set(best.keys());
  return { seeds, affected, hazards: hazards.filter((h) => h.related.some((r) => hit.has(r))) };
}

/** Seed nodes for changed lines of one file: data items defined on those lines and paragraphs containing them. */
export function seedsForLines(g: CodeGraph, file: string, lines: number[]): string[] {
  const set = new Set(lines);
  const out = new Set<string>();
  for (const n of g.nodes.values()) {
    if (!n.origin || n.origin.file !== file) continue;
    if (n.kind === "data" && set.has(n.origin.line)) out.add(n.id);
    if (n.kind === "paragraph") {
      const end = Number(n.meta?.endLine ?? n.origin.line);
      if (lines.some((l) => l >= n.origin!.line && l <= end)) out.add(n.id);
    }
  }
  // A changed line inside a multi-line data entry (e.g. OCCURS on a continuation line) belongs to the entry above it.
  if (out.size === 0) {
    const data = [...g.nodes.values()].filter((n) => n.kind === "data" && n.origin?.file === file);
    for (const l of lines) {
      const above = data
        .filter((n) => (n.origin?.line ?? 0) <= l)
        .sort((a, b) => (b.origin?.line ?? 0) - (a.origin?.line ?? 0));
      const nearest = above[0]?.origin?.line;
      for (const n of above.filter((x) => x.origin?.line === nearest)) out.add(n.id);
    }
  }
  return [...out];
}
