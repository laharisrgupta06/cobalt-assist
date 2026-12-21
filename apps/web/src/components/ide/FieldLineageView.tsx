/**
 * One field's lineage from POST /lineage: where its value comes from (reverse), where it goes (forward) or
 * both, as a graph. Used by the business impact review and the field tracer on the dependency graph.
 */
import { useState } from "react";
import type { FieldImpact } from "../../api/v1";
import type { Theme } from "../../theme/palette";
import { LineageGraph } from "./LineageGraph";

interface Props {
  upstream: FieldImpact;
  downstream: FieldImpact;
  focus: string;
  theme: Theme;
  onOpen: (file: string, line: number) => void;
  /** Tailwind height class for the graph box. */
  height?: string;
}

export function FieldLineageView({ upstream, downstream, focus, theme, onOpen, height }: Props) {
  const [side, setSide] = useState<"both" | "up" | "down">("both");
  const unresolved =
    upstream.unresolvedDependencies.length + downstream.unresolvedDependencies.length;
  return (
    <>
      <div
        className="mb-1.5 flex flex-wrap items-center gap-1 text-xs"
        role="group"
        aria-label="Direction"
      >
        {(
          [
            ["both", "Both"],
            ["up", `Where it comes from (${upstream.nodes.length - 1})`],
            ["down", `Where it goes (${downstream.nodes.length - 1})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            aria-pressed={side === k}
            onClick={() => setSide(k)}
            className={`rounded-sm border px-1.5 py-0.5 ${side === k ? "border-accent bg-accent-tint text-ink" : "border-rule-strong text-ink-2"}`}
          >
            {label}
          </button>
        ))}
        <span className="ml-2 text-ink-3">
          Click a field or an arrow to open its source. Dashed arrows are conservative.
          {unresolved
            ? ` ${unresolved} unresolved or uncertain dependenc${unresolved === 1 ? "y" : "ies"} (not drawn).`
            : ""}
        </span>
      </div>
      <div className={`${height ?? "h-[28rem]"} border border-rule`}>
        <LineageGraph
          key={`${focus}:${side}`}
          impacts={
            side === "up" ? [upstream] : side === "down" ? [downstream] : [upstream, downstream]
          }
          focus={focus}
          theme={theme}
          onOpen={(o) => onOpen(o.file, o.line)}
        />
      </div>
    </>
  );
}
