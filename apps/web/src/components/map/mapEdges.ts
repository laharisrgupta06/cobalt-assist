/** The map's edges as React Flow draws them: colour by kind, weight and dashes by impact, a label on hover. */
import { MarkerType, type Edge } from "@xyflow/react";
import type { GraphEdge } from "../../api/types";
import type { Palette } from "../../theme/palette";
import type { MapHighlight } from "../GraphView";
import { edgeLink } from "./graphModel";
import { edgeColour } from "./MapLegend";

interface Look {
  highlight: MapHighlight | null;
  /** Id of the edge under the pointer. */
  hover: string | null;
  palette: Palette;
  large: boolean;
}

export function mapEdges(list: readonly GraphEdge[], look: Look): Edge[] {
  const { highlight, hover, palette: pal, large } = look;
  return list.map((e, i) => {
    const id = `${e.from}->${e.to}:${e.kind}:${i}`;
    const colour = edgeColour(e.kind, pal);
    const link = edgeLink(e.from, e.to, highlight);
    const on = !highlight || link !== "off";
    const showLabel = hover === id;
    return {
      id,
      source: e.from,
      target: e.to,
      // Above the boxes while hovered, so they do not cover the label.
      ...(showLabel ? { label: e.kind.replace("_", " ").toLowerCase(), zIndex: 1000 } : {}),
      labelStyle: { fill: pal.ink, fontSize: large ? 16 : 12, fontFamily: "var(--font-sans)" },
      labelBgStyle: { fill: pal.surface },
      labelBgPadding: [4, 2] as [number, number],
      style: {
        stroke: on ? colour : pal.rule,
        strokeWidth: (showLabel || (highlight && on) ? 2.8 : 1.7) * (large ? 1.4 : 1),
        ...(link === "indirect" ? { strokeDasharray: "6 4" } : {}),
      },
      markerEnd: { type: MarkerType.ArrowClosed, color: on ? colour : pal.rule },
      focusable: false,
    };
  });
}
