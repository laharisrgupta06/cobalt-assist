/**
 * Changes view: files whose working copy differs from the imported original, with compare and revert.
 * Local edits stay in this browser until they are validated; the original is never modified.
 */
import { GitCompareArrows, RotateCcw, Sparkles, Undo2 } from "lucide-react";
import { useState } from "react";
import type { AppliedProposal } from "../../ide/proposals";
import { Button } from "../../ui/Button";
import { IconButton } from "../../ui/IconButton";
import { SidebarHeading } from "./FileTree";

interface Props {
  modified: ReadonlySet<string>;
  /** Files with local (browser) edits; others differ on the server's working copy. */
  local: ReadonlySet<string>;
  onOpen: (path: string) => void;
  onCompare: (path: string) => void;
  onRevert: (path: string) => void;
  /** AI proposals applied to the working copy, newest first. */
  applied: readonly AppliedProposal[];
  onUndo: (id: string) => void;
  notice: string | null;
  /** The server's working copy differs from the original (accepted changes). */
  serverChanged: boolean;
  onResetServer: () => Promise<void>;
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
  serverChanged,
  onResetServer,
}: Props) {
  const list = [...modified].sort();
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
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
                    ? "Edited in this browser only. The AI and validation do not see these edits."
                    : "Changed on the server's working copy (an accepted, validated change)."
                }
              >
                {local.has(p) ? "unsynced" : "server"}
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
      ) : (
        <p className="px-3 text-sm text-ink-3">
          No changes. Edits you make in the editor appear here, compared with the original project.
        </p>
      )}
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
      {serverChanged ? (
        <section className="space-y-1.5 border-t border-rule px-3 py-2 text-xs">
          <p className="text-warn">
            The server&apos;s working copy has accepted changes. The AI refuses new requests until
            the workspace can be re-indexed (a backend change) or the server copy is reset.
          </p>
          {confirmReset ? (
            <div className="space-y-1">
              <p className="text-ink">
                Reset discards the accepted changes on the server. Unsynced edits in this browser
                are kept.
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    setConfirmReset(false);
                    onResetServer().catch((e) =>
                      setResetError(e instanceof Error ? e.message : String(e)),
                    );
                  }}
                >
                  Reset server copy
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
              onClick={() => setConfirmReset(true)}
            >
              Reset server working copy…
            </Button>
          )}
          {resetError ? <p className="text-hazard">{resetError}</p> : null}
        </section>
      ) : null}
      <p className="border-t border-rule px-3 py-2 text-xs text-ink-3">
        The imported project is read-only. Unsynced edits stay in this browser: the AI and
        validation use the server&apos;s copy until a file-sync service exists.
      </p>
    </div>
  );
}
