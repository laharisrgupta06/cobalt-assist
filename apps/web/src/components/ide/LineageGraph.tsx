/**
 * Field lineage graph (React Flow + dagre) from POST /lineage results: data items as nodes, parsed
 * statements as edges, one discovery path per field. Edges keep the server's source → target orientation. Conservative edges (storage
 * overlays, control conditions) are dashed. Positions are computed here; every node and edge comes from
 * the server. Click a node to open its declaration, an edge to open its statement.
 */
import dagre from "@dagrejs/dagre";
import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  type Edge,
  type Node,
  type ReactFlowInstance,
} from "@xyflow/react";
import { useMemo, useRef, useState } from "react";
import type { FieldImpact } from "../../api/v1";
import { PALETTE, type Theme } from "../../theme/palette";
import { useRefit } from "../map/useRefit";

type Origin = { file: string; line: number };
interface Props {
  impacts: FieldImpact[];
  /** The field being inspected. */
  focus: string;
  theme: Theme;
  onOpen: (o: Origin) => void;
}

const W = 168,
  H = 40,
  MAX = 90;
const FIT = {
  padding: { top: "16px", bottom: "16px", left: "16px", right: "56px" },
  maxZoom: 1.4,
} as const;

export function LineageGraph({ impacts, focus, theme, onOpen }: Props) {
  const p = PALETTE[theme];
  const box = useRef<HTMLDivElement>(null);
  const [flow, setFlow] = useState<ReactFlowInstance<Node, Edge> | null>(null);
  const refit = useRef<() => void>(() => {});
  refit.current = () => void flow?.fitView(FIT);
  useRefit(box, flow !== null, refit);
  const { nodes, edges, clipped } = useMemo(() => {
    const byId = new Map<string, FieldImpact["nodes"][number]>();
    const outputs = new Map<string, string>();
    for (const i of impacts) {
      for (const n of i.nodes) byId.set(n.id, n);
      for (const o of i.outputs) outputs.set(o.id, `${o.dataset}.${o.field}`);
    }
    const keep = new Set([...byId.keys()].slice(0, MAX));
    keep.add(focus);
    // Only the discovery tree (`via`: one edge per reached field) is drawn, so each field shows the one
    // path the server used to reach it; other paths and cycles stay in the evidence lists.
    const seen = new Map<string, FieldImpact["edges"][number]>();
    for (const i of impacts) {
      const tree = new Set(Object.values(i.via));
      for (const e of i.edges)
        if (tree.has(e.id) && e.source !== e.target && keep.has(e.source) && keep.has(e.target))
          seen.set(`${e.source}>${e.target}>${e.operation}>${e.origin.line}`, e);
    }
    const g = new dagre.graphlib.Graph();
    g.setGraph({ rankdir: "LR", nodesep: 14, ranksep: 46 });
    g.setDefaultEdgeLabel(() => ({}));
    for (const id of keep) g.setNode(id, { width: W, height: H });
    for (const e of seen.values()) g.setEdge(e.source, e.target);
    dagre.layout(g);
    const nodes: Node[] = [...keep].flatMap((id) => {
      const n = byId.get(id);
      const pos = g.node(id);
      if (!n || !pos) return [];
      const out = outputs.get(id);
      const isFocus = id === focus;
      return [
        {
          id,
          position: { x: pos.x - W / 2, y: pos.y - H / 2 },
          // Without a size the map hides a node until it is measured.
          measured: { width: W, height: H },
          data: {
            label: (
              <div className="leading-tight" title={`${id}\n${n.origin.file}:${n.origin.line}`}>
                <div className="truncate font-mono text-[11px] font-semibold">{n.name}</div>
                <div className="truncate text-[10px] opacity-70">
                  {out ? `→ ${out}` : n.program}
                </div>
              </div>
            ),
            origin: n.origin,
          },
          style: {
            width: W,
            height: H,
            padding: "3px 6px",
            borderRadius: 2,
            fontSize: 11,
            textAlign: "left",
            background: isFocus ? p.accentTint : p.surface,
            color: p.ink,
            border: `1px solid ${isFocus ? p.accent : out ? p.ok : p.ruleStrong}`,
          },
          sourcePosition: "right" as Node["sourcePosition"],
          targetPosition: "left" as Node["targetPosition"],
        },
      ];
    });
    const edges: Edge[] = [...seen.values()].map((e, i) => ({
      id: `l${i}`,
      source: e.source,
      target: e.target,
      label: e.operation,
      data: { origin: e.origin, statement: e.statement },
      labelStyle: { fontSize: 9, fill: p.ink2 },
      labelBgStyle: { fill: p.surface },
      style: {
        stroke: e.quality === "conservative" ? p.warn : p.ink3,
        strokeDasharray: e.quality === "conservative" || e.condition ? "4 3" : undefined,
      },
      markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12 },
    }));
    return { nodes, edges, clipped: byId.size > MAX };
  }, [impacts, focus, p]);

  return (
    <div ref={box} className="relative h-full w-full overflow-hidden">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        fitView
        fitViewOptions={FIT}
        onInit={setFlow}
        nodesDraggable={false}
        nodesConnectable={false}
        proOptions={{ hideAttribution: true }}
        onNodeClick={(_, n) => onOpen((n.data as { origin: Origin }).origin)}
        onEdgeClick={(_, e) => onOpen((e.data as { origin: Origin }).origin)}
      >
        <Background gap={20} size={1} color={p.rule} />
        <Controls showInteractive={false} position="bottom-right" />
      </ReactFlow>
      {clipped ? (
        <p className="absolute top-1 left-2 text-[11px] text-warn">
          Showing the first {MAX} fields.
        </p>
      ) : null}
    </div>
  );
}
