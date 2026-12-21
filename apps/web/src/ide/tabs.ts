/**
 * Editor tabs. A tab is a working-copy file, a comparison of a file with its original, or the dependency
 * graph. Ids are stable strings so tabs can be persisted and compared.
 */
export type Tab =
  | { kind: "file"; path: string }
  | { kind: "diff"; path: string }
  | { kind: "review"; path: string }
  | { kind: "graph" }
  | { kind: "policy" };

export const tabId = (t: Tab): string =>
  t.kind === "graph" || t.kind === "policy" ? t.kind : `${t.kind}:${t.path}`;

export function parseTabId(id: string): Tab | null {
  if (id === "graph") return { kind: "graph" };
  if (id === "policy") return { kind: "policy" };
  const i = id.indexOf(":");
  const kind = id.slice(0, i);
  const path = id.slice(i + 1);
  if (i < 0 || !path) return null;
  return kind === "file" || kind === "diff" || kind === "review" ? { kind, path } : null;
}

export function tabTitle(t: Tab): string {
  if (t.kind === "graph") return "Dependency graph";
  if (t.kind === "policy") return "Business impact review";
  const name = t.path.split("/").pop() ?? t.path;
  if (t.kind === "diff") return `${name} ↔ original`;
  return t.kind === "review" ? `${name} ↔ AI proposal` : name;
}

/** Open `t` after the active tab (or at the end); returns the new list and the id to activate. */
export function openTab(tabs: readonly string[], active: string | null, t: Tab): string[] {
  const id = tabId(t);
  if (tabs.includes(id)) return [...tabs];
  const at = active ? tabs.indexOf(active) : -1;
  const next = [...tabs];
  next.splice(at < 0 ? next.length : at + 1, 0, id);
  return next;
}

/** Close `id`; returns the remaining tabs and the tab to activate (its right neighbour, else left). */
export function closeTab(
  tabs: readonly string[],
  active: string | null,
  id: string,
): { tabs: string[]; active: string | null } {
  const i = tabs.indexOf(id);
  if (i < 0) return { tabs: [...tabs], active };
  const next = tabs.filter((t) => t !== id);
  if (active !== id) return { tabs: next, active };
  return { tabs: next, active: next[i] ?? next[i - 1] ?? null };
}
