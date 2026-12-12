/**
 * One hazard on the impact chart: hatched status cell, plain-language title, the analyser's code verbatim,
 * its message and a link to the exact line.
 */
import { useState } from "react";
import type { Hazard, Origin } from "../../api/types";
import { StatusCell } from "../../ui/Chart";

const title = (kind: string) => {
  const t = kind.toLowerCase().replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
};

export function HazardRow({ h, onJump }: { h: Hazard; onJump: (o: Origin) => void }) {
  const high = h.severity === "high";
  const [open, setOpen] = useState(false);
  return (
    <li className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 px-3 py-3">
      <StatusCell kind={high ? "hazard" : "warn"}>{high ? "Hazard" : "Risk"}</StatusCell>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="text-sm font-semibold text-ink">
            {title(h.kind)} in {h.program}
          </span>
          <button
            type="button"
            onClick={() => onJump(h.origin)}
            className="inline-flex min-h-6 items-center font-mono text-sm text-accent hover:underline"
          >
            {h.origin.file.split("/").pop()}:{h.origin.line}
          </button>
        </div>
        <p className="font-mono text-xs text-ink-3">{h.kind}</p>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className={`mt-1 w-full text-left text-sm text-ink-2 hover:text-ink ${open ? "" : "line-clamp-1"}`}
        >
          {h.message}
        </button>
      </div>
    </li>
  );
}
