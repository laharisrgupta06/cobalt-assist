/**
 * Details of the selected map node: what it is, how the current impact reaches it (the analyser's "why
 * affected" path), the analyser's hazards in that program, and actions to open the source or start an
 * impact analysis from it. Everything shown comes from the graph, the impact result or the hazard list.
 */
import { Crosshair, FileCode2, TriangleAlert, X } from "lucide-react";
import type { GraphNode, Hazard, Origin } from "../../api/types";
import type { MapHighlight } from "../GraphView";
import { WhyPath } from "../impact/WhyPath";
import type { CardPlace } from "./graphModel";

interface Props {
  node: GraphNode;
  tag: string;
  highlight: MapHighlight | null;
  hazards: readonly Hazard[];
  large: boolean;
  place: CardPlace | null;
  onOpen: (n: GraphNode) => void;
  onJump: (o: Origin) => void;
  onImpact?: (n: GraphNode) => void;
  onClose: () => void;
}

const SEV_ORDER = { high: 0, medium: 1, low: 2 } as Record<string, number>;

export function MapDetails(p: Props) {
  const { node, highlight: h } = p;
  const why = h?.why?.get(node.id);
  const state = !h
    ? null
    : h.seeds.has(node.id)
      ? "Selected for this impact analysis"
      : h.affected.has(node.id)
        ? h.direct?.has(node.id)
          ? "Affected directly"
          : "Affected indirectly (through another program, copybook or dataset)"
        : "Not affected by the current selection";
  const own = p.hazards
    .filter((x) => node.kind === "program" && x.program === node.label)
    .sort((a, b) => (SEV_ORDER[a.severity] ?? 3) - (SEV_ORDER[b.severity] ?? 3));
  const at = p.place;
  return (
    <section
      aria-label={`Details for ${node.label}`}
      className={`absolute z-10 flex flex-col ${at?.edge === "top" ? "top-3" : "bottom-3"} ${at?.side === "right" ? "right-14" : "left-3"} overflow-hidden rounded-lg border border-rule bg-surface shadow-lg ${p.large ? "text-base" : "text-sm"}`}
      style={{
        width: at?.width ?? 320,
        maxHeight: `min(${at?.maxHeight ?? 240}px, calc(100% - 1.5rem))`,
      }}
    >
      <header className="flex items-center gap-2 border-b border-rule px-3 py-2">
        <span className="font-label text-xs font-semibold tracking-[0.06em] text-ink-2 uppercase">
          {p.tag}
        </span>
        <span className="font-mono font-semibold text-ink">{node.label}</span>
        <button
          type="button"
          onClick={p.onClose}
          aria-label="Close details"
          className="ml-auto inline-flex size-7 items-center justify-center rounded text-ink-2 hover:bg-sunken"
        >
          <X size={14} aria-hidden />
        </button>
      </header>
      <div className="min-h-0 space-y-2 overflow-auto px-3 py-2">
        {state ? <p className="text-ink-2">{state}</p> : null}
        {why && !h?.seeds.has(node.id) ? (
          <div>
            <p className="mb-1 text-xs font-semibold text-ink-2">Why affected</p>
            <WhyPath steps={why} onJump={p.onJump} />
          </div>
        ) : null}
        {own.length ? (
          <div>
            <p className="mb-1 text-xs font-semibold text-ink-2">
              Hazards in {node.label} ({own.length})
            </p>
            <ul className="space-y-1">
              {own.map((x, i) => (
                <li key={i}>
                  <button
                    type="button"
                    onClick={() => p.onJump(x.origin)}
                    className="flex w-full items-start gap-2 rounded px-1 py-0.5 text-left hover:bg-sunken"
                  >
                    <TriangleAlert
                      size={13}
                      aria-hidden
                      className={`mt-0.5 shrink-0 ${x.severity === "high" ? "text-hazard" : "text-warn"}`}
                    />
                    <span className="min-w-0">
                      <span className="font-semibold text-ink">{x.severity}</span>{" "}
                      <span className="font-mono text-xs text-ink-2">
                        {x.origin.file.split("/").pop()}:{x.origin.line}
                      </span>{" "}
                      <span className="text-ink-2">{x.message}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      <footer className="flex gap-2 border-t border-rule px-3 py-2">
        {node.origin ? (
          <button
            type="button"
            onClick={() => p.onOpen(node)}
            className="inline-flex min-h-8 items-center gap-1.5 rounded border border-rule px-2 text-ink hover:bg-sunken"
          >
            <FileCode2 size={14} aria-hidden /> Open source
          </button>
        ) : null}
        {p.onImpact ? (
          <button
            type="button"
            onClick={() => p.onImpact?.(node)}
            className="inline-flex min-h-8 items-center gap-1.5 rounded border border-rule px-2 text-ink hover:bg-sunken"
          >
            <Crosshair size={14} aria-hidden /> Show impact from here
          </button>
        ) : null}
      </footer>
    </section>
  );
}
