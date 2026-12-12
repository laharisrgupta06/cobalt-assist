import { useEffect, useRef } from "react";
import { monaco } from "../monaco/setup";
import { COBOL_ID } from "../monaco/cobol-language";
import { editorThemeId } from "../monaco/themes";
import type { Theme } from "../theme/palette";

interface Props {
  original: string;
  modified: string;
  theme: Theme;
  readOnly: boolean;
  line?: number | undefined;
  onEdit: (text: string) => void;
}
// Keyed by file and candidate revision. Preserve undo history across keystrokes.
export function CandidateDiff(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);
  const initial = useRef(props);
  useEffect(() => {
    const { original, modified, onEdit } = initial.current;
    const diff = monaco.editor.createDiffEditor(host.current!, {
      automaticLayout: true,
      renderSideBySide: false,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      fontSize: 13,
    });
    editor.current = diff;
    const before = monaco.editor.createModel(original, COBOL_ID);
    const after = monaco.editor.createModel(modified, COBOL_ID);
    // StrictMode immediately disposes the first mount. Only start a diff for a live editor.
    queueMicrotask(() => {
      if (editor.current !== diff) return;
      diff.setModel({ original: before, modified: after });
      const line = initial.current.line;
      if (line) {
        const pane = diff.getModifiedEditor();
        pane.setPosition({ lineNumber: line, column: 1 });
        pane.revealLineInCenter(line);
        pane.focus();
      }
    });
    const listener = after.onDidChangeContent(() => onEdit(after.getValue()));
    return () => {
      listener.dispose();
      diff.setModel(null);
      diff.dispose();
      before.dispose();
      after.dispose();
      editor.current = null;
    };
  }, []);
  useEffect(() => {
    editor.current?.updateOptions({ readOnly: props.readOnly });
  }, [props.readOnly]);
  useEffect(() => monaco.editor.setTheme(editorThemeId(props.theme)), [props.theme]);
  return <div className="h-[55vh] border border-rule" ref={host} />;
}
