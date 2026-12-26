/**
 * Explorer view: the project's folders and files as a tree. Modified files (and their folders) carry a dot;
 * the open file is highlighted. Folders start expanded and remember their state per session. Right-click or
 * the "…" button on a program or copybook renames or deletes it; "New file" creates one.
 */
import {
  Braces,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  FileCode2,
  FileJson,
  FilePlus2,
  FileText,
  Pencil,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { useMemo, useState, type MouseEvent } from "react";
import type { FileEntry } from "../../api/types";
import { buildTree, foldersOf, type TreeNode } from "../../ide/tree";
import type { FileDialog } from "../../ide/useFileOperations";
import { IconButton } from "../../ui/IconButton";
import { FileMenu, type MenuItem } from "./FileMenu";

/** What the Explorer may do to files. Absent when the server has no file service. */
export interface FileActions {
  /** Folders that may get a new file. */
  folders: readonly string[];
  /** Why nothing can be changed now, or null. */
  blocked: string | null;
  /** Why this file cannot be renamed or deleted, or null. */
  lock: (path: string) => string | null;
  show: (d: FileDialog) => void;
}

interface Props {
  title: string;
  files: FileEntry[];
  current: string | null;
  modified: ReadonlySet<string>;
  onOpen: (path: string) => void;
  actions?: FileActions;
}

interface OpenMenu {
  node: TreeNode;
  x: number;
  y: number;
}

/** The menu for a node, or nothing when it has no actions (data files, other folders). */
function menuFor(n: TreeNode, a: FileActions): MenuItem[] {
  if (n.type === "folder")
    return a.folders.includes(n.path)
      ? [
          {
            label: "New file here…",
            icon: FilePlus2,
            reason: a.blocked,
            onSelect: () => a.show({ kind: "create", folder: n.path }),
          },
        ]
      : [];
  if (n.kind === "other") return [];
  const reason = a.lock(n.path) ?? a.blocked;
  return [
    {
      label: "Rename…",
      icon: Pencil,
      reason,
      onSelect: () => a.show({ kind: "rename", path: n.path }),
    },
    {
      label: "Delete…",
      icon: Trash2,
      reason,
      danger: true,
      onSelect: () => a.show({ kind: "delete", path: n.path }),
    },
  ];
}

function iconFor(n: TreeNode & { type: "file" }): { icon: LucideIcon; cls: string } {
  if (n.kind === "program") return { icon: FileCode2, cls: "text-program" };
  if (n.kind === "copybook") return { icon: Braces, cls: "text-copybook" };
  if (n.name.endsWith(".json")) return { icon: FileJson, cls: "text-warn" };
  return { icon: FileText, cls: "text-ink-3" };
}

export function FileTree({ title, files, current, modified, onOpen, actions }: Props) {
  const root = useMemo(() => buildTree(files), [files]);
  const dirty = useMemo(() => foldersOf(modified), [modified]);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const openMenu = (e: MouseEvent, node: TreeNode) => {
    if (!actions || !menuFor(node, actions).length) return;
    e.preventDefault();
    // From the keyboard's menu key there is no pointer position, so use the row's.
    const row = e.currentTarget.getBoundingClientRect();
    setMenu({ node, x: e.clientX || row.left + 24, y: e.clientY || row.bottom });
  };
  const toggle = (p: string) =>
    setClosed((s) => {
      const n = new Set(s);
      if (n.has(p)) n.delete(p);
      else n.add(p);
      return n;
    });

  const render = (n: TreeNode, depth: number) => {
    const pad = { paddingLeft: 8 + depth * 14 };
    if (n.type === "folder") {
      const open = !closed.has(n.path);
      const Chevron = open ? ChevronDown : ChevronRight;
      return (
        <li key={n.path} role="treeitem" aria-expanded={open} aria-selected={false}>
          <button
            type="button"
            onClick={() => toggle(n.path)}
            onContextMenu={(e) => openMenu(e, n)}
            style={pad}
            className="flex h-7 w-full items-center gap-1 pr-2 text-left text-sm text-ink hover:bg-accent-tint"
          >
            <Chevron size={14} strokeWidth={1.75} aria-hidden className="shrink-0 text-ink-3" />
            <span className="truncate">{n.name}</span>
            {dirty.has(n.path) ? <ModifiedDot label={`${n.name} has modified files`} /> : null}
          </button>
          {open ? <ul role="group">{n.children.map((c) => render(c, depth + 1))}</ul> : null}
        </li>
      );
    }
    const { icon: Icon, cls } = iconFor(n);
    const on = n.path === current;
    const more = !!actions && n.kind !== "other";
    return (
      <li key={n.path} role="treeitem" aria-selected={on} className="group relative">
        <button
          type="button"
          onClick={() => onOpen(n.path)}
          onContextMenu={(e) => openMenu(e, n)}
          title={n.path}
          style={{ paddingLeft: 8 + depth * 14 + 18 }}
          className={`flex h-7 w-full items-center gap-1.5 text-left text-sm ${more ? "pr-8" : "pr-2"} ${
            on ? "bg-accent-tint text-ink" : "text-ink-2 hover:bg-accent-tint hover:text-ink"
          }`}
        >
          <Icon size={15} strokeWidth={1.75} aria-hidden className={`shrink-0 ${cls}`} />
          <span className={`truncate ${modified.has(n.path) ? "text-warn" : ""}`}>{n.name}</span>
          {modified.has(n.path) ? <ModifiedDot label="Modified" /> : null}
        </button>
        {more ? (
          <span className="absolute top-0.5 right-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
            <IconButton
              label={`Rename or delete ${n.name}`}
              icon={Ellipsis}
              size={24}
              aria-haspopup="menu"
              onClick={(e) => openMenu(e, n)}
            />
          </span>
        ) : null}
      </li>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SidebarHeading
        actions={
          actions?.folders.length ? (
            <IconButton
              label={actions.blocked ? `New file: ${actions.blocked}` : "New file"}
              icon={FilePlus2}
              size={24}
              disabled={!!actions.blocked}
              onClick={() => actions.show({ kind: "create" })}
            />
          ) : null
        }
      >
        {title}
      </SidebarHeading>
      {files.length ? (
        <ul role="tree" aria-label="Project files" className="min-h-0 flex-1 overflow-auto pb-2">
          {root.children.map((c) => render(c, 0))}
        </ul>
      ) : (
        <p className="px-3 text-sm text-ink-3">No files in this project.</p>
      )}
      {menu && actions ? (
        <FileMenu
          label={`Actions for ${menu.node.name}`}
          x={menu.x}
          y={menu.y}
          items={menuFor(menu.node, actions)}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </div>
  );
}

export function ModifiedDot({ label }: { label: string }) {
  return (
    <span className="ml-auto flex shrink-0 items-center" title={label}>
      <span aria-hidden className="size-2 rounded-full bg-warn" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function SidebarHeading({
  children,
  actions,
}: {
  children: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex h-9 shrink-0 items-center justify-between px-3">
      <h2 className="truncate text-[11px] font-semibold tracking-wider text-ink-3 uppercase">
        {children}
      </h2>
      {actions ? <div className="flex items-center gap-0.5">{actions}</div> : null}
    </div>
  );
}
