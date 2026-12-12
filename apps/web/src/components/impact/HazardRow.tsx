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
    <li className="grid grid-cols-[6.5rem_minmax(0,1fr)_auto] items-start gap-x-3 px-3 py-3">
      <span>
        <StatusCell kind={high ? "hazard" : "warn"}>{high ? "Hazard" : "Risk"}</StatusCell>
      </span>
      <div className="min-w-0">
        <span className="text-sm font-semibold text-ink">
          {title(h.kind)} in {h.program}
        </span>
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
      <button
        type="button"
        onClick={() => onJump(h.origin)}
        className="inline-flex min-h-6 items-center font-mono text-xs whitespace-nowrap text-accent hover:underline"
      >
        {h.origin.file.split("/").pop()}:{h.origin.line}
      </button>
    </li>
  );
}
