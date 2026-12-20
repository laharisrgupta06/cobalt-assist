/**
 * Explorer view: the project's folders and files as a tree. Modified files (and their folders) carry a dot;
 * the open file is highlighted. Folders start expanded and remember their state per session.
 */
import {
  Braces,
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileJson,
  FileText,
  type LucideIcon,
} from "lucide-react";
import { useMemo, useState } from "react";
import type { FileEntry } from "../../api/types";
import { buildTree, foldersOf, type TreeNode } from "../../ide/tree";

interface Props {
  title: string;
  files: FileEntry[];
  current: string | null;
  modified: ReadonlySet<string>;
  onOpen: (path: string) => void;
}

function iconFor(n: TreeNode & { type: "file" }): { icon: LucideIcon; cls: string } {
  if (n.kind === "program") return { icon: FileCode2, cls: "text-program" };
  if (n.kind === "copybook") return { icon: Braces, cls: "text-copybook" };
  if (n.name.endsWith(".json")) return { icon: FileJson, cls: "text-warn" };
  return { icon: FileText, cls: "text-ink-3" };
}

export function FileTree({ title, files, current, modified, onOpen }: Props) {
  const root = useMemo(() => buildTree(files), [files]);
  const dirty = useMemo(() => foldersOf(modified), [modified]);
  const [closed, setClosed] = useState<Set<string>>(new Set());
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
    return (
      <li key={n.path} role="treeitem" aria-selected={on}>
        <button
          type="button"
          onClick={() => onOpen(n.path)}
          title={n.path}
          style={{ paddingLeft: 8 + depth * 14 + 18 }}
          className={`flex h-7 w-full items-center gap-1.5 pr-2 text-left text-sm ${
            on ? "bg-accent-tint text-ink" : "text-ink-2 hover:bg-accent-tint hover:text-ink"
          }`}
        >
          <Icon size={15} strokeWidth={1.75} aria-hidden className={`shrink-0 ${cls}`} />
          <span className={`truncate ${modified.has(n.path) ? "text-warn" : ""}`}>{n.name}</span>
          {modified.has(n.path) ? <ModifiedDot label="Modified" /> : null}
        </button>
      </li>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SidebarHeading>{title}</SidebarHeading>
      {files.length ? (
        <ul role="tree" aria-label="Project files" className="min-h-0 flex-1 overflow-auto pb-2">
          {root.children.map((c) => render(c, 0))}
        </ul>
      ) : (
        <p className="px-3 text-sm text-ink-3">No files in this project.</p>
      )}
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
