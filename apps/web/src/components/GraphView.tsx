/**
 * Dependency map (programs, copybooks, datasets) laid out with dagre. Impact results highlight the
 * affected nodes and dim the rest; programs with high hazards get a red outline. Click a node to open it.
 */
import dagre from "@dagrejs/dagre";
import { Background, Controls, MarkerType, ReactFlow, type Edge, type Node } from "@xyflow/react";
import { useMemo } from "react";
import type { GraphData, GraphNode } from "../api/types";

export interface MapHighlight {
  affected: Set<string>;
  seeds: Set<string>;
  hazards: Set<string>;
}

interface Props {
  graph: GraphData;
  highlight: MapHighlight | null;
  onOpen: (node: GraphNode) => void;
}

const W = 150;
const H = 44;

const STYLE: Record<string, { bg: string; border: string; tag: string }> = {
  program: { bg: "#13263f", border: "#3b82f6", tag: "PROGRAM" },
  copybook: { bg: "#2a1f3d", border: "#a855f7", tag: "COPYBOOK" },
  dataset: { bg: "#13302a", border: "#10b981", tag: "DATASET" },
};

const EDGE_COLOR: Record<string, string> = {
  INCLUDES: "#a855f7",
  CALLS: "#3b82f6",
  READS_FILE: "#10b981",
  WRITES_FILE: "#f59e0b",
};

export function GraphView({ graph, highlight, onOpen }: Props) {
  const { nodes, edges } = useMemo(() => {
    const g = new dagre.graphlib.Graph();
    g.setGraph({ rankdir: "LR", nodesep: 24, ranksep: 70 });
    g.setDefaultEdgeLabel(() => ({}));
    for (const n of graph.nodes) g.setNode(n.id, { width: W, height: H });
    for (const e of graph.edges) g.setEdge(e.from, e.to);
    dagre.layout(g);
    const nodes: Node[] = graph.nodes.map((n) => {
      const p = g.node(n.id);
      const s = STYLE[n.kind] ?? { bg: "#1e293b", border: "#64748b", tag: n.kind.toUpperCase() };
      const affected = highlight?.affected.has(n.id) ?? false;
      const seed = highlight?.seeds.has(n.id) ?? false;
      const hazard = highlight?.hazards.has(n.id) ?? false;
      const dim = highlight !== null && !affected && !seed;
      const role = typeof n.meta?.role === "string" ? n.meta.role : "";
      return {
        id: n.id,
        position: { x: (p?.x ?? 0) - W / 2, y: (p?.y ?? 0) - H / 2 },
        data: {
          label: (
            <div className="leading-tight">
              <div className="text-[9px] tracking-wider opacity-70">
                {s.tag}
                {role ? ` · ${role}` : ""}
                {hazard ? " · ⚠ HAZARD" : ""}
              </div>
              <div className="font-mono text-[12px] font-semibold">{n.label}</div>
            </div>
          ),
          node: n,
        },
        style: {
          width: W,
          height: H,
          padding: "4px 8px",
          background: s.bg,
          color: "#e2e8f0",
          border: `${hazard ? 3 : seed ? 3 : 1.5}px solid ${hazard ? "#ef4444" : seed ? "#facc15" : affected ? "#38bdf8" : s.border}`,
          borderRadius: 8,
          opacity: dim ? 0.3 : 1,
          boxShadow: affected || seed ? "0 0 12px rgba(56,189,248,0.45)" : "none",
          cursor: n.origin ? "pointer" : "default",
        },
        sourcePosition: "right" as Node["sourcePosition"],
        targetPosition: "left" as Node["targetPosition"],
        draggable: true,
        connectable: false,
      };
    });
    const edges: Edge[] = graph.edges.map((e, i) => {
      const color = EDGE_COLOR[e.kind] ?? "#64748b";
      const on = highlight ? highlight.affected.has(e.to) || highlight.seeds.has(e.to) : true;
      return {
        id: `${e.from}->${e.to}:${e.kind}:${i}`,
        source: e.from,
        target: e.to,
        label: e.kind.replace("_", " ").toLowerCase(),
        labelStyle: { fill: "#94a3b8", fontSize: 9 },
        labelBgStyle: { fill: "#0b111b" },
        style: { stroke: color, strokeWidth: on && highlight ? 2.2 : 1.2, opacity: on ? 1 : 0.25 },
        markerEnd: { type: MarkerType.ArrowClosed, color },
        animated: Boolean(highlight && on),
      };
    });
    return { nodes, edges };
  }, [graph, highlight]);

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      fitView
      fitViewOptions={{ padding: 0.15 }}
      minZoom={0.3}
      proOptions={{ hideAttribution: true }}
      nodesConnectable={false}
      onNodeClick={(_, n) => onOpen((n.data as { node: GraphNode }).node)}
    >
      <Background gap={18} color="#1e293b" />
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}
