/**
 * CobaltAssist workbench shell: header, explorer, editor tabs, right-hand panels and the dependency map.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api/client";
import type {
  FileEntry,
  GraphData,
  GraphNode,
  Hazard,
  Health,
  ImpactResponse,
  Origin,
  RepoInfo,
  SymbolInfo,
} from "./api/types";
import { DataDictionary } from "./components/DataDictionary";
import { Editor, type EditorAction, type LineRange } from "./components/Editor";
import { ExplainPanel, type ExplainAsk } from "./components/ExplainPanel";
import { Explorer } from "./components/Explorer";
import { GraphView, type MapHighlight } from "./components/GraphView";
import { Header } from "./components/Header";
import { ImpactPanel, type ImpactSeed } from "./components/ImpactPanel";
import { EditorTabs, LoadError, MapDock, PanelTabs, type PanelTab } from "./components/Shell";
import type { Citation } from "./components/Markdown";
import { SymbolIndex } from "./symbols";

interface Reveal extends LineRange {
  file: string;
  nonce: number;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function App() {
  const [repo, setRepo] = useState<RepoInfo | null>(null);
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [health, setHealth] = useState<Health | null>(null);
  const [mapGraph, setMapGraph] = useState<GraphData | null>(null);
  const [symbols, setSymbols] = useState<SymbolIndex | null>(null);
  const [hazards, setHazards] = useState<Hazard[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [tabs, setTabs] = useState<string[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [contents, setContents] = useState<Record<string, string>>({});
  const [fileError, setFileError] = useState<string | null>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [selection, setSelection] = useState<LineRange | null>(null);

  const [tab, setTab] = useState<PanelTab>("explain");
  const [explainAsk, setExplainAsk] = useState<ExplainAsk | null>(null);
  const [impactSeed, setImpactSeed] = useState<ImpactSeed | null>(null);
  const [impact, setImpact] = useState<ImpactResponse | null>(null);
  const [highlightOn, setHighlightOn] = useState(true);
  const [symbol, setSymbol] = useState<{
    info: SymbolInfo | null;
    loading: boolean;
    error: string | null;
  }>({
    info: null,
    loading: false,
    error: null,
  });
  const [contrast, setContrast] = useState(false);
  const [mapOpen, setMapOpen] = useState(true);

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
      setLoadError(errText(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    document.documentElement.classList.toggle("contrast", contrast);
  }, [contrast]);

  const open = useCallback(
    async (path: string, line?: number, end?: number) => {
      setTabs((t) => (t.includes(path) ? t : [...t, path]));
      setCurrent(path);
      setSelection(null);
      setFileError(null);
      if (line) setReveal({ file: path, start: line, end: end ?? line, nonce: Date.now() });
      if (contents[path] === undefined) {
        try {
          const f = await api.file(path);
          setContents((c) => ({ ...c, [path]: f.content }));
        } catch (e) {
          setFileError(`Could not open ${path}: ${errText(e)}`);
        }
      }
    },
    [contents],
  );

  const jump = useCallback((o: Origin) => void open(o.file, o.line), [open]);
  const cite = useCallback((c: Citation) => void open(c.file, c.start, c.end), [open]);

  const closeTab = (path: string) => {
    setTabs((t) => {
      const next = t.filter((p) => p !== path);
      if (current === path) setCurrent(next.at(-1) ?? null);
      return next;
    });
  };

  const showSymbol = useCallback(
    (id: string) => {
      setTab("symbol");
      setSymbol({ info: null, loading: true, error: null });
      if (!symbols) return;
      symbols
        .load(id)
        .then((info) =>
          setSymbol({
            info: info ?? null,
            loading: false,
            error: info ? null : `No dictionary entry for ${id}`,
          }),
        )
        .catch((e: unknown) => setSymbol({ info: null, loading: false, error: errText(e) }));
    },
    [symbols],
  );

  const runImpact = (label: string, request: ImpactSeed["request"]) => {
    setTab("impact");
    setImpactSeed({ label, request, nonce: Date.now() });
  };

  const onEditorAction = (a: EditorAction) => {
    if (a.kind === "explain") {
      setTab("explain");
      setExplainAsk({
        request: { selection: { file: a.file, startLine: a.range.start, endLine: a.range.end } },
        nonce: Date.now(),
      });
    } else if (a.kind === "impact") {
      const lines = Array.from(
        { length: a.range.end - a.range.start + 1 },
        (_, i) => a.range.start + i,
      );
      runImpact(`${a.file.split("/").pop()}:${a.range.start}-${a.range.end}`, {
        file: a.file,
        lines,
      });
    } else showSymbol(a.id);
  };

  const onMapNode = (n: GraphNode) => {
    if (n.kind === "dataset") runImpact(n.label, { seeds: [n.id] });
    else if (n.origin) void open(n.origin.file, n.origin.line);
  };

  const currentSeedId = useMemo(() => {
    if (!current || !repo) return null;
    const p = repo.programs.find((x) => x.file === current);
    if (p) return `program:${p.id}`;
    const c = repo.copybooks.find((x) => x.file === current);
    return c ? `copybook:${c.name.toUpperCase()}` : null;
  }, [current, repo]);

  const fileHazards = useMemo(
    () => hazards.filter((h) => h.origin.file === current),
    [hazards, current],
  );
  const impactLines = useMemo(() => {
    if (!impact || !current) return [];
    const out = new Set<number>();
    for (const list of Object.values(impact.affected))
      for (const e of list ?? [])
        if (e.origin?.file === current && e.kind !== "program" && e.kind !== "copybook")
          out.add(e.origin.line);
    return [...out];
  }, [impact, current]);

  const highlight: MapHighlight | null = useMemo(() => {
    if (!impact || !highlightOn) return null;
    const affected = new Set<string>();
    for (const list of Object.values(impact.affected))
      for (const e of list ?? []) affected.add(e.id);
    return {
      affected,
      seeds: new Set(impact.seeds),
      hazards: new Set(impact.hazards.map((h) => `program:${h.program}`)),
    };
  }, [impact, highlightOn]);

  if (loadError) return <LoadError message={loadError} onRetry={() => void load()} />;

  const content = current ? contents[current] : undefined;

  return (
    <div className="flex h-full flex-col">
      <Header repo={repo} health={health} contrast={contrast} onContrast={setContrast} />
      <div className="flex min-h-0 flex-1">
        <aside className="w-60 shrink-0 border-r border-slate-700/70 bg-slate-900/60">
          {repo ? (
            <Explorer
              repo={repo}
              files={files}
              current={current}
              onOpen={(p, l) => void open(p, l)}
              onSymbol={showSymbol}
              onDataset={(name) => runImpact(name, { seeds: [`dataset:${name}`] })}
            />
          ) : (
            <p className="p-3 text-[13px] text-slate-400">Loading index…</p>
          )}
        </aside>
        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col">
            <EditorTabs tabs={tabs} current={current} onSelect={setCurrent} onClose={closeTab} />
            <div className="relative min-h-0 flex-1 bg-[#0f1520]">
              {fileError ? <p className="p-3 text-[13px] text-red-400">{fileError}</p> : null}
              {current && content !== undefined ? (
                <Editor
                  path={current}
                  content={content}
                  contrast={contrast}
                  hazards={fileHazards}
                  impactLines={impactLines}
                  reveal={reveal && reveal.file === current ? reveal : null}
                  symbols={symbols}
                  onSelection={setSelection}
                  onAction={onEditorAction}
                />
              ) : !fileError ? (
                <div className="flex h-full items-center justify-center text-[13px] text-slate-500">
                  {current
                    ? "Loading…"
                    : "Open a program or copybook from the explorer or the map."}
                </div>
              ) : null}
            </div>
          </div>
          <MapDock
            open={mapOpen}
            onToggle={() => setMapOpen((o) => !o)}
            highlighted={highlight !== null}
          >
            {mapGraph ? (
              <GraphView graph={mapGraph} highlight={highlight} onOpen={onMapNode} />
            ) : null}
          </MapDock>
        </main>
        <section className="flex w-[420px] shrink-0 flex-col border-l border-slate-700/70 bg-slate-900/60">
          <PanelTabs tab={tab} onTab={setTab} />
          <div className="min-h-0 flex-1">
            <div className={tab === "explain" ? "h-full" : "hidden"}>
              <ExplainPanel
                aiConfigured={health ? health.ai : null}
                currentFile={current}
                selection={selection}
                pending={explainAsk}
                onCite={cite}
                onDone={() => undefined}
              />
            </div>
            <div className={tab === "impact" ? "h-full" : "hidden"}>
              <ImpactPanel
                currentFile={current}
                currentSeedId={currentSeedId}
                selection={selection}
                pending={impactSeed}
                highlightOn={highlightOn}
                onHighlightOn={setHighlightOn}
                onResult={setImpact}
                onJump={jump}
              />
            </div>
            <div className={tab === "symbol" ? "h-full" : "hidden"}>
              <DataDictionary
                info={symbol.info}
                loading={symbol.loading}
                error={symbol.error}
                onJump={jump}
                onImpact={(id, label) => runImpact(label, { seeds: [id] })}
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
