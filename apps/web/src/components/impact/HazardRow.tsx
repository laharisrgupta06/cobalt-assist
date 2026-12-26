import { useState } from "react";
import { place, row } from "./ChartTable";
/**
 * One hazard on the impact chart: hatched status cell, plain-language title, the analyser's code verbatim,
 * its message and a link to the exact line.
 */
import type { Hazard, Origin } from "../../api/types";
import { StatusCell } from "../../ui/Chart";

const title = (kind: string) => {
  const t = kind.toLowerCase().replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
};

export function HazardRow({ h, onJump }: { h: Hazard; onJump: (o: Origin) => void }) {
  const high = h.severity === "high";

  const [expanded, setExpanded] = useState(false);
  return (
    <li className={row}>
      <span>
        <StatusCell kind={high ? "hazard" : "warn"}>{high ? "Hazard" : "Risk"}</StatusCell>
      </span>
      <button
        className="min-h-6 min-w-0 text-left text-sm wrap-anywhere font-semibold hover:text-accent"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {title(h.kind)} in {h.program}
      </button>
      <button
        type="button"
        onClick={() => onJump(h.origin)}
        className={`min-h-6 self-start font-mono text-xs whitespace-nowrap text-accent hover:underline ${place}`}
      >
        {h.origin.file.split("/").pop()}:{h.origin.line}
      </button>
      <p className="col-span-full font-mono text-xs wrap-anywhere text-ink-3">{h.kind}</p>
      <p className={"col-span-full text-sm text-ink-2 " + (expanded ? "" : "line-clamp-1")}>
        {h.message}
      </p>
    </li>
  );
}
