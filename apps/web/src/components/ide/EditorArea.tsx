/**
 * Central workspace: the tab strip and the active tab. A file tab is the editable working copy; a compare
 * tab shows the original next to the working copy; the graph tab is the dependency graph.
 */
import { DiffEditor } from "@monaco-editor/react";
import { GitCompareArrows, Undo2, Waypoints, X } from "lucide-react";
import { useEffect, type MouseEvent } from "react";
import type { GraphData, GraphNode, Hazard } from "../../api/types";
import { parseTabId, tabTitle } from "../../ide/tabs";
import { languageOf } from "../../ide/tree";
import type { MapHighlight } from "../GraphView";
import { editorThemeId } from "../../monaco/themes";
import type { SymbolIndex } from "../../symbols";
import type { Theme } from "../../theme/palette";
import { ErrorNote } from "../../ui/ErrorNote";
import { Pending } from "../../ui/Feedback";
import { IconButton } from "../../ui/IconButton";
import { Editor, type EditorAction, type EditorRange, type LineRange } from "../Editor";
import { GraphView } from "../GraphView";
import type { Cursor } from "../StatusBar";

export interface BufferAccess {
  value: (path: string) => string | undefined;
  original: (path: string) => string | undefined;
  error: (path: string) => string | undefined;
  load: (path: string) => Promise<void>;
  edit: (path: string, value: string) => void;
  revert: (path: string) => void;
  modified: ReadonlySet<string>;
  local: ReadonlySet<string>;
}

interface Props {
  tabs: string[];
  active: string | null;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onCompare: (path: string) => void;
  buffers: BufferAccess;
  theme: Theme;
  largeText: boolean;
  symbols: SymbolIndex | null;
  hazards: Hazard[];
  reveal: (LineRange & { nonce: number; file: string }) | null;
  onCursor: (c: Cursor) => void;
  onRange: (r: EditorRange | null) => void;
  onAction: (a: EditorAction) => void;
  graph: GraphData | null;
  highlight: MapHighlight | null;
  onGraphNode: (n: GraphNode) => void;
  empty: React.ReactNode;
}

export function EditorArea(p: Props) {
  const tab = p.active ? parseTabId(p.active) : null;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
      {p.tabs.length ? <TabStrip {...p} /> : null}
      <div className="relative min-h-0 flex-1">
        {!tab ? (
          p.empty
        ) : tab.kind === "graph" ? (
          p.graph ? (
            <GraphView
              graph={p.graph}
              highlight={p.highlight}
              theme={p.theme}
              onOpen={p.onGraphNode}
            />
          ) : (
            <div className="p-4">
              <Pending lines={6} label="Loading the graph" />
            </div>
          )
        ) : (
          <FileContent {...p} path={tab.path} diff={tab.kind === "diff"} />
        )}
      </div>
    </div>
  );
}

function FileContent(p: Props & { path: string; diff: boolean }) {
  const { buffers: b, path } = p;
  const value = b.value(path);
  const original = b.original(path);
  const error = b.error(path);
  const missing = value === undefined || original === undefined;
  useEffect(() => {
    if (missing && !error) void b.load(path);
  }, [b, path, missing, error]);
  if (error)
    return (
      <div className="p-4">
        <ErrorNote
          title={`Could not open ${path}.`}
          recovery="Check that the server is running, then try again."
          detail={error}
        />
      </div>
    );
  if (value === undefined || original === undefined)
    return (
      <div className="p-4">
        <Pending lines={10} label={`Opening ${path}`} />
      </div>
    );
  const lang = languageOf(path);
  if (p.diff)
    return (
      <div className="flex h-full flex-col">
        <div className="flex h-8 shrink-0 items-center gap-4 border-b border-rule px-3 text-xs text-ink-3">
          <span>Original (read-only)</span>
          <span className="ml-auto">Working copy</span>
        </div>
        <div className="min-h-0 flex-1">
          <DiffEditor
            key={path}
            original={original}
            modified={value}
            language={lang}
            theme={editorThemeId(p.theme)}
            originalModelPath={`original://${path}`}
            modifiedModelPath={`compare://${path}`}
            // @monaco-editor/react 4.7 disposes these models before the diff widget releases them on
            // unmount, which throws. Keep them, and drop any stale copy before mounting so a reopened
            // compare tab always shows current text.
            keepCurrentOriginalModel
            keepCurrentModifiedModel
            beforeMount={(monaco) => {
              for (const uri of [`original://${path}`, `compare://${path}`])
                monaco.editor.getModel(monaco.Uri.parse(uri))?.dispose();
            }}
            options={{
              readOnly: true,
              renderSideBySide: true,
              // Spacing matters in fixed-format COBOL, and "modified" must match what the diff shows.
              ignoreTrimWhitespace: false,
              fontFamily: "'JetBrains Mono Variable', ui-monospace, Menlo, monospace",
              fontSize: p.largeText ? 16 : 13,
              minimap: { enabled: false },
              automaticLayout: true,
              scrollBeyondLastLine: false,
            }}
          />
        </div>
      </div>
    );
  return (
    <Editor
      path={path}
      content={value}
      theme={p.theme}
      largeText={p.largeText}
      hazards={p.hazards.filter((h) => h.origin.file === path)}
      impactLines={[]}
      reveal={p.reveal && p.reveal.file === path ? p.reveal : null}
      symbols={p.symbols}
      onSelection={() => undefined}
      onRange={p.onRange}
      onCursor={p.onCursor}
      onAction={p.onAction}
      onChange={(v) => b.edit(path, v)}
    />
  );
}

