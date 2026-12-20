/**
 * CobaltAssist IDE: title bar, activity bar, sidebar, editor tabs with editable working copies, bottom
 * panel, AI assistant and status bar. Facts come from the analyser and the server; AI text comes from the
 * v1 assistant and is labelled as such.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../api/client";
import type { GraphNode, ImpactResponse, Origin } from "../../api/types";
import type { Selection } from "../../chat/reducer";
import { useChat } from "../../chat/useChat";
import { languageOf } from "../../ide/tree";
import { useBuffers } from "../../ide/useBuffers";
import { useEditorTabs } from "../../ide/useEditorTabs";
import {
  ASSISTANT_BOUNDS,
  BOTTOM_BOUNDS,
  SIDEBAR_BOUNDS,
  useIdeLayout,
} from "../../ide/useIdeLayout";
import { mapHighlight, seedIdFor } from "../../impactView";
import { useDisplayPrefs } from "../../theme/prefs";
import { Splitter } from "../../ui/Splitter";
import { useOverlayFocus } from "../../ui/useOverlayFocus";
import { useDictionary } from "../../useDictionary";
import { useWorkspace } from "../../useWorkspace";
import { ChatPanel } from "../chat/ChatPanel";
import type { EditorAction } from "../Editor";
import type { ImpactSeed } from "../ImpactPanel";
import { LoadError } from "../Shell";
import type { Cursor } from "../StatusBar";
import { ActivityBar } from "./ActivityBar";
import { BottomPanel, problemsOf } from "./BottomPanel";
import { ChangesView } from "./ChangesView";
import { EditorArea } from "./EditorArea";
import { FileTree } from "./FileTree";
import { IdeStatusBar } from "./IdeStatusBar";
import { SearchView } from "./SearchView";
import { SettingsView } from "./SettingsView";
import { Sidebar } from "./Sidebar";
import { StartPanel } from "./StartPanel";
import { TitleBar } from "./TitleBar";

const OVERLAY = "absolute inset-y-0 z-30 flex flex-col border-rule shadow-xl";

export function IdeApp() {
  const { prefs, theme, update } = useDisplayPrefs();
  const L = useIdeLayout();
  const W = useWorkspace();
  const chat = useChat();
  const T = useEditorTabs();
  const scope = chat.status
    ? `${chat.status.workspaceId}@${chat.status.revision.slice(0, 16)}`
    : W.repo
      ? `local:${W.repo.name}`
      : null;
  const B = useBuffers(scope);
  const [cursor, setCursor] = useState<Cursor | null>(null);
  const [range, setRange] = useState<Selection | null>(null);
  const [chatFocus, setChatFocus] = useState(0);
  const [prefill] = useState<{ text: string; nonce: number } | null>(null);
  const [searchFocus, setSearchFocus] = useState(0);
  const [impactSeed, setImpactSeed] = useState<ImpactSeed | null>(null);
  const [impact, setImpact] = useState<ImpactResponse | null>(null);
  const [highlightOn, setHighlightOn] = useState(true);
  const sidebarRef = useRef<HTMLElement>(null);
  const assistantRef = useRef<HTMLElement>(null);
  useOverlayFocus(sidebarRef, L.narrow && L.sidebarOpen, () => L.setSidebar(false));
  useOverlayFocus(assistantRef, L.narrow && L.assistantOpen, () => L.setAssistant(false));

  const file = T.currentFile;
  useEffect(() => {
    setCursor(null);
    setRange(null);
  }, [T.active]);

  const open = useCallback(
    (path: string, line?: number, end?: number) => {
      T.openFile(path, line, end);
      if (L.narrow) L.setSidebar(false);
    },
    [T, L],
  );
  const dict = useDictionary(
    W.symbols,
    async (f, l) => open(f, l),
    () => L.showActivity("dictionary"),
  );
  const local = useMemo(() => new Set(Object.keys(B.edits)), [B.edits]);
  const fileList = useMemo(() => W.files.map((f) => f.path), [W.files]);

  const focusChat = () => {
    L.setAssistant(true);
    setChatFocus(Date.now());
  };
  const runImpact = (label: string, request: ImpactSeed["request"]) => {
    L.showActivity("graph");
    setImpactSeed({ label, request, nonce: Date.now() });
  };
  const { value: valueOf, edits } = B;
  const read = useCallback(
    async (path: string) => valueOf(path) ?? edits[path] ?? (await api.file(path)).content,
    [valueOf, edits],
  );

  const onEditorAction = (a: EditorAction) => {
    if (a.kind === "explain") {
      L.setAssistant(true);
      const endText = (B.value(a.file) ?? "").split("\n")[a.range.end - 1] ?? "";
      chat.send("/explain Explain the selected code.", {
        filePath: a.file,
        selection: range ?? {
          startLine: a.range.start,
          startColumn: 1,
          endLine: a.range.end,
          endColumn: endText.length + 1,
        },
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
    } else if (a.kind === "symbol") dict.show(a.id);
    else open(a.file, a.line);
  };
  const onGraphNode = (n: GraphNode) => {
    if (n.kind === "dataset") runImpact(n.label, { seeds: [n.id] });
    else if (n.origin) open(n.origin.file, n.origin.line);
  };

  // Global shortcuts. Capture phase so they work while Monaco has focus.
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    const act = (f: () => void) => {
      e.preventDefault();
      e.stopPropagation();
      f();
    };
    if (k === "l" && !e.shiftKey) act(focusChat);
    else if (k === "b" && !e.shiftKey) act(() => L.setSidebar(!L.sidebarOpen));
    else if (k === "j" && !e.shiftKey) act(() => L.setBottomOpen(!L.bottomOpen));
    else if (k === "f" && e.shiftKey)
      act(() => {
        L.showActivity("search");
        setSearchFocus(Date.now());
      });
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, []);

  if (W.loadError) return <LoadError message={W.loadError} onRetry={() => void W.reload()} />;

  const selectionLines = range
    ? {
        start: range.startLine,
        end:
          range.endColumn === 1 && range.endLine > range.startLine
            ? range.endLine - 1
            : range.endLine,
      }
    : null;
  const buffers = { ...B, local };
  const problems = problemsOf(W.repo, W.hazards);
  const firstTable = W.repo?.copybooks.flatMap((c) => c.tables)[0] ?? null;

  const sidebar = (
    <Sidebar
      activity={L.activity}
      explorer={
        <FileTree
          title={W.repo?.name ?? "Explorer"}
          files={W.files}
          current={file}
          modified={B.modified}
          onOpen={(p) => open(p)}
        />
      }
      search={<SearchView files={W.files} read={read} onOpen={open} focusNonce={searchFocus} />}
      changes={
        <ChangesView
          modified={B.modified}
          local={local}
          onOpen={(p) => open(p)}
          onCompare={(p) => T.show({ kind: "diff", path: p })}
          onRevert={B.revert}
        />
      }
      settings={
        <SettingsView
          prefs={prefs}
          onPrefs={update}
          ai={chat.status}
          consented={!!chat.consent}
          onRevoke={chat.revoke}
          cobc={W.health?.cobc ?? null}
        />
      }
      impact={{
        currentFile: file,
        currentSeedId: seedIdFor(W.repo, file),
        selection: selectionLines,
        pending: impactSeed,
        highlightOn,
        onHighlightOn: setHighlightOn,
        onResult: setImpact,
        onJump: (o: Origin) => open(o.file, o.line),
        starter: null,
      }}
      dictionary={{
        ...dict.symbol,
        onJump: (o) => open(o.file, o.line),
        onImpact: (id, label) => runImpact(label, { seeds: [id] }),
        onLookup: (n) => void dict.lookup(n),
        example: firstTable,
      }}
      onOpenGraph={() => T.show({ kind: "graph" })}
    />
  );

  return (
    <div className="flex h-full flex-col bg-paper text-ink">
      <TitleBar
        project={W.repo?.name ?? null}
        ai={chat.status}
        aiError={chat.statusError}
        consented={!!chat.consent}
        cobc={W.health?.cobc ?? null}
        sidebarOpen={L.sidebarOpen}
        bottomOpen={L.bottomOpen}
        assistantOpen={L.assistantOpen}
        onSidebar={() => L.setSidebar(!L.sidebarOpen)}
        onBottom={() => L.setBottomOpen(!L.bottomOpen)}
        onAssistant={() => L.setAssistant(!L.assistantOpen)}
      />
      <div className="relative flex min-h-0 flex-1">
        <ActivityBar
          active={L.activity}
          sidebarOpen={L.sidebarOpen}
          changes={B.modified.size}
          onSelect={L.selectActivity}
        />
        {L.sidebarOpen ? (
          <aside
            ref={sidebarRef}
            aria-label="Sidebar"
            className={
              L.narrow
                ? `${OVERLAY} left-12 w-[min(320px,80vw)] border-r`
                : "flex shrink-0 flex-col"
            }
            style={L.narrow ? undefined : { width: L.sidebarW }}
          >
            {sidebar}
          </aside>
        ) : null}
        {L.sidebarOpen && !L.narrow ? (
          <Splitter
            label="Resize sidebar"
            edge="right"
            size={L.sidebarW}
            bounds={SIDEBAR_BOUNDS}
            onSize={L.setSidebarW}
          />
        ) : null}
        <main className="flex min-w-0 flex-1 flex-col border-l border-rule">
          <EditorArea
            tabs={T.tabs}
            active={T.active}
            onSelect={T.setActive}
            onClose={T.close}
            onCompare={(p) => T.show({ kind: "diff", path: p })}
            buffers={buffers}
            theme={theme}
            largeText={prefs.largeText}
            symbols={W.symbols}
            hazards={W.hazards}
            reveal={T.reveal}
            onCursor={setCursor}
            onRange={setRange}
            onAction={onEditorAction}
            graph={W.mapGraph}
            highlight={mapHighlight(impact, highlightOn)}
            onGraphNode={onGraphNode}
            empty={
              <StartPanel
                repo={W.repo}
                onOpen={(p) => open(p)}
                onGraph={() => T.show({ kind: "graph" })}
              />
            }
          />
          {L.bottomOpen ? (
            <>
              <Splitter
                label="Resize panel"
                edge="top"
                size={L.bottomH}
                bounds={BOTTOM_BOUNDS}
                onSize={L.setBottomH}
              />
              <div style={{ height: L.bottomH }} className="shrink-0 border-t border-rule">
                <BottomPanel
                  tab={L.bottomTab}
                  onTab={L.setBottomTab}
                  onClose={() => L.setBottomOpen(false)}
                  problems={problems}
                  onOpen={open}
                />
              </div>
            </>
          ) : null}
        </main>
        {L.assistantOpen && !L.narrow ? (
          <Splitter
            label="Resize AI assistant"
            edge="left"
            size={L.assistantW}
            bounds={ASSISTANT_BOUNDS}
            onSize={L.setAssistantW}
          />
        ) : null}
        <aside
          ref={assistantRef}
          hidden={!L.assistantOpen}
          aria-label="AI assistant panel"
          className={
            L.narrow
              ? `${OVERLAY} right-0 w-[min(420px,100%)] border-l`
              : "flex shrink-0 flex-col border-l border-rule"
          }
          style={L.narrow ? undefined : { width: L.assistantW }}
        >
          <ChatPanel
            chat={chat}
            files={fileList}
            currentFile={file}
            selection={range}
            focusNonce={chatFocus}
            prefill={prefill}
            onCite={(c) => open(c.file, c.start, c.end)}
          />
        </aside>
      </div>
      <IdeStatusBar
        revision={chat.status?.revision ?? null}
        modified={B.modified.size}
        file={file}
        language={file ? languageOf(file) : null}
        cursor={cursor}
        onChanges={() => L.showActivity("history")}
      />
    </div>
  );
}
