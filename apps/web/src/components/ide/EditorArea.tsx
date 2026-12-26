/**
 * Central workspace: the tab strip and the active tab. A file tab is the editable working copy; a compare
 * tab shows the original next to the working copy; the graph tab is the dependency graph.
 */
import { GitCompareArrows, Scale, Undo2, Waypoints, X } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { Hazard } from "../../api/types";
import { parseTabId, tabTitle } from "../../ide/tabs";
import { languageOf } from "../../ide/tree";
import type { SymbolIndex } from "../../symbols";
import type { Theme } from "../../theme/palette";
import { ErrorNote } from "../../ui/ErrorNote";
import { Pending } from "../../ui/Feedback";
import { IconButton } from "../../ui/IconButton";
import {
  Editor,
  type EditorAction,
  type EditorRange,
  type LineRange,
  type MonacoEditorInstance,
} from "../Editor";
import type { Cursor } from "../StatusBar";
import { CompareView } from "./CompareView";
import { InlineLayer, type InlineAccess } from "./InlineLayer";
import type { LineDiagnostic } from "../../ide/diagnostics";
import { monaco } from "../../monaco/setup";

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
  /** Body of the graph tab. */
  graph: ReactNode;
  empty: ReactNode;
  inline: InlineAccess;
  /** Shown above the editor (the proposal under review). */
  banner: ReactNode;
  /** Body of the business impact review tab. */
  policy: ReactNode;
  /** Compiler diagnostics for a file's current text (empty when they would not line up). */
  diagnostics: (path: string, value: string) => LineDiagnostic[];
}

export function EditorArea(p: Props) {
  const tab = p.active ? parseTabId(p.active) : null;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
      {p.tabs.length ? <TabStrip {...p} /> : null}
      {p.banner}
      <div className="relative min-h-0 flex-1">
        {!tab ? (
          p.empty
        ) : tab.kind === "policy" ? (
          p.policy
        ) : tab.kind === "graph" ? (
          p.graph
        ) : (
          <FileContent {...p} path={tab.path} mode={tab.kind} />
        )}
      </div>
    </div>
  );
}

function FileContent(p: Props & { path: string; mode: "file" | "diff" | "review" }) {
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
  if (p.mode === "diff")
    return (
      <CompareView
        scheme="compare"
        path={path}
        language={lang}
        left={{ label: "Original (read-only)", text: original }}
        right={{ label: "Working copy", text: value }}
        theme={p.theme}
        largeText={p.largeText}
      />
    );
  if (p.mode === "review") {
    const proposed = p.inline.pending?.changes[path];
    if (proposed === undefined)
      return (
        <p className="p-4 text-sm text-ink-3">
          No AI proposal for {path} is under review. Proposals appear here after Ctrl+K or /edit.
        </p>
      );
    return (
      <CompareView
        scheme="proposal"
        path={path}
        language={lang}
        left={{ label: "Working copy", text: value }}
        right={{ label: "AI proposal (not applied)", text: proposed }}
        theme={p.theme}
        largeText={p.largeText}
      />
    );
  }
  return <EditableFile {...p} path={path} value={value} />;
}

/** The working-copy editor plus its inline AI layer; owns the Monaco instance it was given. */
function EditableFile(p: Props & { path: string; value: string }) {
  const [editor, setEditor] = useState<MonacoEditorInstance | null>(null);
  const marks = p.diagnostics(p.path, p.value);
  const markKey = JSON.stringify(marks);
  useEffect(() => {
    const model = editor?.getModel();
    if (!model) return;
    monaco.editor.setModelMarkers(
      model,
      "cobc",
      marks.map((d) => ({
        severity:
          d.severity === "error"
            ? monaco.MarkerSeverity.Error
            : d.severity === "warning"
              ? monaco.MarkerSeverity.Warning
              : monaco.MarkerSeverity.Info,
        message: d.message,
        startLineNumber: d.line,
        endLineNumber: d.line,
        startColumn: 8,
        endColumn: model.getLineMaxColumn(Math.min(d.line, model.getLineCount())),
      })),
    );
    // marks is described by markKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, markKey]);
  const { buffers: b, path } = p;
  return (
    <>
      <Editor
        path={path}
        content={p.value}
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
        onEditor={setEditor}
      />
      <InlineLayer editor={editor} path={path} a={p.inline} />
    </>
  );
}

function TabStrip(p: Props) {
  const close = (e: MouseEvent, id: string) => {
    e.stopPropagation();
    p.onClose(id);
  };
  // With many files open, bring the active tab into view.
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    // The observer also runs once at the start.
    const observer = new ResizeObserver(() =>
      el
        .querySelector('[aria-selected="true"]')
        ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [p.active, p.tabs.length]);
  const activeTab = p.active ? parseTabId(p.active) : null;
  const activePath = activeTab && "path" in activeTab ? activeTab.path : null;
  return (
    <div className="flex h-9 shrink-0 items-stretch border-b border-rule bg-sunken">
      <div
        ref={strip}
        role="tablist"
        aria-label="Open editors"
        // No scrollbar: it would cover the names. The wheel scrolls sideways instead.
        onWheel={(e) => {
          if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY;
        }}
        className="flex min-w-0 flex-1 overflow-x-auto"
        style={{ scrollbarWidth: "none" }}
      >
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
              title={t.kind === "graph" || t.kind === "policy" ? tabTitle(t) : t.path}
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
              {t.kind === "policy" ? <Scale size={14} strokeWidth={1.75} aria-hidden /> : null}
              {t.kind === "diff" || t.kind === "review" ? (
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
