/**
 * Changes view: files that differ from the protected original, with compare and revert. Unsaved edits
 * live in this browser until Save all commits them as a new revision; Restore original discards every
 * saved change. The original itself is never modified.
 */
import { GitCompareArrows, RotateCcw, Save, Sparkles, Undo2 } from "lucide-react";
import { useState } from "react";
import type { AppliedProposal } from "../../ide/proposals";
import type { WorkspaceSave } from "../../ide/useWorkspaceSave";
import { Button } from "../../ui/Button";
import { IconButton } from "../../ui/IconButton";
import { SidebarHeading } from "./FileTree";

interface Props {
  modified: ReadonlySet<string>;
  /** Files with unsaved (browser) edits; others differ in the saved revision. */
  local: ReadonlySet<string>;
  onOpen: (path: string) => void;
  onCompare: (path: string) => void;
  onRevert: (path: string) => void;
  /** AI proposals applied to the working copy, newest first. */
  applied: readonly AppliedProposal[];
  onUndo: (id: string) => void;
  notice: string | null;
  workspace: WorkspaceSave;
}

export function ChangesView({
  modified,
  local,
  onOpen,
  onCompare,
  onRevert,
  applied,
  onUndo,
  notice,
  workspace: w,
}: Props) {
  const list = [...modified].sort();
  const [confirmReset, setConfirmReset] = useState(false);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SidebarHeading>Changes</SidebarHeading>
      {list.length ? (
        <ul className="min-h-0 flex-1 overflow-auto pb-2">
          {list.map((p) => (
            <li
              key={p}
              className="group flex h-8 items-center gap-1 pr-2 pl-3 hover:bg-accent-tint"
            >
              <button
                type="button"
                onClick={() => onOpen(p)}
                className="flex min-w-0 flex-1 items-baseline gap-2 text-left text-sm"
              >
                <span className="truncate text-ink">{p.split("/").pop()}</span>
                <span className="truncate text-xs text-ink-3">
                  {p.split("/").slice(0, -1).join("/")}
                </span>
              </button>
              <span
                className={`text-xs ${local.has(p) ? "text-warn" : "text-ink-3"}`}
                title={
                  local.has(p)
                    ? "Edited in this browser only. Save all (Ctrl+S) before using the AI or validating."
                    : "Saved in the current revision; differs from the original."
                }
              >
                {local.has(p) ? "unsaved" : "saved"}
              </span>
              <IconButton
                label={`Compare ${p} with the original`}
                icon={GitCompareArrows}
                size={24}
                onClick={() => onCompare(p)}
              />
              {local.has(p) ? (
                <IconButton
                  label={`Discard local edits to ${p}`}
                  icon={Undo2}
                  size={24}
                  onClick={() => onRevert(p)}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : w.removed.length ? null : (
        <p className="px-3 text-sm text-ink-3">
          {w.modified
            ? "This revision has saved changes. Open a file to compare it with the original."
            : "No changes. Edits you make in the editor appear here, compared with the original project."}
        </p>
      )}
      {w.removed.length ? (
        <section aria-label="Deleted files" className="px-3 py-2 text-sm">
          <h3 className="text-[11px] font-semibold tracking-wider text-ink-3 uppercase">Deleted</h3>
          <ul className="text-ink-2">
            {w.removed.map((f) => (
              <li key={f} className="truncate line-through" title={f}>
                {f}
              </li>
            ))}
          </ul>
          <p className="text-xs text-ink-3">Restore original brings these back.</p>
        </section>
      ) : null}
      {applied.length ? (
        <section aria-label="AI edits" className="border-t border-rule pt-2">
          <h3 className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-ink-3 uppercase">
            AI edits
          </h3>
          <ul className="max-h-64 overflow-auto pb-2">
            {applied.map((a) => (
              <li
                key={a.id}
                className="group flex items-start gap-2 py-1 pr-2 pl-3 hover:bg-accent-tint"
              >
                <Sparkles
                  size={13}
                  strokeWidth={1.75}
                  aria-hidden
                  className="mt-0.5 shrink-0 text-accent"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-ink" title={a.instruction}>
                    {a.summary || a.instruction}
                  </p>
                  <p className="truncate text-xs text-ink-3">
                    {Object.keys(a.files)
                      .map((f) => f.split("/").pop())
                      .join(", ")}{" "}
                    · {new Date(a.appliedAt).toLocaleTimeString()}
                  </p>
                </div>
                {a.server ? (
                  <span
                    className="mt-0.5 text-xs text-ok"
                    title="Validated and accepted by the server"
                  >
                    accepted
                  </span>
                ) : (
                  <IconButton
                    label={`Undo AI edit: ${a.summary || a.instruction}`}
                    icon={Undo2}
                    size={24}
                    onClick={() => onUndo(a.id)}
                  />
                )}
              </li>
            ))}
          </ul>
          {notice ? (
            <p role="alert" className="px-3 pb-2 text-xs text-hazard">
              {notice}
            </p>
          ) : null}
        </section>
      ) : null}
      <section className="space-y-2 border-t border-rule px-3 py-2 text-xs">
        {w.count ? (
          <Button
            size="sm"
            variant="primary"
            icon={Save}
            loading={w.state.kind === "saving"}
            disabled={!w.canSave}
            onClick={w.save}
            title="Commit every unsaved file as one new revision (Ctrl+S)"
          >
            Save all ({w.count})
          </Button>
        ) : null}
        {w.modified ? (
          confirmReset ? (
            <div className="space-y-1">
              <p className="text-ink">
                Restore the original project? Every saved change is discarded and approvals are
                cleared. This reloads the IDE.
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  loading={w.state.kind === "restoring"}
                  onClick={() => {
                    setConfirmReset(false);
                    w.restore();
                  }}
                >
                  Restore original
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmReset(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              icon={RotateCcw}
              disabled={!w.canRestore}
              title={w.count ? "Save or discard unsaved edits first" : undefined}
              onClick={() => setConfirmReset(true)}
            >
              Restore original…
            </Button>
          )
        ) : null}
        <p className="text-ink-3">
          The original project is read-only. Unsaved edits stay in this browser; the AI and
          validation use the saved revision, so save before asking.
        </p>
      </section>
    </div>
  );
}
