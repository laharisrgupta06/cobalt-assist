/**
 * Unsaved edits left behind by an earlier revision. Local edits are stored per workspace revision, so when
 * another tab saves first and this one reloads, its unsaved edits no longer belong to the open revision.
 * They stay in the browser until the developer downloads or discards them; they are never applied or
 * resubmitted to a newer revision.
 */
const PREFIX = "cobalt.edits.";

export const editsKey = (scope: string) => PREFIX + scope;

export interface KeptEdits {
  key: string;
  revision: string;
  edits: Record<string, string>;
}

export function parseEdits(raw: string | null): Record<string, string> {
  try {
    const v: unknown = JSON.parse(raw ?? "{}");
    if (typeof v !== "object" || v === null) return {};
    return Object.fromEntries(
      Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string"),
    );
  } catch {
    return {};
  }
}

/** Non-empty edits of the same workspace (`<id>@<revision>`) stored under another revision. */
export function keptEdits(storage: Storage, scope: string | null): KeptEdits[] {
  const at = scope?.lastIndexOf("@") ?? -1;
  if (!scope || at < 0) return [];
  const mine = editsKey(scope.slice(0, at + 1));
  const out: KeptEdits[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(mine) || key === editsKey(scope)) continue;
    const edits = parseEdits(storage.getItem(key));
    if (Object.keys(edits).length) out.push({ key, revision: key.slice(mine.length), edits });
  }
  return out;
}

/**
 * What to store after this tab's edits went from `before` to `after`. Tabs on the same revision share one
 * stored copy, so only the files this tab changed are written; another tab's edits are left alone.
 */
export function mergeEdits(
  stored: Record<string, string>,
  before: Record<string, string>,
  after: Record<string, string>,
): Record<string, string> {
  const out = { ...stored };
  for (const [path, text] of Object.entries(after)) if (before[path] !== text) out[path] = text;
  for (const path of Object.keys(before)) if (!(path in after)) delete out[path];
  return out;
}

/** What to store once `saved` is on the server: anything another tab, or later typing, stored stays. */
export const withoutSaved = (
  stored: Record<string, string>,
  saved: Record<string, string>,
): Record<string, string> =>
  Object.fromEntries(Object.entries(stored).filter(([path, text]) => saved[path] !== text));
