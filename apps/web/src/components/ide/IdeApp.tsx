/**
 * CobaltAssist IDE: title bar, activity bar, sidebar, editor tabs with editable working copies, bottom
 * panel, AI assistant and status bar. Facts come from the analyser and the server; AI text comes from the
 * v1 assistant and is labelled as such.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, request, post } from "../../api/client";
import type { GraphNode, ImpactResponse, Origin } from "../../api/types";
import type { ProposalV1 } from "../../api/v1";
import { PolicyReviewContext, ProposalReviewContext } from "../../chat/proposalReview";
import type { Selection } from "../../chat/reducer";
import { useChat } from "../../chat/useChat";
import { trimSelection } from "../../ide/selection";
import { languageOf } from "../../ide/tree";
import { useBuffers } from "../../ide/useBuffers";
import { useEditorTabs } from "../../ide/useEditorTabs";
import { useGlobalKeys } from "../../ide/useGlobalKeys";
import { useIdeLayout } from "../../ide/useIdeLayout";
import { usePolicyReview } from "../../ide/usePolicyReview";
import { useReadiness } from "../../ide/useReadiness";
import { useValidation } from "../../ide/useValidation";
import { mapHighlight, seedIdFor } from "../../impactView";
import { useDisplayPrefs } from "../../theme/prefs";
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
import { IdeGraph } from "./IdeGraph";
import { runDiagnostics } from "../../ide/diagnostics";
import { QuickOpen, ShortcutSheet, type Overlay } from "./Overlays";
import { EditorArea } from "./EditorArea";
import { FileTree } from "./FileTree";
import { IdeColumns } from "./IdeColumns";
import { IdeStatusBar } from "./IdeStatusBar";
import { PolicyReviewView } from "./PolicyReviewView";
import { SearchView } from "./SearchView";
import { SettingsView } from "./SettingsView";
import { Sidebar } from "./Sidebar";
import { StartPanel } from "./StartPanel";
import { TitleBar } from "./TitleBar";
import { useInlineEditing } from "./useInlineEditing";

export function IdeApp() {
  const { prefs, theme, update } = useDisplayPrefs();
  const L = useIdeLayout();
  const W = useWorkspace();
  // Proposals arrive on the chat stream; the handler is set once the proposal state exists below.
  const receive = useRef<(p: ProposalV1) => void>(() => undefined);
  const chat = useChat({ onProposal: (p) => receive.current(p) });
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
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const version = chat.status?.revision;
  const [modified, setModified] = useState(false);
  useEffect(() => {
    if (version)
      void request<{ modified: boolean; revision: string }>("/workspace")
        .then((info) => {
          if (info.revision !== version)
            setProblem("A newer revision is available. Reload before editing.");
          setModified(info.modified);
        })
        .catch((err) => setProblem(String(err)));
  }, [version]);
  const save = useCallback(
    async (reset: boolean) => {
      if (!version || saving || chat.busy) return;
      if (reset && !window.confirm("Restore the original project and discard saved changes?"))
        return;
      setSaving(true);
      setProblem("");
      try {
        if (reset) await post("/workspace/reset", { confirm: true, revision: version });
        else
          await request("/workspace/files", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ revision: version, changes: B.edits }),
          });
        window.location.reload();
      } catch (e) {
        setProblem(e instanceof Error ? e.message : String(e));
        setSaving(false);
      }
    },
    [version, saving, chat.busy, B.edits],
  );
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        e.stopPropagation();
        if (local.size) void save(false);
      }
    };
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, [local, save]);
  const V = useValidation(chat.status);
  const R = useReadiness();
  const PR = usePolicyReview(chat.status);
  const policyOpener = useMemo(
    () => ({
      open: (c: Parameters<typeof PR.open>[0], r: Parameters<typeof PR.open>[1]) => {
        PR.open(c, r);
        T.show({ kind: "policy" });
      },
    }),
    [PR, T],
  );
  const { P, inline, review, banner, acceptKey } = useInlineEditing({
    receive,
    chat,
    scope,
    read: B.value,
    load: B.load,
    write: B.edit,
    reload: B.reload,
    validation: V,
    onValidated: () => {
      L.setBottomOpen(true);
      L.setBottomTab("validation");
    },
    onServerChange: () => window.location.reload(),
    localEdits: local,
    file,
    openFile: (p) => open(p),
    showReview: (p) => T.show({ kind: "review", path: p }),
    showAssistant: () => L.setAssistant(true),
  });
  const [overlay, setOverlay] = useState<Overlay>(null);
  const highlight = useMemo(
    () => mapHighlight(impact, highlightOn, W.mapGraph),
    [impact, highlightOn, W.mapGraph],
  );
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

  useGlobalKeys({
    focusChat,
    toggleSidebar: () => L.setSidebar(!L.sidebarOpen),
    togglePanel: () => L.setBottomOpen(!L.bottomOpen),
    search: () => {
      L.showActivity("search");
      setSearchFocus(Date.now());
    },
    accept: acceptKey,
    quickOpen: () => setOverlay("quick"),
    shortcuts: () => setOverlay("keys"),
  });

  if (W.loadError) return <LoadError message={W.loadError} onRetry={() => void W.reload()} />;

  const selectionLines = range ? { start: range.startLine, end: range.endLine } : null;
  const buffers = { ...B, local };
  const problems = problemsOf(W.repo, W.hazards, V.current);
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
          applied={P.history}
          onUndo={P.undo}
          notice={P.pending ? null : P.notice}
          serverChanged={R.serverChanged}
          onResetServer={async () => {
            await R.reset();
            P.forgetServer();
            await Promise.all([...B.modified].filter((f) => !local.has(f)).map((f) => B.reload(f)));
          }}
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
    <ProposalReviewContext.Provider value={review}>
      <PolicyReviewContext.Provider value={policyOpener}>
        <div className="flex h-full flex-col bg-paper text-ink">
          <div className="flex items-center gap-3 px-3 py-1 text-sm border-b border-rule bg-surface">
            <a href="/projects" className="text-accent">
              Projects
            </a>
            <button
              className="font-semibold text-accent disabled:opacity-50"
              disabled={!version || !local.size || saving || chat.busy}
              onClick={() => void save(false)}
            >
              Save all
            </button>
            {modified && (
              <button
                disabled={!!local.size || saving || chat.busy}
                onClick={() => void save(true)}
              >
                Reset to original
              </button>
            )}
            <span role="status">
              {problem ||
                (saving
                  ? "Saving…"
                  : local.size
                    ? "Local edits • Save before using AI"
                    : modified
                      ? "Saved and reindexed"
                      : "")}
            </span>
          </div>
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
          {saving && <div className="fixed inset-0 z-50 bg-paper/60" aria-busy="true" />}
          <IdeColumns
            layout={L}
            activityBar={
              <ActivityBar
                active={L.activity}
                sidebarOpen={L.sidebarOpen}
                changes={B.modified.size}
                onSelect={L.selectActivity}
              />
            }
            sidebar={sidebar}
            editor={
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
                onRange={(r) => {
                  const lines = (B.value(file ?? "") ?? "").split("\n");
                  setRange(r && trimSelection(r, (n) => lines[n - 1]?.length ?? 0));
                }}
                onAction={onEditorAction}
                graph={
                  <IdeGraph
                    graph={W.mapGraph}
                    highlight={highlight}
                    hazards={W.hazards}
                    theme={theme}
                    largeText={prefs.largeText}
                    status={chat.status}
                    onNode={onGraphNode}
                    onImpact={(label, seeds) => runImpact(label, { seeds })}
                    onOpen={(f, l) => open(f, l)}
                  />
                }
                inline={inline}
                banner={banner}
                diagnostics={(f, v) => runDiagnostics(V.current, f, v, local.has(f))}
                policy={
                  <PolicyReviewView
                    policy={PR}
                    files={fileList}
                    theme={theme}
                    busy={chat.busy}
                    onOpen={(f, l) => open(f, l)}
                    onSend={(t, ctx) => {
                      L.setAssistant(true);
                      chat.send(t, ctx);
                    }}
                  />
                }
                empty={
                  <StartPanel
                    repo={W.repo}
                    onOpen={(p) => open(p)}
                    onGraph={() => T.show({ kind: "graph" })}
                  />
                }
              />
            }
            panel={
              <BottomPanel
                tab={L.bottomTab}
                onTab={L.setBottomTab}
                onClose={() => L.setBottomOpen(false)}
                problems={problems}
                onOpen={open}
                run={V.current}
              />
            }
            assistant={
              <ChatPanel
                chat={chat}
                files={fileList}
                currentFile={file}
                selection={range}
                focusNonce={chatFocus}
                prefill={prefill}
                unsynced={local}
                onCite={(c) => open(c.file, c.start, c.end)}
              />
            }
          />
          <IdeStatusBar
            revision={chat.status?.revision ?? null}
            modified={B.modified.size}
            file={file}
            language={file ? languageOf(file) : null}
            cursor={cursor}
            onChanges={() => L.showActivity("history")}
            unsynced={local.size}
            serverChanged={R.serverChanged}
          />
        </div>
        {overlay === "quick" ? (
          <QuickOpen
            files={fileList}
            modified={B.modified}
            onOpen={(p) => open(p)}
            onClose={() => setOverlay(null)}
          />
        ) : overlay === "keys" ? (
          <ShortcutSheet onClose={() => setOverlay(null)} />
        ) : null}
      </PolicyReviewContext.Provider>
    </ProposalReviewContext.Provider>
  );
}
