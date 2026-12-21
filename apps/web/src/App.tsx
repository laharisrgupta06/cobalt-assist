import { Change } from "./components/Change";
import type { LlmMeta } from "@cobalt/server";
/**
 * CobaltAssist workbench: app bar, explorer, editor with the dependency map docked below, the Explain /
 * Impact / Data dictionary panel and the status bar. Side panes resize and collapse; below 1280px they
 * become overlays (focus moves in, Tab stays inside, Escape closes) so nothing overflows.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GraphNode, ImpactResponse, Origin } from "./api/types";
import { Editor, type EditorAction } from "./components/Editor";
import { SUGGESTIONS, type ExplainAsk } from "./components/ExplainPanel";
import { Explorer } from "./components/Explorer";
import { GraphView } from "./components/GraphView";
import { Header } from "./components/Header";
import type { ImpactSeed } from "./components/ImpactPanel";
import type { Citation } from "./components/Markdown";
import { EditorStart, EditorTabs, LoadError, MapDock } from "./components/Shell";
import { SidePanel, type PanelTab } from "./components/SidePanel";
import { StatusBar, type Cursor } from "./components/StatusBar";
import { hazardsIn, impactLines, isCobolFile, mapHighlight, seedIdFor } from "./impactView";
import { useDisplayPrefs } from "./theme/prefs";
import { Button } from "./ui/Button";
import { ErrorNote } from "./ui/ErrorNote";
import { Pending } from "./ui/Feedback";
import { Splitter } from "./ui/Splitter";
import { useOverlayFocus } from "./ui/useOverlayFocus";
import { useDictionary } from "./useDictionary";
import { useFiles } from "./useFiles";
import { EXPLORER_BOUNDS, MAP_BOUNDS, PANEL_BOUNDS, useLayout } from "./useLayout";
import { useWorkspace } from "./useWorkspace";

const OVERLAY = "absolute inset-y-0 z-30 flex flex-col border-ink bg-surface";

export function App() {
  const { prefs, theme, update } = useDisplayPrefs();
  const L = useLayout();
  const [changing, setChanging] = useState(false);
  const [lastAI, setLastAI] = useState<LlmMeta>();
  const { repo, files, health, mapGraph, symbols, hazards, loadError, reload } = useWorkspace();
  const F = useFiles(() => {
    L.dismissExplorer();
    setChanging(false);
  });
  const { current, open } = F;
  const [cursor, setCursor] = useState<Cursor | null>(null);

  const [tab, setTab] = useState<PanelTab>("explain");
  const [explainAsk, setExplainAsk] = useState<ExplainAsk | null>(null);
  const [impactSeed, setImpactSeed] = useState<ImpactSeed | null>(null);
  const [impact, setImpact] = useState<ImpactResponse | null>(null);
  const [preparedAt, setPreparedAt] = useState<Date | null>(null);
  const [highlightOn, setHighlightOn] = useState(true);

  const explorerRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  useOverlayFocus(explorerRef, L.narrow && L.explorerOpen, L.dismissExplorer);
  useOverlayFocus(panelRef, L.narrow && L.panelOpen, L.dismissPanel);
  useEffect(() => setCursor(null), [current]);
  const dict = useDictionary(symbols, open, () => showPanel("symbol"));
  const showSymbol = dict.show;

  const showPanel = (t: PanelTab) => {
    setTab(t);
    L.openPanel();
  };

  const jump = useCallback((o: Origin) => void open(o.file, o.line), [open]);
  const cite = useCallback((c: Citation) => void open(c.file, c.start, c.end), [open]);

  const runImpact = (label: string, request: ImpactSeed["request"]) => {
    showPanel("impact");
    setImpactSeed({ label, request, nonce: Date.now() });
  };

  const explain = (request: ExplainAsk["request"]) => {
    showPanel("explain");
    setExplainAsk({ request, nonce: Date.now() });
  };

  const onEditorAction = (a: EditorAction) => {
    if (a.kind === "explain")
      explain({ selection: { file: a.file, startLine: a.range.start, endLine: a.range.end } });
    else if (a.kind === "impact") {
      const n = a.range.end - a.range.start + 1;
      const lines = Array.from({ length: n }, (_, i) => a.range.start + i);
      const name = a.file.split("/").pop();
      runImpact(`${name}:${a.range.start}-${a.range.end}`, { file: a.file, lines });
    } else if (a.kind === "symbol") showSymbol(a.id);
    else void open(a.file, a.line);
  };

  const onMapNode = (n: GraphNode) => {
    if (n.kind === "dataset") runImpact(n.label, { seeds: [n.id] });
    else if (n.origin) void open(n.origin.file, n.origin.line);
  };

  const onImpactResult = (r: ImpactResponse | null) => {
    setImpact(r);
    setPreparedAt(r ? new Date() : null);
  };

  const demoProgram =
    repo?.programs.find((p) => p.id === "TAXCALC")?.file ?? repo?.programs[0]?.file ?? null;
  const demoCopybook =
    repo?.copybooks.find((c) => c.name.toUpperCase() === "TAXSLAB")?.file ?? null;
  const starter = useMemo(() => {
    const id = seedIdFor(repo, demoCopybook);
    return id && demoCopybook
      ? { label: demoCopybook.split("/").pop() ?? demoCopybook, request: { seeds: [id] } }
      : null;
  }, [repo, demoCopybook]);

  const currentSeedId = useMemo(() => seedIdFor(repo, current), [repo, current]);
  const fileHazards = useMemo(() => hazardsIn(hazards, current), [hazards, current]);
  const lines = useMemo(() => impactLines(impact, current), [impact, current]);
  const highlight = useMemo(
    () => mapHighlight(impact, highlightOn, mapGraph),
    [impact, highlightOn, mapGraph],
  );

  if (loadError) return <LoadError message={loadError} onRetry={() => void reload()} />;

  return (
    <div className="flex h-full flex-col bg-paper text-ink">
      <Header
        changing={changing}
        onChange={() => setChanging(!changing)}
        lastAI={lastAI}
        repo={repo}
        health={health}
        preparedAt={preparedAt}
        prefs={prefs}
        onPrefs={update}
        explorerOpen={L.explorerOpen}
        panelOpen={L.panelOpen}
        onExplorer={L.toggleExplorer}
        onPanel={L.togglePanel}
      />
      <div className="relative flex min-h-0 flex-1">
        {L.explorerOpen ? (
          <aside
            ref={explorerRef}
            aria-label="Explorer"
            className={
              L.narrow
                ? `${OVERLAY} left-0 w-[min(320px,88vw)] border-r`
                : "flex shrink-0 flex-col bg-surface"
            }
            style={L.narrow ? undefined : { width: L.explorerW }}
          >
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
              <div className="p-4">
                <Pending lines={8} label="Loading the index" />
              </div>
            )}
          </aside>
        ) : null}
        {L.explorerOpen && !L.narrow ? (
          <Splitter
            label="Resize explorer"
            edge="right"
            size={L.explorerW}
            bounds={EXPLORER_BOUNDS}
            onSize={L.setExplorerW}
          />
        ) : null}
        <main className="flex min-w-0 flex-1 flex-col border-x border-rule">
          <div hidden={!changing} className="flex min-h-0 flex-1 flex-col">
            <Change
              files={files}
              theme={theme}
              onCite={cite}
              onImpact={() => starter && runImpact(starter.label, starter.request)}
              onApplied={F.apply}
              onMeta={setLastAI}
            />
          </div>
          <div hidden={changing} className="flex min-h-0 flex-1 flex-col">
            <EditorTabs
              tabs={F.tabs}
              current={current}
              onSelect={F.setCurrent}
              onClose={F.closeTab}
            />
            <div className="relative min-h-0 flex-1 bg-surface">
              {F.fileError ? (
                <div className="p-4">
                  <ErrorNote
                    title={`Could not open ${F.fileError.path}.`}
                    recovery="Check that the server is running, then open the file again."
                    detail={F.fileError.message}
                    action={
                      <Button size="sm" onClick={() => F.fileError && void open(F.fileError.path)}>
                        Open again
                      </Button>
                    }
                  />
                </div>
              ) : current && F.content !== undefined ? (
                <Editor
                  path={current}
                  content={F.content}
                  theme={theme}
                  largeText={prefs.largeText}
                  hazards={fileHazards}
                  impactLines={lines}
                  reveal={F.reveal}
                  symbols={symbols}
                  onSelection={F.setSelection}
                  onCursor={setCursor}
                  onAction={onEditorAction}
                />
              ) : current ? (
                <div className="p-4">
                  <Pending lines={10} label={`Opening ${current}`} />
                </div>
              ) : (
                <EditorStart
                  repo={repo}
                  programFile={demoProgram}
                  copybookFile={demoCopybook}
                  question={SUGGESTIONS[0] ?? "How is monthly TDS computed?"}
                  onOpen={(p) => void open(p)}
                  onAsk={(question) => explain({ question })}
                />
              )}
            </div>
            <MapDock
              open={L.mapOpen}
              height={L.mapH}
              onToggle={L.toggleMap}
              splitter={
                <Splitter
                  label="Resize dependency map"
                  edge="top"
                  size={L.mapH}
                  bounds={MAP_BOUNDS}
                  onSize={L.setMapH}
                />
              }
            >
              {(close) =>
                mapGraph ? (
                  <GraphView
                    graph={mapGraph}
                    highlight={highlight}
                    theme={theme}
                    onOpen={(n) => {
                      close();
                      onMapNode(n);
                    }}
                  />
                ) : null
              }
            </MapDock>
          </div>
        </main>
        {L.panelOpen && !L.narrow ? (
          <Splitter
            label="Resize side panel"
            edge="left"
            size={L.panelW}
            bounds={PANEL_BOUNDS}
            onSize={L.setPanelW}
          />
        ) : null}
        <section
          ref={panelRef}
          aria-label="Side panel"
          hidden={!L.panelOpen}
          className={
            L.narrow
              ? `${OVERLAY} right-0 w-[min(452px,100%)] border-l`
              : "flex shrink-0 flex-col bg-paper"
          }
          style={L.narrow ? undefined : { width: L.panelW }}
        >
          <SidePanel
            tab={tab}
            onTab={setTab}
            explain={{
              aiConfigured: health ? health.ai : null,
              currentFile: current,
              selection: F.selection,
              pending: explainAsk,
              onCite: cite,
            }}
            impact={{
              currentFile: current,
              currentSeedId,
              selection: F.selection,
              pending: impactSeed,
              highlightOn,
              onHighlightOn: setHighlightOn,
              onResult: onImpactResult,
              onJump: jump,
              starter,
            }}
            symbol={{
              ...dict.symbol,
              onJump: jump,
              onImpact: (id, label) => runImpact(label, { seeds: [id] }),
              onLookup: (name) => void dict.lookup(name),
            }}
          />
        </section>
      </div>
      <StatusBar changing={changing} file={current} cursor={cursor} cobol={isCobolFile(current)} />
    </div>
  );
}
