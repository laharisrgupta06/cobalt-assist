/**
 * Pure projections for the dependency map (unit-tested in test/graph.test.ts): which affected items are
 * direct or indirect, hazard counts per program, kind filters and "only affected".
 */
import type { GraphData, Hazard, LabelledStep } from "../../api/types";

export type Severity = "high" | "medium" | "low";
export type HazardCounts = Record<Severity, number>;
export type Link = "off" | "direct" | "indirect";
export const MAP_KINDS = ["program", "copybook", "dataset"] as const;
export type MapKind = (typeof MAP_KINDS)[number];

/** The map item an analyser node belongs to: itself, or the program named in a field/paragraph/file id. */
export function mapOwner(id: string): string {
  const [kind, prog] = id.split(":");
  if (kind === "program" || kind === "copybook" || kind === "dataset") return id;
  return prog ? `program:${prog}` : id;
}

/**
 * An affected item is direct when the analyser's path from the selection reaches it without passing
 * through another item on the map (a program, copybook or dataset, including fields and paragraphs that
 * belong to another program). Everything else is indirect.
 */
export function directIds(
  mapIds: ReadonlySet<string>,
  seeds: ReadonlySet<string>,
  why: ReadonlyMap<string, LabelledStep[]>,
): Set<string> {
  const out = new Set<string>();
  const seedOwners = new Set([...seeds].map(mapOwner));
  for (const [id, steps] of why) {
    if (seeds.has(id)) continue;
    const between = steps
      .filter((s) => s.kind !== "SEED")
      .slice(0, -1)
      .map((s) => mapOwner(s.to));
    if (!between.some((x) => x !== id && mapIds.has(x) && !seedOwners.has(x))) out.add(id);
  }
  return out;
}

/** How an edge relates to the current selection: on its path from a seed (direct), further on, or not. */
export function edgeLink(
  from: string,
  to: string,
  h: { seeds: ReadonlySet<string>; affected: ReadonlySet<string> } | null,
): Link {
  if (!h) return "off";
  const inSet = (id: string) => h.seeds.has(id) || h.affected.has(id);
  if (!inSet(from) || !inSet(to)) return "off";
  return h.seeds.has(from) || h.seeds.has(to) ? "direct" : "indirect";
}

export function hazardCounts(hazards: readonly Hazard[]): Map<string, HazardCounts> {
  const out = new Map<string, HazardCounts>();
  for (const h of hazards) {
    const id = `program:${h.program}`;
    const c = out.get(id) ?? { high: 0, medium: 0, low: 0 };
    const sev = (["high", "medium", "low"] as const).find((s) => s === h.severity) ?? "low";
    c[sev] += 1;
    out.set(id, c);
  }
  return out;
}

/** Nodes of the chosen kinds (and, when asked, only the selection and what it affects); edges between them. */
export function visibleGraph(
  graph: GraphData,
  kinds: ReadonlySet<string>,
  onlyIds: ReadonlySet<string> | null,
): GraphData {
  const nodes = graph.nodes.filter(
    (n) =>
      (kinds.has(n.kind) || !MAP_KINDS.includes(n.kind as MapKind)) &&
      (!onlyIds || onlyIds.has(n.id)),
  );
  const ids = new Set(nodes.map((n) => n.id));
  return { nodes, edges: graph.edges.filter((e) => ids.has(e.from) && ids.has(e.to)) };
}

export interface CardPlace {
  side: "left" | "right";
  edge: "top" | "bottom";
  width: number;
  maxHeight: number;
}

const GAP = 12;
/** The zoom buttons' column at the bottom right. */
const ZOOM_W = 56;

/**
 * Where the details card goes: the corner away from the clicked box, and no taller than the free space when
 * the two overlap sideways, so the box (and the second click of a double-click) stays reachable.
 */
export function cardPlace(
  box: { x: number; y: number; w: number; h: number },
  view: { w: number; h: number },
): CardPlace {
  const width = Math.max(200, Math.min(384, view.w - ZOOM_W - GAP * 2));
  const side = box.x + box.w / 2 > view.w / 2 ? "left" : "right";
  const edge = box.y + box.h / 2 > view.h / 2 ? "top" : "bottom";
  const clear =
    side === "left" ? box.x > width + GAP * 2 : box.x + box.w < view.w - ZOOM_W - width - GAP;
  const free = edge === "top" ? box.y : view.h - box.y - box.h;
  return {
    side,
    edge,
    width,
    maxHeight: Math.max(120, clear ? view.h - GAP * 2 : free - GAP * 2),
  };
}
