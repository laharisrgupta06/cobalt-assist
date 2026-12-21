/**
 * One node on the dependency map. Every node has the same furniture: a kind stripe, a kind tag, hazard
 * counts (programs) and the name. State never relies on colour alone: a seed is reversed (filled), a hazard
 * is hatched with an icon, a direct dependency has a heavy solid outline, an indirect one a dashed outline,
 * and nodes outside the impact recede to muted text. The state word is part of the accessible name; the map
 * legend explains the marks. Click selects (details card), double-click opens the source.
 */
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { TriangleAlert } from "lucide-react";
import type { GraphNode } from "../../api/types";
import type { HazardCounts } from "./graphModel";

export type MapState = "seed" | "hazard" | "direct" | "indirect" | "muted" | "normal";

export type MapNodeData = {
  node: GraphNode;
  tag: string;
  stripe: string;
  state: MapState;
  /** For an affected hazard node: reached directly or through another item. */
  link?: "direct" | "indirect";
  hazards?: HazardCounts;
  large: boolean;
  selected: boolean;
  onSelect: (n: GraphNode) => void;
  onOpen: (n: GraphNode) => void;
};

export type MapFlowNode = Node<MapNodeData, "item">;

export const NODE_W = 140;
export const NODE_H = 56;
export const LARGE_W = 210;
export const LARGE_H = 80;

const FRAME: Record<MapState, string> = {
  seed: "border-2 border-accent-fill bg-accent-fill text-on-accent",
  hazard: "hatch-hazard border-2 border-hazard text-ink",
  direct: "border-2 border-ink bg-surface text-ink",
  indirect: "border-2 border-dashed border-ink-2 bg-surface text-ink",
  muted: "border border-rule bg-paper text-ink-3",
  normal: "border border-rule bg-surface text-ink",
};

const WORD: Partial<Record<MapState, string>> = {
  seed: "selected",
  direct: "affected directly",
  indirect: "affected indirectly",
};

const SEV = [
  ["high", "H", "bg-hazard text-on-accent"],
  ["medium", "M", "bg-warn-tint text-ink"],
  ["low", "L", "bg-sunken text-ink-2"],
] as const;

export function HazardBadges({ counts, large }: { counts: HazardCounts; large?: boolean }) {
  const shown = SEV.filter(([k]) => counts[k] > 0);
  if (!shown.length) return null;
  return (
    <span className="ml-auto flex shrink-0 gap-0.5" aria-hidden>
      {shown.map(([k, letter, cls]) => (
        <span
          key={k}
          title={`${counts[k]} ${k} hazard${counts[k] === 1 ? "" : "s"}`}
          className={`rounded px-1 font-mono leading-tight font-semibold normal-case ${large ? "text-sm" : "text-[11px]"} ${cls}`}
        >
          {letter}
          {counts[k]}
        </span>
      ))}
    </span>
  );
}

const hazardWords = (c?: HazardCounts) =>
  c && c.high + c.medium + c.low
    ? `, hazards: ${c.high} high, ${c.medium} medium, ${c.low} low`
    : "";

export function MapNode({ data }: NodeProps<MapFlowNode>) {
  const { node, tag, stripe, state, link, hazards, large, selected, onSelect, onOpen } = data;
  const role = typeof node.meta?.role === "string" ? node.meta.role : "";
  const word =
    state === "hazard"
      ? `affected ${link === "indirect" ? "indirectly" : "directly"}, has hazards`
      : WORD[state];
  const frame =
    state === "hazard" && link === "indirect" ? `${FRAME.hazard} border-dashed` : FRAME[state];
  return (
    <>
      <Handle
        type="target"
        position={Position.Left}
        className="!size-1 !min-h-0 !min-w-0 !border-0 !bg-transparent"
      />
      <button
        type="button"
        onClick={() => onSelect(node)}
        onDoubleClick={() => onOpen(node)}
        aria-pressed={selected}
        aria-label={`${tag} ${node.label}${role ? `, ${role}` : ""}${word ? `, ${word}` : ""}${hazardWords(hazards)}. Show details; double-click to open`}
        style={{ width: large ? LARGE_W : NODE_W, height: large ? LARGE_H : NODE_H }}
        className={`pointer-events-auto nodrag flex items-stretch overflow-hidden rounded-lg text-left shadow-sm hover:border-accent hover:shadow-md ${frame} ${selected ? "ring-2 ring-accent ring-offset-2 ring-offset-paper" : ""}`}
      >
        <span
          aria-hidden
          className={large ? "w-2 shrink-0" : "w-1.5 shrink-0"}
          style={{ background: state === "seed" ? "transparent" : stripe }}
        />
        <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-2">
          <span
            className={`flex items-center gap-1 font-label font-semibold tracking-[0.06em] uppercase opacity-90 ${large ? "text-sm" : "text-xs"}`}
          >
            {tag}
            {role ? <span className="truncate font-normal normal-case">· {role}</span> : null}
            {hazards ? <HazardBadges counts={hazards} large={large} /> : null}
          </span>
          <span
            className={`flex items-center gap-1 truncate font-mono font-semibold ${large ? "text-xl" : "text-base"}`}
          >
            {state === "hazard" ? (
              <TriangleAlert
                size={large ? 18 : 14}
                strokeWidth={2}
                className="shrink-0 text-hazard"
                aria-hidden
              />
            ) : null}
            {node.label}
          </span>
        </span>
      </button>
      <Handle
        type="source"
        position={Position.Right}
        className="!size-1 !min-h-0 !min-w-0 !border-0 !bg-transparent"
      />
    </>
  );
}
