/**
 * Open editor tabs and the active one (persisted per project), plus the line range to reveal after
 * opening a file.
 */
import { useCallback, useState } from "react";
import { currentProject } from "../api/client";
import { usePersistentState } from "../ui/usePersistentState";
import { closeTab, openTab, parseTabId, type Tab, tabId } from "./tabs";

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

export function useEditorTabs() {
  const [tabs, setTabs] = usePersistentState<string[]>(`ide.tabs${suffix}`, [], isTabs);
  const [active, setActive] = usePersistentState<string | null>(
    `ide.activeTab${suffix}`,
    null,
    isActive,
  );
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
