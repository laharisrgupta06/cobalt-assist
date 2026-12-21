/**
 * Editable working copies. Each opened file has the imported original (`baseline`, never edited), the
 * server's working copy (`base`) and the developer's local edits. Local edits live in the browser and
 * persist per workspace revision in localStorage; Save all commits the batch against the indexed revision.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, setDirty } from "../api/client";

interface Loaded {
  original: string;
  base: string;
}

type Edits = Record<string, string>;

const storageKey = (scope: string) => `cobalt.edits.${scope}`;

function readEdits(scope: string | null): Edits {
  if (!scope) return {};
  try {
    const v: unknown = JSON.parse(localStorage.getItem(storageKey(scope)) ?? "{}");
    if (typeof v !== "object" || v === null) return {};
    return Object.fromEntries(
      Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string"),
    );
  } catch {
    return {};
  }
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
  const pending = useRef(new Set<string>());

  useEffect(() => {
    if (store.scope) localStorage.setItem(storageKey(store.scope), JSON.stringify(store.edits));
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
      setErrors((x) => ({ ...x, [path]: e instanceof Error ? e.message : String(e) }));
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

  const revert = useCallback(
    (path: string) => setEdits(({ [path]: _, ...rest }) => rest),
    [setEdits],
  );

  /** Drops the stored local edits for this scope (after the server saved them). */
  const forget = useCallback(() => {
    if (store.scope) localStorage.removeItem(storageKey(store.scope));
  }, [store.scope]);

  const modified = useMemo(() => {
    const out = new Set(Object.keys(edits));
    for (const [p, f] of Object.entries(loaded)) if (f.base !== f.original) out.add(p);
    return out;
  }, [edits, loaded]);

  return {
    load,
    reload,
    edit,
    revert,
    forget,
    modified,
    /** Current text of a loaded file (local edit, else the server's working copy). */
    value: (path: string): string | undefined => edits[path] ?? loaded[path]?.base,
    original: (path: string): string | undefined => loaded[path]?.original,
    isLoaded: (path: string) => path in loaded,
    error: (path: string): string | undefined => errors[path],
    /** Local edits not yet sent anywhere, by path. */
    edits,
  };
}