function TabStrip(p: Props) {
  const close = (e: MouseEvent, id: string) => {
    e.stopPropagation();
    p.onClose(id);
  };
  const activeTab = p.active ? parseTabId(p.active) : null;
  const activePath = activeTab && activeTab.kind !== "graph" ? activeTab.path : null;
  return (
    <div className="flex h-9 shrink-0 items-stretch border-b border-rule bg-sunken">
      <div role="tablist" aria-label="Open editors" className="flex min-w-0 flex-1 overflow-x-auto">
        {p.tabs.map((id) => {
          const t = parseTabId(id);
          if (!t) return null;
          const on = id === p.active;
          const dirty = t.kind === "file" && p.buffers.modified.has(t.path);
          return (
            <div
              key={id}
              role="tab"
              aria-selected={on}
              tabIndex={on ? 0 : -1}
              title={t.kind === "graph" ? "Dependency graph" : t.path}
              onClick={() => p.onSelect(id)}
              onAuxClick={(e) => e.button === 1 && close(e, id)}
              onKeyDown={(e) => e.key === "Enter" && p.onSelect(id)}
              className={`group flex shrink-0 cursor-pointer items-center gap-1.5 border-r border-rule pr-1 pl-3 text-sm ${
                on
                  ? "bg-surface text-ink shadow-[inset_0_2px_0_var(--c-accent)]"
                  : "text-ink-3 hover:text-ink"
              }`}
            >
              {t.kind === "graph" ? <Waypoints size={14} strokeWidth={1.75} aria-hidden /> : null}
              {t.kind === "diff" ? (
                <GitCompareArrows size={14} strokeWidth={1.75} aria-hidden />
              ) : null}
              <span className={`font-mono text-[13px] ${dirty ? "text-warn" : ""}`}>
                {tabTitle(t)}
              </span>
              <span className="relative flex size-6 items-center justify-center">
                {dirty ? (
                  <span
                    aria-label="Modified"
                    className="absolute size-2 rounded-full bg-warn group-hover:hidden"
                  />
                ) : null}
                <button
                  type="button"
                  aria-label={`Close ${tabTitle(t)}`}
                  onClick={(e) => close(e, id)}
                  className={`flex size-6 items-center justify-center rounded-sm hover:bg-accent-tint ${dirty ? "invisible group-hover:visible" : on ? "" : "invisible group-hover:visible"}`}
                >
                  <X size={14} strokeWidth={1.75} aria-hidden />
                </button>
              </span>
            </div>
          );
        })}
      </div>
      {activePath ? (
        <div className="flex shrink-0 items-center gap-0.5 px-1">
          <IconButton
            label="Compare with original"
            icon={GitCompareArrows}
            size={28}
            onClick={() => p.onCompare(activePath)}
          />
          <IconButton
            label="Discard local edits"
            icon={Undo2}
            size={28}
            disabled={!p.buffers.local.has(activePath)}
            onClick={() => p.buffers.revert(activePath)}
          />
        </div>
      ) : null}
    </div>
  );
}
