import type { ReactNode } from "react";
export const row = "grid grid-cols-[6.5rem_minmax(0,1fr)_auto] gap-x-2 px-2 py-1";
export function ChartTable({ children }: { children: ReactNode }) {
  return (
    <div className="border border-rule bg-surface">
      <div aria-hidden className={row + " label-caps bg-ink text-paper"}>
        <span>Status</span>
        <span>Item</span>
        <span>Location</span>
      </div>
      <ul className="divide-y divide-rule">{children}</ul>
    </div>
  );
}
