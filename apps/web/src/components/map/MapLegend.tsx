/**
 * Key for the dependency map: node kinds, edge kinds, and (after an impact run) the state marks.
 */
import { TriangleAlert } from "lucide-react";
import type { Palette } from "../../theme/palette";

export const EDGE_KINDS = ["INCLUDES", "CALLS", "READS_FILE", "WRITES_FILE"] as const;

const EDGE_WORD: Record<(typeof EDGE_KINDS)[number], string> = {
  INCLUDES: "includes",
  CALLS: "calls",
  READS_FILE: "reads",
  WRITES_FILE: "writes",
};

export const edgeColour = (kind: string, p: Palette): string =>
  kind === "INCLUDES"
    ? p.copybook
    : kind === "CALLS"
      ? p.program
      : kind === "READS_FILE"
        ? p.dataset
        : kind === "WRITES_FILE"
          ? p.warn
          : p.ruleStrong;

export function MapLegend({ palette, impact }: { palette: Palette; impact: boolean }) {
  const kinds: [string, string][] = [
    ["Program", palette.program],
    ["Copybook", palette.copybook],
    ["Dataset", palette.dataset],
  ];
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-rule bg-surface px-3 py-2 text-xs whitespace-nowrap text-ink-2">
      {kinds.map(([label, c]) => (
        <span key={label} className="inline-flex items-center gap-2">
          <span aria-hidden className="h-3 w-2" style={{ background: c }} />
          {label}
        </span>
      ))}
      {EDGE_KINDS.map((k) => (
        <span key={k} className="inline-flex items-center gap-2">
          <svg aria-hidden width="18" height="6">
            <line x1="0" y1="3" x2="18" y2="3" stroke={edgeColour(k, palette)} strokeWidth="2" />
          </svg>
          {EDGE_WORD[k]}
        </span>
      ))}
      {impact ? (
        <>
          <span className="inline-flex items-center gap-2">
            <span aria-hidden className="size-3 bg-accent-fill" />
            Seed
          </span>
          <span className="inline-flex items-center gap-2">
            <span aria-hidden className="size-3 border-2 border-ink" />
            Affected
          </span>
          <span className="inline-flex items-center gap-2">
            <TriangleAlert size={12} strokeWidth={2} className="text-hazard" aria-hidden />
            Hazard
          </span>
        </>
      ) : null}
    </div>
  );
}
