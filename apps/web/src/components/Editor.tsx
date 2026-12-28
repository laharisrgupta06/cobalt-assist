/**
 * Monaco view of one workspace file: COBOL highlighting, column guides (7, 8, 12, 72), hazard and impact
 * markers, citation reveal, data dictionary hovers and right-click actions. Read-only unless `onChange`
 * is given (the IDE's editable working copy); each path keeps its own model and undo history.
 */
import MonacoEditor, { type OnMount } from "@monaco-editor/react";
import { useEffect, useRef, useState } from "react";
import type { Hazard } from "../api/types";
import { COBOL_ID } from "../monaco/cobol-language";
import { columnZone } from "../monaco/columns";
import { ctrlKeys } from "../monaco/keys";
import { monaco } from "../monaco/setup";
import { editorThemeId } from "../monaco/themes";
import { symbolMarkdown, type SymbolIndex } from "../symbols";
import { PALETTE, type Theme } from "../theme/palette";
import { ColumnRuler } from "./ColumnRuler";
import type { Cursor } from "./StatusBar";

export interface LineRange {
  start: number;
  end: number;
}

export type EditorAction =
  | { kind: "explain"; file: string; range: LineRange }
  | { kind: "impact"; file: string; range: LineRange }
  | { kind: "symbol"; id: string }
  | { kind: "definition"; file: string; line: number };

interface Props {
  path: string;
  content: string;
  theme: Theme;
  largeText: boolean;
  hazards: Hazard[];
  impactLines: number[];
  reveal: (LineRange & { nonce: number }) | null;
  symbols: SymbolIndex | null;
  onSelection: (range: LineRange | null) => void;
  onCursor: (c: Cursor) => void;
  onAction: (a: EditorAction) => void;
  /** Makes the editor editable; called with the full text after each edit. */
  onChange?: (value: string) => void;
  /** The exact selection (1-based, end column exclusive), or null when empty. */
  onRange?: (r: EditorRange | null) => void;
  /** Gives the IDE the Monaco instance for its own actions, widgets and decorations. */
  onEditor?: (editor: MonacoEditorInstance) => void;
}

export interface EditorRange {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
}

type Ed = Parameters<OnMount>[0];
export type MonacoEditorInstance = Ed;

