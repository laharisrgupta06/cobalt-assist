/**
 * File tree for the explorer, built from the server's flat file list. Folders first, then files, each
 * sorted case-insensitively; a folder's path is its relative directory.
 */
import type { FileEntry } from "../api/types";

export interface FileNode {
  type: "file";
  name: string;
  path: string;
  kind: FileEntry["kind"];
}

export interface FolderNode {
  type: "folder";
  name: string;
  path: string;
  children: TreeNode[];
}

export type TreeNode = FileNode | FolderNode;

const byName = (a: TreeNode, b: TreeNode): number =>
  a.type !== b.type
    ? a.type === "folder"
      ? -1
      : 1
    : a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

export function buildTree(files: readonly FileEntry[]): FolderNode {
  const root: FolderNode = { type: "folder", name: "", path: "", children: [] };
  for (const f of files) {
    const parts = f.path.split("/").filter(Boolean);
    let dir = root;
    parts.slice(0, -1).forEach((part, i) => {
      const path = parts.slice(0, i + 1).join("/");
      let next = dir.children.find((c): c is FolderNode => c.type === "folder" && c.name === part);
      if (!next) {
        next = { type: "folder", name: part, path, children: [] };
        dir.children.push(next);
      }
      dir = next;
    });
    const name = parts.at(-1);
    if (name) dir.children.push({ type: "file", name, path: f.path, kind: f.kind });
  }
  const sort = (n: FolderNode) => {
    n.children.sort(byName);
    for (const c of n.children) if (c.type === "folder") sort(c);
  };
  sort(root);
  return root;
}

/** Folders that contain at least one of `paths` (so modified files show a mark on their parents). */
export function foldersOf(paths: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const p of paths) {
    const parts = p.split("/");
    for (let i = 1; i < parts.length; i++) out.add(parts.slice(0, i).join("/"));
  }
  return out;
}

/** Language label for a file name, for the status bar and editor. */
/** The files the server analyses, and so the only ones the assistant can be given. */
export const isSource = (path: string) => /\.(cbl|cob|cobol|cpy|copy)$/i.test(path);

export function languageOf(path: string): "cobol" | "json" | "markdown" | "plaintext" {
  if (/\.(cbl|cob|cpy)$/i.test(path)) return "cobol";
  if (/\.json$/i.test(path)) return "json";
  if (/\.md$/i.test(path)) return "markdown";
  return "plaintext";
}
