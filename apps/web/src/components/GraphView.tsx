/**
 * Dependency map (programs, copybooks, datasets) laid out with dagre. An impact result marks the seed,
 * affected nodes and hazards, and mutes the rest; edges on the impact paths are drawn heavier and in colour.
 * Edge labels appear on hover. Nothing animates.
 */
import dagre from "@dagrejs/dagre";
import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  type ReactFlowInstance,
  type Edge,
} from "@xyflow/react";
import { useEffect, useRef, useMemo, useState } from "react";
import type { GraphData, GraphNode } from "../api/types";
import { PALETTE, type Theme } from "../theme/palette";
import { edgeColour, MapLegend } from "./map/MapLegend";
import { MapNode, NODE_H, NODE_W, type MapFlowNode, type MapState } from "./map/MapNode";

export interface MapHighlight {
  affected: Set<string>;
  seeds: Set<string>;
  hazards: Set<string>;
}

interface Props {
  graph: GraphData;
  highlight: MapHighlight | null;
  theme: Theme;
  onOpen: (node: GraphNode) => void;
}

const TAG: Record<string, string> = { program: "PGM", copybook: "CPY", dataset: "DS" };
const nodeTypes = { item: MapNode };

export function GraphView({ graph, highlight, theme, onOpen }: Props) {
  const [hover, setHover] = useState<string | null>(null);
  const p = PALETTE[theme];
  const viewport = useRef<HTMLDivElement>(null);
  const [flow, setFlow] = useState<ReactFlowInstance<MapFlowNode, Edge> | null>(null);
  useEffect(() => {
    if (!viewport.current || !flow) return;
    let timer: number | undefined;
    const observer = new ResizeObserver(([entry]) => {
      window.clearTimeout(timer);
      if (entry?.contentRect.width && entry.contentRect.height)
        timer = window.setTimeout(() => void flow.fitView({ padding: 0.13, maxZoom: 1.5 }), 90);
    });
    observer.observe(viewport.current);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [flow]);

  const layout = useMemo(() => {
    const g = new dagre.graphlib.Graph();
    g.setGraph({ rankdir: "LR", nodesep: 15, ranksep: 38 });
    g.setDefaultEdgeLabel(() => ({}));
    for (const n of graph.nodes) g.setNode(n.id, { width: NODE_W, height: NODE_H });
    for (const e of graph.edges) g.setEdge(e.from, e.to);
    dagre.layout(g);
    return new Map(graph.nodes.map((n) => [n.id, g.node(n.id)]));
  }, [graph]);

  const nodes = useMemo<MapFlowNode[]>(
    () =>
      graph.nodes.map((n) => {
        const pos = layout.get(n.id);
        const seed = highlight?.seeds.has(n.id) ?? false;
        const hazard = highlight?.hazards.has(n.id) ?? false;
        const affected = highlight?.affected.has(n.id) ?? false;
        const state: MapState = !highlight
          ? "normal"
          : seed
            ? "seed"
            : hazard
              ? "hazard"
              : affected
                ? "affected"
                : "muted";
        const stripe =
          n.kind === "program"
            ? p.program
            : n.kind === "copybook"
              ? p.copybook
              : n.kind === "dataset"
                ? p.dataset
                : p.ruleStrong;
        return {
          id: n.id,
          type: "item" as const,
          position: { x: (pos?.x ?? 0) - NODE_W / 2, y: (pos?.y ?? 0) - NODE_H / 2 },
          data: { node: n, tag: TAG[n.kind] ?? n.kind.toUpperCase(), stripe, state, onOpen },
          draggable: false,
          connectable: false,
          selectable: false,
        };
      }),
    [graph, layout, highlight, p, onOpen],
  );

  const edges = useMemo<Edge[]>(
    () =>
      graph.edges.map((e, i) => {
        const id = `${e.from}->${e.to}:${e.kind}:${i}`;
        const colour = edgeColour(e.kind, p);
        const on = highlight ? highlight.affected.has(e.to) || highlight.seeds.has(e.to) : true;
        const showLabel = hover === id;
        return {
          id,
          source: e.from,
          target: e.to,
          ...(showLabel ? { label: e.kind.replace("_", " ").toLowerCase() } : {}),
          labelStyle: { fill: p.ink, fontSize: 12, fontFamily: "var(--font-sans)" },
          labelBgStyle: { fill: p.surface },
          labelBgPadding: [4, 2] as [number, number],
          style: {
            stroke: on ? colour : p.rule,
            strokeWidth: showLabel || (highlight && on) ? 2.8 : 1.7,
          },
          markerEnd: { type: MarkerType.ArrowClosed, color: on ? colour : p.rule },
          focusable: false,
        };
      }),
    [graph, highlight, hover, p],
  );

  return (
    <div className="flex h-full flex-col">
      <MapLegend palette={p} impact={highlight !== null} />
      <div ref={viewport} className="min-h-0 flex-1 px-2 pb-1">
        <ReactFlow
          onInit={setFlow}
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.13, maxZoom: 1.5 }}
          minZoom={0.3}
          proOptions={{ hideAttribution: true }}
          nodesConnectable={false}
          nodesDraggable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          onEdgeMouseEnter={(_, e) => setHover(e.id)}
          onEdgeMouseLeave={() => setHover(null)}
          aria-label="Dependency map"
        >
          <Background gap={18} size={1} color={p.rule} />
          <Controls showInteractive={false} position="bottom-right" />
        </ReactFlow>
      </div>
    </div>
  );
}
