/**
 * CobaltAssist IDE: title bar, activity bar, sidebar, editor tabs with editable working copies, bottom
 * panel, AI assistant and status bar. Facts come from the analyser and the server; AI text comes from the
 * v1 assistant and is labelled as such.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, currentProject, projectMode } from "../../api/client";
import type { ImpactResponse, Origin } from "../../api/types";
import type { ProposalV1 } from "../../api/v1";
import { PolicyReviewContext, ProposalReviewContext } from "../../chat/proposalReview";
import type { Selection } from "../../chat/reducer";
import { useChat, type MessageContext } from "../../chat/useChat";
import { trimSelection } from "../../ide/selection";
import { isSource, languageOf } from "../../ide/tree";
import { executionOf } from "../../ide/execution";
import { policyScope } from "../../ide/policyScope";
import { useBuffers } from "../../ide/useBuffers";
import { useEditorTabs } from "../../ide/useEditorTabs";
import { useGlobalKeys } from "../../ide/useGlobalKeys";
import { useIdeActions } from "../../ide/useIdeActions";
import { useIdeLayout } from "../../ide/useIdeLayout";
import { usePolicyReview } from "../../ide/usePolicyReview";
import { useReadiness } from "../../ide/useReadiness";
import { useRunner } from "../../ide/useRunner";
import { useSampleChange } from "../../ide/useSampleChange";
import { useValidation } from "../../ide/useValidation";
import { useWorkspaceSave } from "../../ide/useWorkspaceSave";
import { lockReason, withUnsaved } from "../../ide/fileOps";
import { useFileOperations } from "../../ide/useFileOperations";
import { tabId } from "../../ide/tabs";
import { mapHighlight, seedIdFor, wholeProgram } from "../../impactView";
import { monaco } from "../../monaco/setup";
import { editorThemeId } from "../../monaco/themes";
import { useDisplayPrefs } from "../../theme/prefs";
import { useDictionary } from "../../useDictionary";
import { useWorkspace } from "../../useWorkspace";
import { ChatPanel } from "../chat/ChatPanel";
import { LoadError } from "../Shell";
import type { Cursor } from "../StatusBar";
import { ActivityBar } from "./ActivityBar";
import { BottomPanel, problemsOf } from "./BottomPanel";
import { IdeGraph } from "./IdeGraph";
import { namedFile } from "../../ide/namedFile";
import { useFieldTrace } from "../../ide/useFieldTrace";
import { latestCompile, runDiagnostics, savedDiagnostics } from "../../ide/diagnostics";
import { IdeOverlay } from "./IdeOverlay";
import type { Overlay } from "./Overlays";
import { DiscardDialog } from "./DiscardDialog";
import { FileDialogs } from "./FileDialogs";
import { EditorArea } from "./EditorArea";
import { KeptEditsNotice } from "./KeptEditsNotice";
import { TestsView } from "./TestsView";
import { IdeColumns } from "./IdeColumns";
import { IdeSidebar } from "./IdeSidebar";
import { IdeStatusBar } from "./IdeStatusBar";
import { PolicyReviewView } from "./PolicyReviewView";
import { StartPanel } from "./StartPanel";
import { TitleBar } from "./TitleBar";
import { useInlineEditing } from "./useInlineEditing";
import { WorkspaceNotice } from "./WorkspaceNotice";

import { Welcome, rememberProject } from "./Welcome";

export function IdeApp() {
  return new URLSearchParams(location.search).get("project") ? <ProjectEditor /> : <Welcome />;
}

function ProjectEditor() {
  const { prefs, theme, update } = useDisplayPrefs();
  // Code in chat answers uses the editor colours too, even before any file is open.
  useEffect(() => monaco.editor.setTheme(editorThemeId(theme)), [theme]);
  const L = useIdeLayout();
  const W = useWorkspace();
  // Proposals arrive on the chat stream; the handler is set once the proposal state exists below.
  const receive = useRef<(p: ProposalV1) => void>(() => undefined);
  const policyFiles = useRef<(text: string, ctx: MessageContext) => string[]>(() => []);
  const underReview = useRef<ProposalV1 | null>(null);
  const chat = useChat({
    onProposal: (p) => receive.current(p),
    underReview: () => underReview.current,
    policyFiles: (text, ctx) => policyFiles.current(text, ctx),
    namedFile: (text, ctx) => namedFile(text, ctx, W.repo),
  });
  const scope = chat.status
    ? `${chat.status.workspaceId}@${chat.status.revision.slice(0, 16)}`
    : W.repo
      ? `local:${W.repo.name}`
      : null;
  const B = useBuffers(scope);
  // Files the developer sees: the saved ones, and new ones that are still unsaved edits.
  const files = useMemo(() => withUnsaved(W.files, B.edits), [W.files, B.edits]);
  // Unsaved edits are read once the server has reported its revision.
  const T = useEditorTabs(chat.status && W.files.length ? files : null);
  const [cursor, setCursor] = useState<Cursor | null>(null);
  const [range, setRange] = useState<Selection | null>(null);
  const [searchFocus, setSearchFocus] = useState(0);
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
  const created = useMemo(() => files.slice(W.files.length).map((f) => f.path), [files, W.files]);
  const WS = useWorkspaceSave({
    revision: chat.status?.revision ?? null,
    edits: B.edits,
    created,
    busy: chat.busy,
    forget: B.forget,
    retain: B.retain,
  });
  // The server says only that saved changes exist, so compare every file to list them. Skipped for large
  // imports, where the Changes view says to open files instead.
  const { load: loadFile } = B;
  useEffect(() => {
    if (WS.modified && W.files.length <= 80) for (const f of W.files) void loadFile(f.path);
  }, [WS.modified, W.files, loadFile]);
  const V = useValidation(chat.status);
  const R = useReadiness();
  const execution = executionOf({
    project: projectMode,
    readiness: R.readiness,
    error: R.error,
    projectServer: WS.connected,
  });
  // A refused or failed run can mean that the runner changed state, so ask what it can do now.
  const lastRun = V.runs[0]?.status;
  const recheck = R.refresh;
  useEffect(() => {
    if (lastRun === "refused" || lastRun === "error") void recheck();
  }, [lastRun, recheck]);
  const sample = useSampleChange(V);
  const runner = useRunner(V, chat.status, B.edits, created, W.repo?.tests);
  const compiled = latestCompile(runner.compile, V.current);
  const showResults = () => L.showBottom("validation");
  const showExecution = () => L.showActivity("tests");
  const PR = usePolicyReview(chat.status);
  const F = useFieldTrace(chat.status);
  const policyOpener = useMemo(
    () => ({
      open: (c: Parameters<typeof PR.open>[0], r: Parameters<typeof PR.open>[1]) => {
        PR.open(c, r);
        T.show({ kind: "policy" });
      },
      stage: PR.stage,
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
    drop: B.drop,
    reload: B.reload,
    validation: V,
    onValidated: showResults,
    execution,
    showExecution,
    onServerChange: () => window.location.reload(),
    localEdits: local,
    file,
    openFile: (p) => open(p),
    showReview: (p) => T.show({ kind: "review", path: p }),
    showAssistant: () => L.setAssistant(true),
  });
  underReview.current = P.pending;
  const FO = useFileOperations({
    revision: chat.status?.revision ?? null,
    connected: WS.connected,
    unsaved: local.size,
    busy: chat.busy || WS.working,
    reviewing: !!P.pending,
  });
  const [overlay, setOverlay] = useState<Overlay>(null);
  const highlight = useMemo(
    () => mapHighlight(impact, highlightOn, W.mapGraph),
    [impact, highlightOn, W.mapGraph],
  );
  const fileList = useMemo(() => files.map((f) => f.path), [files]);
  const sources = useMemo(() => fileList.filter(isSource), [fileList]);

  policyFiles.current = (text, ctx) =>
    policyScope({ text, ...ctx }, W.repo, fileList, B.value, (n) => W.symbols?.declaredIn(n));

  const { value: valueOf, edits } = B;
  const read = useCallback(
    async (path: string) => valueOf(path) ?? edits[path] ?? (await api.file(path)).content,
    [valueOf, edits],
  );
  const A = useIdeActions({
    send: chat.send,
    unsaved: local.size,
    showAssistant: () => L.setAssistant(true),
    showGraphSidebar: () => L.showActivity("graph"),
    value: B.value,
    range,
    showSymbol: dict.show,
    open,
  });

  useEffect(() => {
    if (W.repo) rememberProject(currentProject ?? "payroll", W.repo.name);
  }, [W.repo]);
  // Consume a welcome shortcut once, so reloading restores the user's current tabs.
  useEffect(() => {
    if (!W.repo || !files.length) return;
    const url = new URL(location.href);
    const step = url.searchParams.get("start");
    if (!step) return;
    url.searchParams.delete("start");
    history.replaceState(history.state, "", url);
    if (step === "impact" && projectMode === "payroll") {
      const path = "copybooks/TAXSLAB.cpy";
      const id = seedIdFor(W.repo, path);
      T.openFile(path);
      if (id) A.runImpact("TAXSLAB.cpy", { seeds: [id] });
      else L.showActivity("graph");
    } else if (step === "ask" && projectMode === "banking") {
      open("src/WITHDRAW.cbl");
      A.focusChat();
    } else if (step === "compare" && projectMode === "payroll") {
      L.showActivity("tests");
      L.showBottom("compare");
    }
  }, [W.repo, files, T, A, L, open]);

  useGlobalKeys({
    focusChat: A.focusChat,
    toggleSidebar: () => L.setSidebar(!L.sidebarOpen),
    togglePanel: () => L.setBottomOpen(!L.bottomOpen),
    search: () => {
      L.showActivity("search");
      setSearchFocus(Date.now());
    },
    accept: acceptKey,
    quickOpen: () => setOverlay("quick"),
    shortcuts: () => setOverlay("keys"),
    save: () => void WS.save(),
  });

  if (W.loadError) return <LoadError message={W.loadError} onRetry={() => void W.reload()} />;

  const selectionLines = range ? { start: range.startLine, end: range.endLine } : null;
  const buffers = { ...B, local };
  const problems = problemsOf(W.repo, W.hazards, V.current, compiled);
  const firstTable = W.repo?.copybooks.flatMap((c) => c.tables)[0] ?? null;

  const sidebar = (
    <IdeSidebar
      activity={L.activity}
      repo={W.repo}
      files={files}
      // An older server has no file service, and sends no folders.
      fileActions={
        W.repo?.folders && {
          folders: [...new Set(Object.values(W.repo.folders).flat())],
          blocked: FO.blocked,
          lock: (path) => lockReason(path, W.repo),
          show: FO.show,
        }
      }
      current={file}
      modified={B.modified}
      local={local}
      open={open}
      read={read}
      searchFocus={searchFocus}
      onCompare={(p) => T.show({ kind: "diff", path: p })}
      onRevert={B.revert}
      applied={P.history}
      onUndo={P.undo}
      notice={P.pending ? null : P.notice}
      workspace={WS}
      prefs={prefs}
      onPrefs={update}
      ai={chat.status}
      consented={!!chat.consent}
      onRevoke={chat.revoke}
      cobc={W.health?.cobc ?? null}
      impact={{
        currentFile: file,
        currentSeedId: seedIdFor(W.repo, file),
        selection: selectionLines,
        pending: A.impactSeed,
        highlightOn,
        onHighlightOn: setHighlightOn,
        onResult: setImpact,
        expand: (r) => wholeProgram(r, W.repo, read),
        onJump: (o: Origin) => open(o.file, o.line),
        starter: null,
      }}
      dictionary={{
        ...dict.symbol,
        onJump: (o) => open(o.file, o.line),
        onImpact: (id, label) => A.runImpact(label, { seeds: [id] }),
        onLookup: (n) => void dict.lookup(n),
        example: firstTable,
      }}
      onOpenGraph={() => T.show({ kind: "graph" })}
      tests={
        <TestsView
          execution={execution}
          sample={sample}
          runner={runner}
          unsaved={local}
          modified={WS.modified}
          onOpen={open}
          onCompare={(p) => T.show({ kind: "diff", path: p })}
          onResults={(tab, asked) => {
            L.showBottom(tab);
            // In a narrow window the sidebar covers the panel.
            if (L.narrow && (asked || tab === "run")) L.setSidebar(false);
          }}
          onCheck={R.refresh}
        />
      }
    />
  );

  return (
    <ProposalReviewContext.Provider value={review}>
      <PolicyReviewContext.Provider value={policyOpener}>
        <div className="flex h-full flex-col bg-paper text-ink">
          <TitleBar
            project={W.repo?.name ?? null}
            ai={chat.status}
            aiError={chat.statusError}
            consented={!!chat.consent}
            cobc={W.health?.cobc ?? null}
            execution={execution}
            onExecution={showExecution}
            sidebarOpen={L.sidebarOpen}
            bottomOpen={L.bottomOpen}
            assistantOpen={L.assistantOpen}
            onSidebar={() => L.setSidebar(!L.sidebarOpen)}
            onBottom={() => L.setBottomOpen(!L.bottomOpen)}
            onAssistant={() => L.setAssistant(!L.assistantOpen)}
            onProjects={() => setOverlay("projects")}
            unsaved={WS.count}
            canSave={WS.canSave}
            saving={WS.state.kind === "saving"}
            onSave={() => void WS.save()}
          />
          <WorkspaceNotice save={WS} />
          <KeptEditsNotice kept={B.kept} onDrop={B.dropKept} />
          <IdeColumns
            layout={L}
            activityBar={
              <ActivityBar
                active={L.activity}
                sidebarOpen={L.sidebarOpen}
                changes={B.modified.size + WS.removed.length}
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
                onAction={A.onEditorAction}
                graph={
                  <IdeGraph
                    graph={W.mapGraph}
                    highlight={highlight}
                    hazards={W.hazards}
                    theme={theme}
                    largeText={prefs.largeText}
                    trace={F}
                    onNode={A.onGraphNode}
                    onImpact={(label, seeds) => A.runImpact(label, { seeds })}
                    onOpen={(f, l) => open(f, l)}
                  />
                }
                inline={inline}
                banner={banner}
                diagnostics={(f, v) =>
                  compiled
                    ? savedDiagnostics(compiled, f, local.has(f))
                    : runDiagnostics(V.current, f, v, local.has(f))
                }
                policy={
                  <PolicyReviewView
                    policy={PR}
                    files={fileList}
                    theme={theme}
                    busy={chat.busy}
                    onOpen={(f, l) => open(f, l)}
                    onSend={A.ask}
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
                compile={compiled}
                program={runner.programRun}
                kind={execution.kind}
              />
            }
            assistant={
              <ChatPanel
                chat={chat}
                files={sources}
                folders={W.repo?.folders}
                currentFile={file && isSource(file) ? file : null}
                selection={range}
                focusNonce={A.chatFocus}
                prefill={null}
                unsynced={local}
                onSave={() => void WS.save()}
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
            unsaved={local.size}
          />
        </div>
        {B.discarding ? (
          <DiscardDialog
            path={B.discarding}
            created={created.includes(B.discarding)}
            onDiscard={() => {
              const path = B.discarding;
              if (path && created.includes(path)) T.close(tabId({ kind: "file", path }));
              B.confirmDiscard();
            }}
            onCancel={B.cancelDiscard}
          />
        ) : null}
        <FileDialogs ops={FO} files={files} repo={W.repo} graph={W.mapGraph} added={WS.added} />
        <IdeOverlay
          overlay={overlay}
          isolated={
            // About every project in the list, whichever one is open.
            execution.kind === "isolated" || !!R.readiness?.isolatedRunnerOperational
          }
          files={fileList}
          modified={B.modified}
          onOpen={(p) => open(p)}
          onClose={() => setOverlay(null)}
        />
      </PolicyReviewContext.Provider>
    </ProposalReviewContext.Provider>
  );
}
