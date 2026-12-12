/**
 * Pure projections of an impact result onto the editor and the map (unit-tested in test/ui.test.ts).
 */
import type { Hazard, ImpactResponse, RepoInfo } from "./api/types";
import type { MapHighlight } from "./components/GraphView";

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

export function mapHighlight(impact: ImpactResponse | null, on: boolean): MapHighlight | null {
  if (!impact || !on) return null;
  const affected = new Set<string>();
  for (const list of Object.values(impact.affected)) for (const e of list ?? []) affected.add(e.id);
  return {
    affected,
    seeds: new Set(impact.seeds),
    hazards: new Set(impact.hazards.map((h) => `program:${h.program}`)),
  };
}

export const isCobolFile = (path: string | null): boolean =>
  Boolean(path && /\.(cbl|cob|cpy)$/i.test(path));
