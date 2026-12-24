/**
 * One-line notices about the saved revision: a failed or stale save (with a download of the unsaved
 * edits, which are never resubmitted automatically) and a newer revision saved from another tab. While a
 * save or restore runs, the IDE is covered so nothing edits the code being committed.
 */
import { Download, RefreshCw, X } from "lucide-react";
import type { WorkspaceSave } from "../../ide/useWorkspaceSave";
import { Button } from "../../ui/Button";
import { Spinner } from "../../ui/Feedback";
import { IconButton } from "../../ui/IconButton";

export function WorkspaceNotice({ save }: { save: WorkspaceSave }) {
  const s = save.state;
  return (
    <>
      {save.working ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-paper/60"
          aria-busy="true"
        >
          <Spinner
            label={s.kind === "restoring" ? "Restoring the original…" : "Saving and re-indexing…"}
          />
        </div>
      ) : null}
      {s.kind === "error" ? (
        <div
          role="alert"
          className="flex shrink-0 items-center gap-2 border-b border-rule bg-hazard-tint px-3 py-1 text-xs text-ink"
        >
          <span className="min-w-0 flex-1">Save failed. {s.message}</span>
          {s.stale ? (
            <>
              <Button size="sm" variant="ghost" icon={Download} onClick={save.keep}>
                Download edits
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={RefreshCw}
                onClick={() => window.location.reload()}
              >
                Reload
              </Button>
            </>
          ) : null}
          <IconButton label="Dismiss" icon={X} size={24} onClick={save.dismiss} />
        </div>
      ) : save.newer ? (
        <div
          role="status"
          className="flex shrink-0 items-center gap-2 border-b border-rule bg-warn-tint px-3 py-1 text-xs text-ink"
        >
          <span className="min-w-0 flex-1">
            A newer revision was saved elsewhere. Reload to work on it
            {save.count
              ? "; your unsaved edits stay in this browser but will not be in the open files, so download them first"
              : ""}
            .
          </span>
          {save.count ? (
            <Button size="sm" variant="ghost" icon={Download} onClick={save.keep}>
              Download edits
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            icon={RefreshCw}
            onClick={() => window.location.reload()}
          >
            Reload
          </Button>
        </div>
      ) : null}
    </>
  );
}