export function Editor(props: Props) {
  const ed = useRef<Ed | null>(null);
  const live = useRef(props);
  live.current = props;
  const hazardDeco = useRef<string[]>([]);
  const impactDeco = useRef<string[]>([]);
  const revealDeco = useRef<string[]>([]);
  // Monaco mounts asynchronously; effects below re-run once it is ready.
  const [ready, setReady] = useState(0);
  const [cursor, setCursor] = useState<Cursor | null>(null);

  const isCobol = /\.(cbl|cob|cpy)$/i.test(props.path);

  const onMount: OnMount = (editor) => {
    ed.current = editor;
    setReady((n) => n + 1);
    live.current.onEditor?.(editor);
    editor.onDidChangeCursorPosition((e) => {
      const c = { line: e.position.lineNumber, column: e.position.column };
      setCursor(c);
      live.current.onCursor(c);
    });
    editor.onDidChangeCursorSelection((e) => {
      const s = e.selection;
      live.current.onRange?.(
        s.isEmpty()
          ? null
          : {
              startLine: s.startLineNumber,
              startColumn: s.startColumn,
              endLine: s.endLineNumber,
              endColumn: s.endColumn,
            },
      );
      live.current.onSelection(
        s.isEmpty()
          ? null
          : {
              start: s.startLineNumber,
              end:
                s.endColumn === 1 && s.endLineNumber > s.startLineNumber
                  ? s.endLineNumber - 1
                  : s.endLineNumber,
            },
      );
    });
    const rangeOf = (): LineRange | null => {
      const s = editor.getSelection();
      const pos = editor.getPosition();
      if (s && !s.isEmpty()) return { start: s.startLineNumber, end: s.endLineNumber };
      return pos ? { start: pos.lineNumber, end: pos.lineNumber } : null;
    };
    editor.addAction({
      id: "cobalt.explain",
      label: "CobaltAssist: Explain selection",
      contextMenuGroupId: "cobalt",
      contextMenuOrder: 1,
      keybindings: ctrlKeys(monaco.KeyCode.KeyE, true),
      run: () => {
        const r = rangeOf();
        if (r) live.current.onAction({ kind: "explain", file: live.current.path, range: r });
      },
    });
    editor.addAction({
      id: "cobalt.impact",
      label: "CobaltAssist: Impact of these lines",
      contextMenuGroupId: "cobalt",
      contextMenuOrder: 2,
      keybindings: ctrlKeys(monaco.KeyCode.KeyI, true),
      run: () => {
        const r = rangeOf();
        if (r) live.current.onAction({ kind: "impact", file: live.current.path, range: r });
      },
    });
    editor.addAction({
      id: "cobalt.symbol",
      label: "CobaltAssist: Show in data dictionary",
      contextMenuGroupId: "cobalt",
      contextMenuOrder: 3,
      run: () => {
        const pos = editor.getPosition();
        const word = pos ? editor.getModel()?.getWordAtPosition(pos) : null;
        const node = word ? live.current.symbols?.resolve(word.word, live.current.path) : undefined;
        if (node) live.current.onAction({ kind: "symbol", id: node.id });
      },
    });
    editor.addAction({
      id: "cobalt.definition",
      label: "Go to definition",
      contextMenuGroupId: "navigation",
      contextMenuOrder: 1,
      keybindings: [monaco.KeyCode.F12],
      run: () => {
        const pos = editor.getPosition();
        const word = pos ? editor.getModel()?.getWordAtPosition(pos) : null;
        const node = word ? live.current.symbols?.resolve(word.word, live.current.path) : undefined;
        if (node?.origin)
          live.current.onAction({
            kind: "definition",
            file: node.origin.file,
            line: node.origin.line,
          });
      },
    });
  };

  // One hover provider for the COBOL language; it reads the current props through a ref.
  useEffect(() => {
    const d = monaco.languages.registerHoverProvider(COBOL_ID, {
      provideHover: async (model, position) => {
        if (model !== ed.current?.getModel()) return null;
        const word = model.getWordAtPosition(position);
        const node = word ? live.current.symbols?.resolve(word.word, live.current.path) : undefined;
        if (!word || !node) return null;
        const info = await live.current.symbols?.load(node.id);
        if (!info) return null;
        return {
          range: new monaco.Range(
            position.lineNumber,
            word.startColumn,
            position.lineNumber,
            word.endColumn,
          ),
          contents: [{ value: symbolMarkdown(info) }],
        };
      },
    });
    return () => d.dispose();
  }, []);

  useEffect(() => {
    const e = ed.current;
    if (!e) return;
    hazardDeco.current = e.deltaDecorations(
      hazardDeco.current,
      props.hazards.map((h) => ({
        range: new monaco.Range(h.origin.line, 1, h.origin.line, 1),
        options: {
          isWholeLine: true,
          className: h.severity === "high" ? "deco-hazard-high" : "deco-hazard",
          glyphMarginClassName: h.severity === "high" ? "glyph-hazard-high" : "glyph-hazard",
          glyphMarginHoverMessage: { value: `**${h.kind}** (${h.severity})\n\n${h.message}` },
          overviewRuler: {
            color: h.severity === "high" ? PALETTE[props.theme].hazard : PALETTE[props.theme].warn,
            position: monaco.editor.OverviewRulerLane.Right,
          },
        },
      })),
    );
  }, [props.hazards, props.path, props.theme, ready]);

  useEffect(() => {
    const e = ed.current;
    if (!e) return;
    impactDeco.current = e.deltaDecorations(
      impactDeco.current,
      props.impactLines.map((l) => ({
        range: new monaco.Range(l, 1, l, 1),
        options: { isWholeLine: false, linesDecorationsClassName: "deco-impact-line" },
      })),
    );
  }, [props.impactLines, props.path, ready]);

  useEffect(() => {
    const e = ed.current;
    const r = props.reveal;
    if (!e || !r) return;
    e.revealLinesInCenter(r.start, r.end);
    e.setPosition({ lineNumber: r.start, column: 8 });
    revealDeco.current = e.deltaDecorations(revealDeco.current, [
      {
        range: new monaco.Range(r.start, 1, r.end, 1),
        options: { isWholeLine: true, className: "deco-reveal" },
      },
    ]);
    const t = setTimeout(() => {
      revealDeco.current = ed.current?.deltaDecorations(revealDeco.current, []) ?? [];
    }, 4000);
    return () => clearTimeout(t);
  }, [props.reveal, props.path, ready]);

  // Text comes back through `content` a moment after it was typed, when more may have been typed already.
  // Writing that older text into the editor would drop the newer letters, so only text that did not come
  // from this editor (a discarded edit, an applied proposal, a reload) is written.
  const typed = useRef<string[]>([]);
  const writing = useRef(false);
  useEffect(() => {
    typed.current = [];
  }, [props.path]);
  useEffect(() => {
    const e = ed.current;
    const model = e?.getModel();
    if (!e || !model) return;
    const own = typed.current.lastIndexOf(props.content);
    if (own >= 0) {
      typed.current.splice(0, own + 1);
      return;
    }
    if (props.content === model.getValue()) return;
    typed.current = [];
    writing.current = true;
    if (e.getOption(monaco.editor.EditorOption.readOnly)) model.setValue(props.content);
    else {
      e.executeEdits("", [
        { range: model.getFullModelRange(), text: props.content, forceMoveMarkers: true },
      ]);
      e.pushUndoStop();
    }
    writing.current = false;
  }, [props.content, props.path, ready]);

  return (
    <div className="flex h-full flex-col">
      {isCobol ? (
        <ColumnRuler
          editor={ed.current}
          active={cursor ? columnZone(cursor.column).zone : null}
          key={ready}
        />
      ) : null}
      <div className="min-h-0 flex-1">
        <MonacoEditor
          // Monaco mounts its context menu beside .monaco-editor; this class gives it the theme colours.
          className="monaco-component"
          path={props.path}
          defaultValue={props.content}
          language={isCobol ? COBOL_ID : props.path.endsWith(".json") ? "json" : "plaintext"}
          theme={editorThemeId(props.theme)}
          onMount={onMount}
          onChange={(v) => {
            if (!props.onChange || v === undefined || writing.current) return;
            typed.current.push(v);
            props.onChange(v);
          }}
          options={{
            readOnly: !props.onChange,
            domReadOnly: !props.onChange,
            fontFamily: "'JetBrains Mono Variable', ui-monospace, Menlo, monospace",
            fontSize: props.largeText ? 16 : 14,
            lineHeight: props.largeText ? 26 : 22,
            minimap: { enabled: false },
            rulers: isCobol ? [6, 7, 11, 72] : [],
            glyphMargin: true,
            wordWrap: "off",
            scrollBeyondLastLine: false,
            renderWhitespace: "none",
            automaticLayout: true,
            hover: { delay: 250, sticky: true },
            padding: { top: 8 },
            fixedOverflowWidgets: true,
          }}
        />
      </div>
    </div>
  );
}
