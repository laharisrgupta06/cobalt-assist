/**
 * The Explorer's create, rename and delete. Each one is a new revision on the server
 * (POST /workspace/files/operation), after which the page reloads like it does after a save, because the
 * models, graph, search and AI sessions belong to a revision.
 */
import { useState } from "react";
import { ApiError, api } from "../api/client";
import type { FileOperation } from "./fileOps";
import { retargetStoredTabs } from "./useEditorTabs";

export type FileDialog =
  | { kind: "create"; folder?: string }
  | { kind: "rename"; path: string }
  | { kind: "delete"; path: string };

interface Options {
  /** The revision this tab was loaded at; null until the server reports it. */
  revision: string | null;
  /** The project server answered, so it has the file service. */
  connected: boolean;
  unsaved: number;
  /** A model answer is streaming. */
  busy: boolean;
  /** A proposal is under review; it belongs to this revision. */
  reviewing: boolean;
}

export function useFileOperations(o: Options) {
  const [dialog, setDialog] = useState<FileDialog | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const blocked =
    !o.revision || !o.connected
      ? "The project server is not connected."
      : o.unsaved
        ? "Save or discard your unsaved edits first."
        : o.busy
          ? "Wait for the AI to finish first."
          : o.reviewing
            ? "Accept or reject the AI proposal first."
            : null;

  const show = (d: FileDialog | null) => {
    if (working) return;
    setError(null);
    setDialog(d);
  };

  const run = async (op: FileOperation) => {
    if (!o.revision || working) return;
    if (blocked) return setError(blocked);
    setWorking(true);
    setError(null);
    try {
      await api.fileOperation(o.revision, op);
      if (op.type === "rename") retargetStoredTabs(op.from, op.to);
      else
        retargetStoredTabs(
          op.type === "delete" ? op.path : null,
          op.type === "create" ? op.path : null,
        );
      window.location.reload();
    } catch (e) {
      setWorking(false);
      setError(
        e instanceof ApiError && e.status === 409
          ? "The project changed since this page loaded. Nothing was done. Reload the page, then try again."
          : e instanceof Error
            ? e.message
            : String(e),
      );
    }
  };

  return { dialog, show, run, working, error, blocked };
}

export type FileOperations = ReturnType<typeof useFileOperations>;
