/**
 * The IDE's graph tab: the dependency map with hazard badges and impact highlighting, plus the field
 * tracer (search a data item → impact on the map and its lineage underneath).
 */
import type { GraphData, GraphNode, Hazard, SearchHit } from "../../api/types";
import type { useFieldTrace } from "../../ide/useFieldTrace";
import type { Theme } from "../../theme/palette";
import { Pending } from "../../ui/Feedback";
import { GraphView, type MapHighlight } from "../GraphView";
import { FieldTracePanel, FieldTraceSearch } from "./FieldTrace";

interface Props {
  graph: GraphData | null;
  highlight: MapHighlight | null;
  hazards: Hazard[];
  theme: Theme;
  largeText: boolean;
  /** Held by the IDE, so a trace survives opening a file and coming back. */
  trace: ReturnType<typeof useFieldTrace>;
  onNode: (n: GraphNode) => void;
  onImpact: (label: string, seeds: string[]) => void;
  onOpen: (file: string, line: number) => void;
}

export function IdeGraph(p: Props) {
  const F = p.trace;
  if (!p.graph)
    return (
      <div className="p-4">
        <Pending lines={6} label="Loading the graph" />
      </div>
    );
  const pick = (h: SearchHit) => {
    p.onImpact(h.label, [h.id]);
    void F.start(h);
  };
  return (
    <GraphView
      graph={p.graph}
      highlight={p.highlight}
      theme={p.theme}
      largeText={p.largeText}
      hazards={p.hazards}
      onOpen={p.onNode}
      onImpact={(n) => p.onImpact(n.label, [n.id])}
      onJump={(o) => p.onOpen(o.file, o.line)}
      extra={<FieldTraceSearch query={F.query} onQuery={F.setQuery} hits={F.hits} onPick={pick} />}
      below={
        F.trace ? (
          <FieldTracePanel trace={F.trace} theme={p.theme} onOpen={p.onOpen} onClose={F.clear} />
        ) : null
      }
    />
  );
}
