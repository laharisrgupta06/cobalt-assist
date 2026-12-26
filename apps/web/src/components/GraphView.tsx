/**
 * Dependency map (programs, copybooks, datasets) laid out with dagre. An impact result marks the selection,
 * direct (solid outline and edges) and indirect (dashed) dependencies and hazards, and mutes the rest.
 * Programs carry the analyser's hazard counts. The toolbar filters node kinds, can hide everything the
 * impact does not reach, and switches to a large-text projector mode. Click a node for its details and the
 * "why affected" path; double-click opens the source. Edge labels appear on hover. Nothing animates.
 */
import dagre from "@dagrejs/dagre";
import { Background, Controls, ReactFlow, type ReactFlowInstance, type Edge } from "@xyflow/react";
import { useEffect, useRef, useMemo, useState, type ReactNode } from "react";
import type { GraphData, GraphNode, Hazard, LabelledStep, Origin } from "../api/types";
import { PALETTE, type Theme } from "../theme/palette";
import {
  cardPlace,
  hazardCounts,
  MAP_KINDS,
  visibleGraph,
  type CardPlace,
  type MapKind,
} from "./map/graphModel";
import { MapDetails } from "./map/MapDetails";
import { mapEdges } from "./map/mapEdges";
import { MapLegend } from "./map/MapLegend";
import {
  LARGE_H,
  LARGE_W,
  MapNode,
  NODE_H,
  NODE_W,
  type MapFlowNode,
  type MapState,
} from "./map/MapNode";
import { MapToolbar } from "./map/MapToolbar";
import { useRefit } from "./map/useRefit";

export interface MapHighlight {
  affected: Set<string>;
  seeds: Set<string>;
  hazards: Set<string>;
  /** The analyser's path from the selection to each affected item. */
  why?: Map<string, LabelledStep[]>;
  /** Affected items reached without passing through another map item. */
  direct?: Set<string>;
}

interface Props {
  graph: GraphData;
  highlight: MapHighlight | null;
  theme: Theme;
  onOpen: (node: GraphNode) => void;
  /** All hazards from the analyser (badges and the details card). */
  hazards?: readonly Hazard[];
  /** Start an impact analysis from a node. */
  onImpact?: (node: GraphNode) => void;
  onJump?: (o: Origin) => void;
  /** Extra controls at the right of the toolbar (field tracer). */
  extra?: ReactNode;
  /** Shown under the map (field lineage). */
  below?: ReactNode;
  /** The app's large-text preference; the toolbar can still switch the map on its own. */
  largeText?: boolean;
}

const TAG: Record<string, string> = { program: "PGM", copybook: "CPY", dataset: "DS" };
const nodeTypes = { item: MapNode };
/** The whole map in view, clear of the zoom buttons at the right. */
const FIT = {
  padding: { top: "16px", bottom: "16px", left: "16px", right: "64px" },
  maxZoom: 1.5,
} as const;

