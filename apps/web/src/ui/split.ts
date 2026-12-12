/**
 * Pure sizing rules for resizable panes (unit-tested in test/ui.test.ts).
 */
export interface SizeBounds {
  min: number;
  max: number;
}

export const clampSize = (size: number, b: SizeBounds): number =>
  Math.round(Math.min(b.max, Math.max(b.min, size)));

/**
 * New size for a keyboard step on a separator, or null for keys it ignores. `growKey` is the arrow that
 * makes the pane larger (ArrowRight for a left pane, ArrowLeft for a right pane, ArrowUp for a bottom pane).
 */
export function keySize(
  key: string,
  shift: boolean,
  size: number,
  b: SizeBounds,
  growKey: string,
  shrinkKey: string,
): number | null {
  const step = shift ? 64 : 16;
  if (key === growKey) return clampSize(size + step, b);
  if (key === shrinkKey) return clampSize(size - step, b);
  if (key === "Home") return b.min;
  if (key === "End") return b.max;
  return null;
}
