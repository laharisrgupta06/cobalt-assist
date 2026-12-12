/**
 * Monaco themes for the light and dark palettes. Syntax colours stay inside the world's inks; keywords are
 * navy, PIC strings teal, level numbers copybook brown. No bold: the app uses three weights only.
 */
import type * as Monaco from "monaco-editor";
import { PALETTE, type Theme } from "../theme/palette";

export const editorThemeId = (theme: Theme): string => `cobalt-${theme}`;

const SYNTAX: Record<Theme, Record<string, string>> = {
  light: {
    comment: "5a6a5e",
    muted: "8a887f",
    keyword: "1f3a6b",
    constant: "6b4a8a",
    pic: "1f5f5b",
    level: "7a5418",
    number: "2b6a3c",
    string: "8a4b12",
  },
  dark: {
    comment: "93a99a",
    muted: "66718a",
    keyword: "9db9ee",
    constant: "c9a7e8",
    pic: "79c9bf",
    level: "ddb06a",
    number: "86d39f",
    string: "e6a46a",
  },
};

const hex = (c: string): string => c.replace("#", "");

export function registerEditorThemes(monaco: typeof Monaco): void {
  for (const theme of ["light", "dark"] as const) {
    const p = PALETTE[theme];
    const s = SYNTAX[theme];
    monaco.editor.defineTheme(editorThemeId(theme), {
      base: theme === "dark" ? "vs-dark" : "vs",
      inherit: true,
      rules: [
        { token: "comment", foreground: s.comment, fontStyle: "italic" },
        { token: "comment.ident", foreground: s.muted },
        { token: "comment.debug", foreground: s.comment },
        { token: "sequence", foreground: s.muted },
        { token: "keyword", foreground: s.keyword },
        { token: "constant", foreground: s.constant },
        { token: "type.pic", foreground: s.pic },
        { token: "number.level", foreground: s.level },
        { token: "number", foreground: s.number },
        { token: "string", foreground: s.string },
        { token: "identifier", foreground: hex(p.ink) },
      ],
      colors: {
        "editor.background": p.surface,
        "editor.foreground": p.ink,
        "editorLineNumber.foreground": p.ink3,
        "editorLineNumber.activeForeground": p.ink,
        "editorRuler.foreground": p.rule,
        "editor.lineHighlightBackground": theme === "dark" ? "#18233a" : "#f6f4ed",
        "editor.lineHighlightBorder": "#00000000",
        "editor.selectionBackground": p.accentTint,
        "editor.inactiveSelectionBackground": p.accentTint,
        "editorCursor.foreground": p.accent,
        "editorGutter.background": p.surface,
        "editorWidget.background": p.surface,
        "editorWidget.border": p.ruleStrong,
        "editorHoverWidget.background": p.surface,
        "editorHoverWidget.foreground": p.ink,
        "editorHoverWidget.border": p.ruleStrong,
        "menu.background": p.surface,
        "menu.foreground": p.ink,
        "menu.selectionBackground": p.accentTint,
        "menu.selectionForeground": p.ink,
        "scrollbarSlider.background": `${p.ruleStrong}66`,
        "scrollbarSlider.hoverBackground": `${p.ruleStrong}99`,
        focusBorder: p.accent,
      },
    });
  }
}
