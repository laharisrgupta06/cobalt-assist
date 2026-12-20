/**
 * Changes view: files whose working copy differs from the imported original, with compare and revert.
 * Local edits stay in this browser until they are validated; the original is never modified.
 */
import { GitCompareArrows, Undo2 } from "lucide-react";
import { IconButton } from "../../ui/IconButton";
import { SidebarHeading } from "./FileTree";

interface Props {
  modified: ReadonlySet<string>;
  /** Files with local (browser) edits; others differ on the server's working copy. */
  local: ReadonlySet<string>;
  onOpen: (path: string) => void;
  onCompare: (path: string) => void;
  onRevert: (path: string) => void;
}

export function ChangesView({ modified, local, onOpen, onCompare, onRevert }: Props) {
  const list = [...modified].sort();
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
              <span className="text-xs text-ink-3">{local.has(p) ? "local" : "working"}</span>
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
      <p className="border-t border-rule px-3 py-2 text-xs text-ink-3">
        The imported project is read-only. Edits are kept in this browser until you validate them.
      </p>
    </div>
  );
}
