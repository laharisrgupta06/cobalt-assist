import type { ReactNode } from "react";
/** Three columns when there is room; in a narrow sidebar the location, then the item, moves underneath. */
export const row =
  "grid grid-cols-1 gap-x-2 px-2 py-1 @min-[13rem]:grid-cols-[6.5rem_minmax(0,1fr)] @min-[24rem]:grid-cols-[6.5rem_minmax(0,1fr)_auto]";
export const place = "justify-self-start @min-[13rem]:col-start-2 @min-[24rem]:col-start-auto";
export function ChartTable({ children }: { children: ReactNode }) {
  return (
    <div className="@container border border-rule bg-surface">
      <div aria-hidden className={row + " label-caps bg-ink text-paper"}>
        <span>Status</span>
        <span className="hidden @min-[13rem]:inline">Item</span>
        <span className="hidden @min-[24rem]:inline">Location</span>
      </div>
      <ul className="divide-y divide-rule">{children}</ul>
    </div>
  );
}
