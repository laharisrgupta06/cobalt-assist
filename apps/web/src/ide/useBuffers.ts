/**
 * Editable working copies. Each opened file has the imported original (`baseline`, never edited), the
 * server's working copy (`base`) and the developer's local edits. Local edits live in the browser and
 * persist per workspace revision in localStorage; Save all commits the batch against the indexed revision.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api, setDirty } from "../api/client";
import {
  editsKey,
  keptEdits,
  mergeEdits,
  parseEdits,
  withoutSaved,
  type KeptEdits,
} from "./keptEdits";

interface Loaded {
  original: string;
  base: string;
}

type Edits = Record<string, string>;

/**
 * What to show for a file. `unknown` holds the server's answer for paths it does not have: with a local edit
 * such a path is a new file that is not saved yet, and its text is the edit itself.
 */
export function viewOf(
  path: string,
  s: {
    loaded: Record<string, Loaded>;
    edits: Edits;
    errors: Record<string, string>;
    unknown: Record<string, string>;
  },
) {
  const isNew = !(path in s.loaded) && path in s.unknown && path in s.edits;
  return {
    /** Local edit, else the server's working copy. */
    value: s.edits[path] ?? s.loaded[path]?.base,
    original: isNew ? "" : s.loaded[path]?.original,
    error: s.errors[path] ?? (isNew || path in s.loaded ? undefined : s.unknown[path]),
  };
}

const readEdits = (scope: string | null): Edits =>
  scope ? parseEdits(localStorage.getItem(editsKey(scope))) : {};

function writeEdits(scope: string, edits: Edits) {
  if (Object.keys(edits).length) localStorage.setItem(editsKey(scope), JSON.stringify(edits));
  else localStorage.removeItem(editsKey(scope));
}

/** `scope` identifies the workspace and its revision; null until the server reports it. */
export function useBuffers(scope: string | null) {
  const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
  // Edits are stored with the scope they belong to, so a scope change never saves one workspace's
  // edits under another's key.
  const [store, setStore] = useState(() => ({ scope, edits: readEdits(scope) }));
  if (store.scope !== scope) setStore({ scope, edits: readEdits(scope) });
  const edits = store.edits;
  useEffect(() => {
    setDirty(Object.keys(edits).length > 0);
    return () => setDirty(false);
  }, [edits]);
  const setEdits = useCallback(
    (f: (e: Edits) => Edits) => setStore((s) => ({ ...s, edits: f(s.edits) })),
    [],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [unknown, setUnknown] = useState<Record<string, string>>({});
  const pending = useRef(new Set<string>());

  const written = useRef(store);
  useEffect(() => {
    const before = written.current;
    written.current = store;
    // A new scope's edits were just read from storage, so there is nothing to write yet.
    if (!store.scope || before.scope !== store.scope || before.edits === store.edits) return;
    writeEdits(store.scope, mergeEdits(readEdits(store.scope), before.edits, store.edits));
  }, [store]);

  const load = useCallback(async (path: string) => {
    if (pending.current.has(path)) return;
    pending.current.add(path);
    setErrors(({ [path]: _, ...rest }) => rest);
    try {
      const [base, original] = await Promise.all([
        api.file(path, "working"),
        api.file(path, "baseline"),
      ]);
      setLoaded((l) => ({ ...l, [path]: { base: base.content, original: original.content } }));
    } catch (e) {
      pending.current.delete(path);
      const refused = e instanceof ApiError && e.status >= 400 && e.status < 500;
      const record = refused ? setUnknown : setErrors;
      record((x) => ({ ...x, [path]: e instanceof Error ? e.message : String(e) }));
    }
  }, []);

  /** Re-read a file from the server (after the server's working copy changed). A local edit that now
   * equals the server's text is dropped; any other local edit is kept, never silently discarded. */
  const reload = useCallback(
    async (path: string) => {
      try {
        const [base, original] = await Promise.all([
          api.file(path, "working"),
          api.file(path, "baseline"),
        ]);
        pending.current.add(path);
        setLoaded((l) => ({ ...l, [path]: { base: base.content, original: original.content } }));
        setEdits(({ [path]: mine, ...rest }) =>
          mine === undefined || mine === base.content ? rest : { ...rest, [path]: mine },
        );
      } catch (e) {
        setErrors((x) => ({ ...x, [path]: e instanceof Error ? e.message : String(e) }));
      }
    },
    [setEdits],
  );

  const edit = useCallback(
    (path: string, value: string) =>
      setEdits(({ [path]: _, ...rest }) =>
        loaded[path]?.base === value ? rest : { ...rest, [path]: value },
      ),
    [loaded, setEdits],
  );
  /** Drops a file's local edits. A file that was never saved is gone with them. */
  const drop = useCallback(
    (path: string) => setEdits(({ [path]: _, ...rest }) => rest),
    [setEdits],
  );

  /** The file whose local edits the developer was asked about; nothing is discarded until confirmed. */
  const [asked, setAsked] = useState<string | null>(null);
  const discarding = asked !== null && asked in edits ? asked : null;
  const cancelDiscard = useCallback(() => setAsked(null), []);
  const confirmDiscard = () => {
    if (discarding !== null) drop(discarding);
    setAsked(null);
  };

  /** Unsaved edits stored for earlier revisions of this workspace (see keptEdits.ts). */
  const [kept, setKept] = useState<KeptEdits[]>([]);
  useEffect(() => setKept(keptEdits(localStorage, scope)), [scope]);
  /** Callers confirm first. */
  const dropKept = () => {
    for (const k of kept) localStorage.removeItem(k.key);
    setKept([]);
  };

  /** Drops this tab's stored edits once the server saved them; another tab's stay. */
  const forget = useCallback(() => {
    if (store.scope) writeEdits(store.scope, withoutSaved(readEdits(store.scope), store.edits));
  }, [store]);
  /** Stores all of this tab's edits again, so a refused save survives a reload whatever others did. */
  const retain = useCallback(() => {
    if (store.scope) writeEdits(store.scope, { ...readEdits(store.scope), ...store.edits });
  }, [store]);

  const modified = useMemo(() => {
    const out = new Set(Object.keys(edits));
    for (const [p, f] of Object.entries(loaded)) if (f.base !== f.original) out.add(p);
    return out;
  }, [edits, loaded]);

  const view = (path: string) => viewOf(path, { loaded, edits, errors, unknown });
  return {
    load,
    reload,
    edit,
    drop,
    /** Asks before discarding a file's local edits; the dialog confirms or cancels. */
    revert: setAsked,
    discarding,
    confirmDiscard,
    cancelDiscard,
    kept,
    dropKept,
    forget,
    retain,
    modified,
    /** Current text of a loaded file (local edit, else the server's working copy). */
    value: (path: string): string | undefined => view(path).value,
    original: (path: string): string | undefined => view(path).original,
    isLoaded: (path: string) => path in loaded,
    error: (path: string): string | undefined => view(path).error,
    /** Local edits not yet sent anywhere, by path. */
    edits,
  };
}
