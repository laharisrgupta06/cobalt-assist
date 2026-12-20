/**
 * Display preferences: theme (light / dark / follow the system) and Large text for screen recordings.
 * Stored in localStorage and applied to <html> as `data-theme`, palette variables and a root font scale.
 */
import { useCallback, useEffect, useState } from "react";
import { applyPalette, type Theme } from "./palette";

export type ThemePref = Theme | "system";

export interface DisplayPrefs {
  theme: ThemePref;
  largeText: boolean;
}

// New key: the earlier UI saved "light" on every load, which would hide the dark default.
const KEY = "ide.display";
export const DEFAULT_PREFS: DisplayPrefs = { theme: "dark", largeText: false };

/** The theme to render for a preference, given whether the system asks for dark. */
export function resolveTheme(pref: ThemePref, systemDark: boolean): Theme {
  if (pref === "system") return systemDark ? "dark" : "light";
  return pref;
}

/** Parses stored preferences, falling back to defaults for anything missing or malformed. */
export function parsePrefs(raw: string | null): DisplayPrefs {
  if (!raw) return DEFAULT_PREFS;
  try {
    const v = JSON.parse(raw) as Partial<DisplayPrefs>;
    const theme: ThemePref =
      v.theme === "light" || v.theme === "dark" || v.theme === "system"
        ? v.theme
        : DEFAULT_PREFS.theme;
    return { theme, largeText: v.largeText === true };
  } catch {
    return DEFAULT_PREFS;
  }
}

const systemDark = (): boolean =>
  typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;

/** Applies a resolved theme and text scale to the document root. */
export function applyDisplay(theme: Theme, largeText: boolean): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  root.classList.toggle("large-text", largeText);
  applyPalette(root, theme);
}

/** Reads stored preferences and applies them before the first render (no flash of the wrong theme). */
export function bootDisplay(): void {
  const prefs = parsePrefs(localStorage.getItem(KEY));
  applyDisplay(resolveTheme(prefs.theme, systemDark()), prefs.largeText);
}

export function useDisplayPrefs() {
  const [prefs, setPrefs] = useState<DisplayPrefs>(() => parsePrefs(localStorage.getItem(KEY)));
  const [sysDark, setSysDark] = useState(systemDark);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = (e: MediaQueryListEvent) => setSysDark(e.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  const theme = resolveTheme(prefs.theme, sysDark);
  useEffect(() => {
    applyDisplay(theme, prefs.largeText);
    localStorage.setItem(KEY, JSON.stringify(prefs));
  }, [theme, prefs]);

  const update = useCallback(
    (patch: Partial<DisplayPrefs>) => setPrefs((p) => ({ ...p, ...patch })),
    [],
  );
  return { prefs, theme, update };
}
