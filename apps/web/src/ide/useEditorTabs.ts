/**
 * Open editor tabs and the active one (persisted per project), plus the line range to reveal after
 * opening a file.
 */
import { useCallback, useEffect, useState } from "react";
import { currentProject } from "../api/client";
import { usePersistentState } from "../ui/usePersistentState";
import { closeMissing, closeTab, openTab, parseTabId, retargetTabs, type Tab, tabId } from "./tabs";

const isTabs = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string" && parseTabId(x) !== null);
const isActive = (v: unknown): v is string | null =>
  v === null || (typeof v === "string" && parseTabId(v) !== null);

export interface Reveal {
  file: string;
  start: number;
  end: number;
  nonce: number;
}

// The default (payroll) project keeps the original keys, so existing tabs survive the upgrade.
const suffix = currentProject ? `.${currentProject}` : "";
const TABS = `ide.tabs${suffix}`;
const ACTIVE = `ide.activeTab${suffix}`;

/**
 * Updates the stored tabs just before a page reload: `from` was renamed to `to`, or deleted (`to` null).
 * With no `from`, `to` is a new file, which opens.
 */
export function retargetStoredTabs(from: string | null, to: string | null) {
  const read = <T>(key: string, valid: (v: unknown) => v is T, none: T): T => {
    try {
      const v: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
      return valid(v) ? v : none;
    } catch {
      return none;
    }
  };
  let tabs = read(TABS, isTabs, []);
  let active = read(ACTIVE, isActive, null);
  if (from !== null) ({ tabs, active } = retargetTabs(tabs, active, from, to));
  else if (to !== null) {
    const tab: Tab = { kind: "file", path: to };
    tabs = openTab(tabs, active, tab);
    active = tabId(tab);
  }
  localStorage.setItem(TABS, JSON.stringify(tabs));
  localStorage.setItem(ACTIVE, JSON.stringify(active));
}

/** `files` is what the project holds now, unsaved new files included; null while that is not known. */
export function useEditorTabs(files: readonly { path: string }[] | null) {
  const [tabs, setTabs] = usePersistentState<string[]>(TABS, [], isTabs);
  const [active, setActive] = usePersistentState<string | null>(ACTIVE, null, isActive);
  const [reveal, setReveal] = useState<Reveal | null>(null);

  const show = useCallback(
    (t: Tab) => {
      setTabs((ts) => openTab(ts, active, t));
      setActive(tabId(t));
    },
    [active, setActive, setTabs],
  );

  const openFile = useCallback(
    (path: string, line?: number, end?: number) => {
      show({ kind: "file", path });
      if (line) setReveal({ file: path, start: line, end: end ?? line, nonce: Date.now() });
    },
    [show],
  );

  const close = useCallback(
    (id: string) => {
      const r = closeTab(tabs, active, id);
      setTabs(r.tabs);
      setActive(r.active);
    },
    [tabs, active, setTabs, setActive],
  );

  // A deleted, undone or restored file takes its tabs with it.
  useEffect(() => {
    if (!files) return;
    const r = closeMissing(tabs, active, (path) => files.some((f) => f.path === path));
    if (r.tabs.length === tabs.length) return;
    setTabs(r.tabs);
    setActive(r.active);
  }, [files, tabs, active, setTabs, setActive]);

  const current = active ? parseTabId(active) : null;
  return {
    tabs,
    active,
    setActive,
    show,
    openFile,
    close,
    reveal,
    /** The file shown in the active tab (file or compare tab), if any. */
    currentFile: current && "path" in current ? current.path : null,
    currentKind: current?.kind ?? null,
  };
}
