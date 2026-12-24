/**
 * The keyboard shortcuts that work today (start panel and the Ctrl+/ sheet), and quick-open ranking.
 * On macOS, Cmd works in place of Ctrl.
 */
export const SHORTCUTS: [string, string][] = [
  ["Ctrl+K", "Edit the selection with AI"],
  ["Alt+Enter / Esc", "Accept / reject an AI proposal"],
  ["Ctrl+L", "Focus the AI assistant"],
  ["Ctrl+Shift+E", "Explain the selection"],
  ["Ctrl+Shift+I", "Impact of the selected lines"],
  ["Ctrl+Shift+T", "Generate tests for the selection"],
  ["F12", "Go to definition"],
  ["Ctrl+S", "Save all edited files"],
  ["Ctrl+P", "Open a file by name"],
  ["Ctrl+Shift+F", "Search the project"],
  ["Ctrl+B", "Toggle the sidebar"],
  ["Ctrl+J", "Toggle the panel"],
  ["Ctrl+/", "Show these shortcuts"],
];

/** Lower rank is better: name starts with the query, name contains it, path contains it, letters in order. */
function rank(q: string, path: string): number | null {
  const p = path.toLowerCase();
  const name = p.slice(p.lastIndexOf("/") + 1);
  if (name.startsWith(q)) return 0;
  if (name.includes(q)) return 1;
  if (p.includes(q)) return 2;
  let i = 0;
  for (const c of p) if (c === q[i]) i += 1;
  return i === q.length ? 3 : null;
}

/** Files matching `query` (case-insensitive), best first; all files in order when the query is empty. */
export function rankFiles(query: string, paths: readonly string[], limit = 30): string[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, "");
  if (!q) return paths.slice(0, limit);
  return paths
    .map((path) => ({ path, r: rank(q, path) }))
    .filter((x): x is { path: string; r: number } => x.r !== null)
    .sort((a, b) => a.r - b.r || a.path.length - b.path.length || a.path.localeCompare(b.path))
    .slice(0, limit)
    .map((x) => x.path);
}
