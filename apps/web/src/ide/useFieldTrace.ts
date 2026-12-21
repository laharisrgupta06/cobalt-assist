/**
 * Field tracer for the dependency graph: search a data item, then fetch where its value comes from and
 * where it goes (POST /lineage reverse and forward). Deterministic analysis only; no AI call.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import type { SearchHit } from "../api/types";
import { v1, type AiStatus, type FieldImpact } from "../api/v1";

export interface TraceState {
  hit: SearchHit;
  /** Unprefixed qualified id, as POST /lineage expects. */
  id: string;
  upstream?: FieldImpact;
  downstream?: FieldImpact;
  error?: string;
}

/** `data:PAYROLL::PAY-REC.PAY-NET-MON` → `PAYROLL::PAY-REC.PAY-NET-MON`. */
export const lineageId = (graphId: string): string => graphId.replace(/^data:/, "");

export function useFieldTrace(status: AiStatus | null) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [trace, setTrace] = useState<TraceState | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) {
      setHits([]);
      return;
    }
    const n = ++seq.current;
    const t = window.setTimeout(() => {
      api
        .search(text, 20)
        .then((r) => n === seq.current && setHits(r.filter((h) => h.kind === "data").slice(0, 8)))
        .catch(() => n === seq.current && setHits([]));
    }, 150);
    return () => window.clearTimeout(t);
  }, [query]);

  const start = useCallback(
    async (hit: SearchHit) => {
      const id = lineageId(hit.id);
      setQuery("");
      setHits([]);
      setTrace({ hit, id });
      if (!status) {
        setTrace({
          hit,
          id,
          error: "The AI service status is not loaded, so lineage is unavailable.",
        });
        return;
      }
      try {
        const [upstream, downstream] = await Promise.all([
          v1.lineage(status.workspaceId, status.revision, { ids: [id], direction: "reverse" }),
          v1.lineage(status.workspaceId, status.revision, { ids: [id], direction: "forward" }),
        ]);
        setTrace((t) => (t?.id === id ? { hit, id, upstream, downstream } : t));
      } catch (e) {
        setTrace((t) =>
          t?.id === id ? { hit, id, error: e instanceof Error ? e.message : String(e) } : t,
        );
      }
    },
    [status],
  );

  return { query, setQuery, hits, trace, start, clear: () => setTrace(null) };
}
