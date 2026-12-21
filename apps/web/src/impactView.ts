/**
 * Pure projections of an impact result onto the editor and the map (unit-tested in test/ui.test.ts).
 */
import type { GraphData, Hazard, ImpactResponse, LabelledStep, RepoInfo } from "./api/types";
import type { MapHighlight } from "./components/GraphView";
import { directIds } from "./components/map/graphModel";

/** Graph id of the program or copybook whose source file is open. */
export function seedIdFor(repo: RepoInfo | null, file: string | null): string | null {
  if (!repo || !file) return null;
  const p = repo.programs.find((x) => x.file === file);
  if (p) return `program:${p.id}`;
  const c = repo.copybooks.find((x) => x.file === file);
  return c ? `copybook:${c.name.toUpperCase()}` : null;
}

/** Lines of `file` touched by the impact result (paragraphs, data items, FDs; not whole units). */
export function impactLines(impact: ImpactResponse | null, file: string | null): number[] {
  if (!impact || !file) return [];
  const out = new Set<number>();
  for (const list of Object.values(impact.affected))
    for (const e of list ?? [])
      if (e.origin?.file === file && e.kind !== "program" && e.kind !== "copybook")
        out.add(e.origin.line);
  return [...out].sort((a, b) => a - b);
}

export function hazardsIn(hazards: Hazard[], file: string | null): Hazard[] {
  return file ? hazards.filter((h) => h.origin.file === file) : [];
}

export function mapHighlight(
  impact: ImpactResponse | null,
  on: boolean,
  graph?: GraphData | null,
): MapHighlight | null {
  if (!impact || !on) return null;
  const affected = new Set<string>();
  const why = new Map<string, LabelledStep[]>();
  for (const list of Object.values(impact.affected))
    for (const e of list ?? []) {
      affected.add(e.id);
      why.set(e.id, e.why);
    }
  const seeds = new Set(impact.seeds);
  const mapIds = new Set((graph?.nodes ?? []).map((n) => n.id));
  return {
    affected,
    seeds,
    hazards: new Set(impact.hazards.map((h) => `program:${h.program}`)),
    why,
    direct: directIds(mapIds, seeds, why),
  };
}

export const isCobolFile = (path: string | null): boolean =>
  Boolean(path && /\.(cbl|cob|cpy)$/i.test(path));
