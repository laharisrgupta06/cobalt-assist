/**
 * One node on the dependency map. Every node has the same furniture: a kind stripe, a kind tag and the name.
 * State never relies on colour alone: a seed is reversed (filled), a hazard is hatched with an icon, an
 * affected node has a heavy ink outline, and nodes outside the impact recede to muted text. The state word
 * is part of the accessible name; the map legend explains the marks.
 */
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { TriangleAlert } from "lucide-react";
import type { GraphNode } from "../../api/types";

export type MapState = "seed" | "hazard" | "affected" | "muted" | "normal";

export type MapNodeData = {
  node: GraphNode;
  tag: string;
  stripe: string;
  state: MapState;
  onOpen: (n: GraphNode) => void;
};

export type MapFlowNode = Node<MapNodeData, "item">;

export const NODE_W = 136;
export const NODE_H = 52;

const FRAME: Record<MapState, string> = {
  seed: "border-2 border-accent-fill bg-accent-fill text-on-accent",
  hazard: "hatch-hazard border-2 border-hazard text-ink",
  affected: "border-2 border-ink bg-surface text-ink",
  muted: "border border-rule bg-paper text-ink-3",
  normal: "border border-rule bg-surface text-ink",
};

const WORD: Partial<Record<MapState, string>> = {
  seed: "seed",
  hazard: "hazard",
  affected: "affected",
};

export function MapNode({ data }: NodeProps<MapFlowNode>) {
  const { node, tag, stripe, state, onOpen } = data;
  const role = typeof node.meta?.role === "string" ? node.meta.role : "";
  const word = WORD[state];
  return (
    <>
      <Handle
        type="target"
        position={Position.Left}
        className="!size-1 !min-h-0 !min-w-0 !border-0 !bg-transparent"
      />
      <button
        type="button"
        onClick={() => onOpen(node)}
        aria-label={`${tag} ${node.label}${role ? `, ${role}` : ""}${word ? `, ${word}` : ""}. ${node.kind === "dataset" ? "Show impact" : "Open in editor"}`}
        style={{ width: NODE_W, height: NODE_H }}
        className={`pointer-events-auto nodrag flex rounded-lg shadow-sm hover:border-accent hover:shadow-md items-stretch overflow-hidden text-left ${FRAME[state]}`}
      >
        <span
          aria-hidden
          className="w-1.5 shrink-0"
          style={{ background: state === "seed" ? "transparent" : stripe }}
        />
        <span className="flex min-w-0 flex-1 flex-col justify-center px-2">
          <span className="flex items-center gap-1 font-label text-xs font-semibold tracking-[0.06em] uppercase opacity-90">
            {tag}
            {role ? <span className="truncate font-normal normal-case">· {role}</span> : null}
          </span>
          <span className="flex items-center gap-1 truncate font-mono text-base font-semibold">
            {state === "hazard" ? (
              <TriangleAlert
                size={14}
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