export function GraphView({ graph, highlight, theme, onOpen, ...p }: Props) {
  const [hover, setHover] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [place, setPlace] = useState<CardPlace | null>(null);
  const [kinds, setKinds] = useState<Set<MapKind>>(() => new Set(MAP_KINDS));
  const [onlyAffected, setOnlyAffected] = useState(false);
  const [large, setLarge] = useState(p.largeText ?? false);
  useEffect(() => setLarge(p.largeText ?? false), [p.largeText]);
  const pal = PALETTE[theme];
  const viewport = useRef<HTMLDivElement>(null);
  const [flow, setFlow] = useState<ReactFlowInstance<MapFlowNode, Edge> | null>(null);
  const w = large ? LARGE_W : NODE_W;
  const h = large ? LARGE_H : NODE_H;

  const shown = useMemo(() => {
    const only =
      onlyAffected && highlight ? new Set([...highlight.seeds, ...highlight.affected]) : null;
    return visibleGraph(graph, kinds, only);
  }, [graph, kinds, onlyAffected, highlight]);
  const counts = useMemo(() => {
    const c = { program: 0, copybook: 0, dataset: 0 } as Record<MapKind, number>;
    for (const n of graph.nodes) if (n.kind in c) c[n.kind as MapKind] += 1;
    return c;
  }, [graph]);
  const hz = useMemo(() => hazardCounts(p.hazards ?? []), [p.hazards]);

  // A new impact (or none) changes every node's state: start without a stale details card.
  const seedKey = highlight ? [...highlight.seeds].join("|") : "";
  useEffect(() => setSelected(null), [seedKey]);
  const refit = useRef<() => void>(() => {});
  // Large text keeps a readable zoom (at least 100%) and centres the impacted part; pan for the rest.
  const focusIds = highlight
    ? [...highlight.seeds, ...highlight.affected].filter((id) =>
        shown.nodes.some((n) => n.id === id),
      )
    : [];
  refit.current = () =>
    void flow?.fitView(
      large
        ? {
            padding: 0.08,
            minZoom: 1,
            maxZoom: 2,
            ...(focusIds.length ? { nodes: focusIds.map((id) => ({ id })) } : {}),
          }
        : FIT,
    );
  useRefit(viewport, flow !== null, refit);
  useEffect(() => {
    const t = window.setTimeout(() => refit.current(), 30);
    return () => window.clearTimeout(t);
  }, [shown, large]);

  const layout = useMemo(() => {
    const g = new dagre.graphlib.Graph();
    g.setGraph({ rankdir: "LR", nodesep: large ? 24 : 15, ranksep: large ? 56 : 38 });
    g.setDefaultEdgeLabel(() => ({}));
    for (const n of shown.nodes) g.setNode(n.id, { width: w, height: h });
    for (const e of shown.edges) g.setEdge(e.from, e.to);
    dagre.layout(g);
    return new Map(shown.nodes.map((n) => [n.id, g.node(n.id)]));
  }, [shown, w, h, large]);

  const select = useRef<(id: string) => void>(() => {});
  select.current = (id) => {
    const at = layout.get(id);
    const box = viewport.current?.getBoundingClientRect();
    if (at && box && flow) {
      const { x, y, zoom } = flow.getViewport();
      const [bw, bh] = [w * zoom, h * zoom];
      setPlace(
        cardPlace(
          { x: at.x * zoom + x - bw / 2, y: at.y * zoom + y - bh / 2, w: bw, h: bh },
          { w: box.width, h: box.height },
        ),
      );
    }
    setSelected((s) => (s === id ? null : id));
  };

  const nodes = useMemo<MapFlowNode[]>(
    () =>
      shown.nodes.map((n) => {
        const pos = layout.get(n.id);
        const indirect = highlight?.direct ? !highlight.direct.has(n.id) : false;
        const state: MapState = !highlight
          ? "normal"
          : highlight.seeds.has(n.id)
            ? "seed"
            : highlight.hazards.has(n.id) && highlight.affected.has(n.id)
              ? "hazard"
              : highlight.affected.has(n.id)
                ? indirect
                  ? "indirect"
                  : "direct"
                : "muted";
        const stripe =
          n.kind === "program"
            ? pal.program
            : n.kind === "copybook"
              ? pal.copybook
              : n.kind === "dataset"
                ? pal.dataset
                : pal.ruleStrong;
        const counts = hz.get(n.id);
        return {
          id: n.id,
          type: "item" as const,
          position: { x: (pos?.x ?? 0) - w / 2, y: (pos?.y ?? 0) - h / 2 },
          // Without a size the map hides a node until it is measured, and new node objects lose theirs.
          measured: { width: w, height: h },
          data: {
            node: n,
            tag: TAG[n.kind] ?? n.kind.toUpperCase(),
            stripe,
            state,
            ...(state === "hazard"
              ? { link: indirect ? ("indirect" as const) : ("direct" as const) }
              : {}),
            ...(counts ? { hazards: counts } : {}),
            large,
            selected: selected === n.id,
            onSelect: (x: GraphNode) => select.current(x.id),
            onOpen,
          },
          draggable: false,
          connectable: false,
          selectable: false,
        };
      }),
    [shown, layout, highlight, pal, onOpen, hz, large, selected, w, h],
  );

  const edges = useMemo(
    () => mapEdges(shown.edges, { highlight, hover, palette: pal, large }),
    [shown, highlight, hover, pal, large],
  );

  const sel = selected ? graph.nodes.find((n) => n.id === selected) : undefined;
  const jump = (o: Origin) => (p.onJump ? p.onJump(o) : sel && onOpen({ ...sel, origin: o }));

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <MapToolbar
        kinds={kinds}
        onKind={(k) =>
          setKinds((s) => {
            const n = new Set(s);
            if (n.has(k)) n.delete(k);
            else n.add(k);
            return n;
          })
        }
        counts={counts}
        impact={highlight !== null}
        onlyAffected={onlyAffected}
        onOnlyAffected={setOnlyAffected}
        large={large}
        onLarge={setLarge}
        extra={p.extra}
      />
      <MapLegend palette={pal} impact={highlight !== null} />
      <div ref={viewport} className="relative min-h-36 flex-1 px-2 pb-1">
        {shown.nodes.length === 0 ? (
          <p className="absolute inset-0 flex items-center justify-center text-sm text-ink-3">
            Nothing to show with these filters.
          </p>
        ) : null}
        <ReactFlow
          onInit={setFlow}
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={FIT}
          minZoom={0.3}
          maxZoom={2.5}
          proOptions={{ hideAttribution: true }}
          nodesConnectable={false}
          nodesDraggable={false}
          zoomOnDoubleClick={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          onEdgeMouseEnter={(_, e) => setHover(e.id)}
          onEdgeMouseLeave={() => setHover(null)}
          onPaneClick={() => setSelected(null)}
          // Lines without a click handler ignore the pointer, so their hover labels would never show.
          onEdgeClick={() => setSelected(null)}
          aria-label="Dependency map"
        >
          <Background gap={18} size={1} color={pal.rule} />
          <Controls showInteractive={false} position="bottom-right" />
        </ReactFlow>
        {sel ? (
          <MapDetails
            node={sel}
            tag={TAG[sel.kind] ?? sel.kind.toUpperCase()}
            highlight={highlight}
            hazards={p.hazards ?? []}
            large={large}
            place={place}
            onOpen={onOpen}
            onJump={jump}
            {...(p.onImpact ? { onImpact: p.onImpact } : {})}
            onClose={() => setSelected(null)}
          />
        ) : null}
      </div>
      {p.below}
    </div>
  );
}
