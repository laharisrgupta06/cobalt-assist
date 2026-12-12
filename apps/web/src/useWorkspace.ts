/**
 * Loads the analysed repository once: summary, files, the program-level map, the full graph for symbol
 * lookup, hazards and server health.
 */
import { useCallback, useEffect, useState } from "react";
import { api } from "./api/client";
import type { FileEntry, GraphData, Hazard, Health, RepoInfo } from "./api/types";
import { SymbolIndex } from "./symbols";

export function useWorkspace() {
  const [repo, setRepo] = useState<RepoInfo | null>(null);
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [health, setHealth] = useState<Health | null>(null);
  const [mapGraph, setMapGraph] = useState<GraphData | null>(null);
  const [symbols, setSymbols] = useState<SymbolIndex | null>(null);
  const [hazards, setHazards] = useState<Hazard[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const [r, f, g, all, hz] = await Promise.all([
        api.repo(),
        api.files(),
        api.graph("program"),
        api.graph("all"),
        api.hazards(),
      ]);
      setRepo(r);
      setFiles(f);
      setMapGraph(g);
      setSymbols(new SymbolIndex(all, r));
      setHazards(hz);
      api.health().then(setHealth, () => setHealth(null));
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { repo, files, health, mapGraph, symbols, hazards, loadError, reload: load };
}
