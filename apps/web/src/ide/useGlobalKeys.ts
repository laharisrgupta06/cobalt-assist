/**
 * IDE-wide shortcuts, handled in the capture phase so they also work while Monaco has focus. Keys that
 * belong to the editor (Ctrl+K, Ctrl+Shift+E/I/T, F12, Alt+Enter, Esc) are Monaco actions instead;
 * Alt+Enter is also handled here when focus is outside the editor and any text field. Ctrl+P (quick open)
 * replaces the browser's print; Ctrl+/ (shortcut sheet) is free because COBOL has no comment toggle here.
 * Ctrl+S (save all) always replaces the browser's save-page dialog, even with nothing to save; it
 * waits a moment so a letter typed just before it is saved too.
 */
import { useEffect, useRef } from "react";

export interface GlobalKeys {
  focusChat: () => void;
  toggleSidebar: () => void;
  togglePanel: () => void;
  search: () => void;
  quickOpen: () => void;
  shortcuts: () => void;
  save: () => void;
  /** Returns false when there is nothing to accept. */
  accept: () => boolean;
}

const inField = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.closest(".monaco-editor") !== null ||
    t.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

export function useGlobalKeys(keys: GlobalKeys) {
  const live = useRef(keys);
  live.current = keys;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const k = live.current;
      const act = (f: () => unknown) => {
        e.preventDefault();
        e.stopPropagation();
        f();
      };
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key === "Enter") {
        if (!inField(e.target) && k.accept()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "l" && !e.shiftKey) act(k.focusChat);
      else if (key === "b" && !e.shiftKey) act(k.toggleSidebar);
      else if (key === "j" && !e.shiftKey) act(k.togglePanel);
      else if (key === "f" && e.shiftKey) act(k.search);
      else if (key === "p" && !e.shiftKey) act(k.quickOpen);
      else if (key === "/" || e.code === "Slash") act(k.shortcuts);
      else if (key === "s" && !e.shiftKey) act(() => setTimeout(() => live.current.save(), 50));
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, []);
}
