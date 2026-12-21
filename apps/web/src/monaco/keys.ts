/**
 * Keybindings for the brief's "Ctrl+…" shortcuts. CtrlCmd is Ctrl on Windows/Linux and Cmd on macOS;
 * on macOS the real Ctrl key is bound too (it would otherwise run Monaco's Emacs-style defaults, e.g.
 * Ctrl+K deletes to the end of the line). WinCtrl is the Windows key elsewhere, so it is Mac-only.
 */
import { monaco } from "./setup";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** `Ctrl+[Shift+]key` as the brief writes it, with Cmd as an alternative on macOS. */
export function ctrlKeys(key: monaco.KeyCode, shift = false): number[] {
  const s = shift ? monaco.KeyMod.Shift : 0;
  return [monaco.KeyMod.CtrlCmd | s | key, ...(isMac ? [monaco.KeyMod.WinCtrl | s | key] : [])];
}
