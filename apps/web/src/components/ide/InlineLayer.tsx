/**
 * Inline AI editing on one Monaco editor: the editor actions (Ctrl+K edit, Ctrl+Shift+T tests,
 * Alt+Enter accept, Esc reject; all in the context menu), the Ctrl+K prompt under the selection, and
 * the in-place preview of a proposal for this file.
 */
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { ProposalV1 } from "../../api/v1";
import type { Selection } from "../../chat/reducer";
import { splitLines } from "../../ide/lineDiff";
import { hunksFor } from "../../ide/proposals";
import type { Prompt } from "../../ide/useProposals";
import { showPreview, useLineWidget } from "../../monaco/inlineWidgets";
import { trimSelection } from "../../ide/selection";
import { ctrlKeys } from "../../monaco/keys";
import { monaco } from "../../monaco/setup";
import type { MonacoEditorInstance as Ed } from "../Editor";
import { InlinePrompt } from "./InlinePrompt";

export interface InlineAccess {
  prompt: Prompt | null;
  /** Phase label while an inline request runs. */
  running: string | null;
  error: string | null;
  disabled: string | null;
  pending: ProposalV1 | null;
  conflicts: string[];
  localEdits: ReadonlySet<string>;
  onPrompt: (file: string, selection: Selection) => void;
  onTests: (file: string, selection: Selection) => void;
  onSubmit: (instruction: string) => void;
  onStop: () => void;
  onClose: () => void;
  onAccept: () => void;
  onReject: () => void;
}

const REVIEW_KEYS =
  "cobaltProposalPending && !suggestWidgetVisible && !findWidgetVisible && !renameInputVisible";

/** The selection, or the whole current line when nothing is selected. */
function selectionOf(editor: monaco.editor.ICodeEditor): Selection | null {
  const s = editor.getSelection();
  const model = editor.getModel();
  if (!s || !model) return null;
  if (!s.isEmpty())
    return trimSelection(
      {
        startLine: s.startLineNumber,
        startColumn: s.startColumn,
        endLine: s.endLineNumber,
        endColumn: s.endColumn,
      },
      (n) => model.getLineLength(n),
    );
  const line = s.positionLineNumber;
  return {
    startLine: line,
    startColumn: 1,
    endLine: line,
    endColumn: model.getLineMaxColumn(line),
  };
}

export function InlineLayer({
  editor,
  path,
  a,
}: {
  editor: Ed | null;
  path: string;
  a: InlineAccess;
}) {
  const live = useRef({ a, path });
  live.current = { a, path };

  // Editor actions, once per editor instance; they read the current props through `live`.
  const pendingKey = useRef<monaco.editor.IContextKey<boolean> | null>(null);
  useEffect(() => {
    if (!editor) return;
    pendingKey.current = editor.createContextKey("cobaltProposalPending", false);
    const actions = [
      editor.addAction({
        id: "cobalt.inlineEdit",
        label: "CobaltAssist: Edit with AI",
        contextMenuGroupId: "cobalt",
        contextMenuOrder: 0,
        keybindings: ctrlKeys(monaco.KeyCode.KeyK),
        run: (ed) => {
          const s = selectionOf(ed);
          if (s) live.current.a.onPrompt(live.current.path, s);
        },
      }),
      editor.addAction({
        id: "cobalt.tests",
        label: "CobaltAssist: Generate tests",
        contextMenuGroupId: "cobalt",
        contextMenuOrder: 2.5,
        keybindings: ctrlKeys(monaco.KeyCode.KeyT, true),
        run: (ed) => {
          const s = selectionOf(ed);
          if (s) live.current.a.onTests(live.current.path, s);
        },
      }),
      editor.addAction({
        id: "cobalt.accept",
        label: "CobaltAssist: Accept AI proposal",
        contextMenuGroupId: "cobalt-review",
        contextMenuOrder: 1,
        precondition: "cobaltProposalPending",
        keybindings: [monaco.KeyMod.Alt | monaco.KeyCode.Enter],
        keybindingContext: "cobaltProposalPending",
        run: () => live.current.a.onAccept(),
      }),
      editor.addAction({
        id: "cobalt.reject",
        label: "CobaltAssist: Reject AI proposal",
        contextMenuGroupId: "cobalt-review",
        contextMenuOrder: 2,
        precondition: "cobaltProposalPending",
        keybindings: [monaco.KeyCode.Escape],
        keybindingContext: REVIEW_KEYS,
        run: () => live.current.a.onReject(),
      }),
    ];
    return () => actions.forEach((x) => x.dispose());
  }, [editor]);

  const proposal = a.pending && path in a.pending.changes ? a.pending : null;
  useEffect(() => {
    pendingKey.current?.set(!!a.pending);
  }, [a.pending, editor]);

  // In-place preview, only while the editor shows exactly the text the proposal was made from.
  const conflicted = a.conflicts.includes(path);
  useEffect(() => {
    if (!editor || !proposal || conflicted) return;
    const after = proposal.changes[path];
    if (after === undefined) return;
    return showPreview(editor, hunksFor(proposal, path), splitLines(after));
  }, [editor, proposal, path, conflicted]);

  const prompt = a.prompt && a.prompt.file === path ? a.prompt : null;
  const node = useLineWidget(
    editor,
    prompt ? prompt.selection.endLine : null,
    "cobalt.inlinePrompt",
  );
  if (!node || !prompt) return null;
  return createPortal(
    <InlinePrompt
      key={prompt.nonce}
      file={path}
      startLine={prompt.selection.startLine}
      endLine={prompt.selection.endLine}
      running={a.running}
      error={a.error}
      localEdits={a.localEdits.has(path)}
      disabled={a.disabled}
      onSubmit={a.onSubmit}
      onStop={a.onStop}
      onClose={() => {
        a.onClose();
        editor?.focus();
      }}
    />,
    node,
  );
}
