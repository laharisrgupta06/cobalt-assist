/**
 * Fixed-format COBOL column zones, used by the status bar and the editor's column ruler.
 */
export type ColumnZone = "sequence" | "indicator" | "area-a" | "area-b" | "identification";

export interface ZoneSpan {
  zone: ColumnZone;
  from: number;
  to: number;
  label: string;
}

export const ZONES: readonly ZoneSpan[] = [
  { zone: "sequence", from: 1, to: 6, label: "Sequence" },
  { zone: "indicator", from: 7, to: 7, label: "Indicator" },
  { zone: "area-a", from: 8, to: 11, label: "Area A" },
  { zone: "area-b", from: 12, to: 72, label: "Area B" },
  { zone: "identification", from: 73, to: Number.POSITIVE_INFINITY, label: "Identification" },
];

/** The zone a 1-based column falls in. */
export function columnZone(column: number): ZoneSpan {
  const c = Math.max(1, Math.floor(column));
  return ZONES.find((z) => c >= z.from && c <= z.to) ?? (ZONES[4] as ZoneSpan);
}
