/**
 * Save all (Ctrl+S) and Restore original against the server's revision contract
 * (docs/WORKSPACE_INTEGRATION.md): PUT /workspace/files commits every local edit as one new revision,
 * POST /workspace/reset restores the protected original under a fresh revision. Either one reloads the
 * IDE, because models, graph, search and AI sessions are scoped to a revision. A stale save (409) is
 * never resubmitted: the local edits stay in this tab and can be downloaded before reloading.
 */
import { useCallback, useEffect, useState } from "react";
import { ApiError, api } from "../api/client";
import { download } from "./evidence";

interface Options {
  /** The revision this tab was loaded at; null until the server reports it. */
  revision: string | null;
  edits: Record<string, string>;
  /** The edited files that do not exist in the saved project yet. */
  created: string[];
  /** A model answer is streaming; saving would change the code under it. */
  busy: boolean;
  /** Clears the stored local edits once the server holds them. */
  forget: () => void;
  /** Stores the local edits again when a save was refused. */
  retain: () => void;
}

export type SaveState =
  | { kind: "idle" }
  | { kind: "saving" | "restoring" }
  | { kind: "error"; message: string; stale: boolean };

export function useWorkspaceSave({ revision, edits, created, busy, forget, retain }: Options) {
  const [state, setState] = useState<SaveState>({ kind: "idle" });
  /** Saved changes differ from the protected original (from GET /workspace). */
  const [modified, setModified] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [newer, setNewer] = useState(false);
  /** The project server answered GET /workspace. */
  const [connected, setConnected] = useState(false);
  const count = Object.keys(edits).length;

  useEffect(() => {
    if (!revision) return;
    api
      .workspace()
      .then((w) => {
        setModified(w.modified);
        setAdded(w.added ?? []);
        setRemoved(w.removed ?? []);
        setConnected(true);
        setNewer(w.revision !== revision);
      })
      .catch(() => undefined);
  }, [revision]);

  const working = state.kind === "saving" || state.kind === "restoring";
  const run = useCallback(
    async (kind: "saving" | "restoring", f: () => Promise<unknown>) => {
      setState({ kind });
      try {
        await f();
        forget();
        window.location.reload();
      } catch (e) {
        const stale = e instanceof ApiError && e.status === 409;
        if (kind === "saving") retain();
        setState({
          kind: "error",
          stale,
          message: stale
            ? "Someone saved a newer revision first. Your edits were not saved. They are still in this browser: download them, then reload."
            : e instanceof Error
              ? e.message
              : String(e),
        });
      }
    },
    [forget, retain],
  );

  const canSave = !!revision && count > 0 && !working && !busy;
  /** Returns false when there is nothing to save, so Ctrl+S falls through to nothing. */
  const save = useCallback(() => {
    if (!canSave || !revision) return false;
    void run("saving", () => api.saveFiles(revision, edits, created));
    return true;
  }, [canSave, revision, edits, created, run]);

  const canRestore = !!revision && modified && !working && !busy && count === 0;
  /** Callers confirm first: this discards every saved change and clears approvals. */
  const restore = useCallback(() => {
    if (!canRestore || !revision) return;
    void run("restoring", () => api.resetWorkspace(revision));
  }, [canRestore, revision, run]);

  const keep = useCallback(
    () =>
      download(
        `local-edits-${(revision ?? "unknown").slice(0, 8)}.json`,
        JSON.stringify({ revision, edits }, null, 2),
        "application/json",
      ),
    [revision, edits],
  );

  return {
    state,
    count,
    modified,
    /** Saved files that the original project does not have. */
    added,
    /** Original files that the saved project no longer has. */
    removed,
    connected,
    /** The server already moved past the revision this tab loaded. */
    newer,
    working,
    canSave,
    canRestore,
    save,
    restore,
    keep,
    dismiss: () => setState({ kind: "idle" }),
  };
}

export type WorkspaceSave = ReturnType<typeof useWorkspaceSave>;
