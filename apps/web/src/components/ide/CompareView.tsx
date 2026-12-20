/**
 * Read-only side-by-side comparison (original vs working copy, or working copy vs an AI proposal).
 */
import { DiffEditor } from "@monaco-editor/react";
import { editorThemeId } from "../../monaco/themes";
import type { Theme } from "../../theme/palette";

interface Props {
  /** Distinguishes the two models from other views of the same file. */
  scheme: string;
  path: string;
  language: string;
  left: { label: string; text: string };
  right: { label: string; text: string };
  theme: Theme;
  largeText: boolean;
}

export function CompareView(p: Props) {
  const leftUri = `${p.scheme}-a://${p.path}`;
  const rightUri = `${p.scheme}-b://${p.path}`;
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-8 shrink-0 items-center gap-4 border-b border-rule px-3 text-xs text-ink-3">
        <span>{p.left.label}</span>
        <span className="ml-auto">{p.right.label}</span>
      </div>
      <div className="min-h-0 flex-1">
        <DiffEditor
          // Monaco mounts its context menu beside .monaco-editor; this class gives it the theme colours.
          className="monaco-component"
          key={`${p.scheme}:${p.path}`}
          original={p.left.text}
          modified={p.right.text}
          language={p.language}
          theme={editorThemeId(p.theme)}
          originalModelPath={leftUri}
          modifiedModelPath={rightUri}
          // @monaco-editor/react 4.7 disposes these models before the diff widget releases them on
          // unmount, which throws. Keep them, and drop any stale copy before mounting so a reopened
          // view always shows current text.
          keepCurrentOriginalModel
          keepCurrentModifiedModel
          beforeMount={(monaco) => {
            for (const uri of [leftUri, rightUri])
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
}
