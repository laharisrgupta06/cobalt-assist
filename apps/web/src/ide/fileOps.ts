/**
 * Creating, renaming and deleting source files: what the Explorer checks before asking the server, which
 * decides. The server's own rules are in apps/server/src/workspace/source-paths.ts.
 */
import type { FileEntry, GraphData, RepoInfo } from "../api/types";

export type FileKind = "program" | "copybook";
export type FileOperation =
  | { type: "create"; path: string; text: string }
  | { type: "rename"; from: string; to: string }
  | { type: "delete"; path: string };

export const baseName = (path: string) => path.split("/").pop() ?? path;
export const folderOf = (path: string) => path.split("/").slice(0, -1).join("/") || ".";
export const joinPath = (folder: string, name: string) =>
  folder === "." ? name : `${folder}/${name}`;
const stem = (path: string) => baseName(path).replace(/\.[^.]+$/, "");
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The file name to use for what was typed: the usual ending is added when none was given. */
export function fileName(typed: string, kind: FileKind): string {
  const name = typed.trim();
  return !name || /\.[^.]*$/.test(name) ? name : name + (kind === "copybook" ? ".cpy" : ".cbl");
}

/** Why this name cannot be used, or null. `self` is the file being renamed. */
export function nameProblem(
  name: string,
  kind: FileKind,
  folder: string,
  files: readonly FileEntry[],
  self?: string,
): string | null {
  if (!name) return "Enter a file name.";
  const ending = kind === "copybook" ? /\.cpy$/i : /\.(cbl|cob)$/i;
  if (!ending.test(name))
    return kind === "copybook"
      ? "A copybook's name ends in .cpy."
      : "A program's name ends in .cbl or .cob.";
  if (!/^[A-Za-z0-9_-]+\.[a-z]+$/i.test(name))
    return "Use only letters, digits, hyphens and underscores.";
  const path = joinPath(folder, name);
  if (path === self) return "Enter a different name.";
  const others = files.filter((f) => f.path !== self);
  if (others.some((f) => same(f.path, path))) return `${path} already exists.`;
  const twin =
    kind === "copybook" &&
    others.find((f) => f.kind === "copybook" && same(stem(f.path), stem(name)));
  return twin ? `COPY finds copybooks by name, and ${twin.path} already has this one.` : null;
}

/** A new file's first lines: enough to be valid, with nothing invented. */
export function starterText(name: string, kind: FileKind): string {
  const id = stem(name).toUpperCase();
  return kind === "copybook"
    ? `      * ${id}\n`
    : [
        "       IDENTIFICATION DIVISION.",
        `       PROGRAM-ID. ${id}.`,
        "       PROCEDURE DIVISION.",
        "           GOBACK.",
        "",
      ].join("\n");
}

/** Programs and copybooks that COPY or CALL what this file defines, from the analyser's graph. */
export function usedBy(path: string, graph: GraphData | null): string[] {
  if (!graph) return [];
  const here = new Set(graph.nodes.filter((n) => n.origin?.file === path).map((n) => n.id));
  const from = new Set(
    graph.edges
      .filter((e) => (e.kind === "INCLUDES" || e.kind === "CALLS") && here.has(e.to))
      .map((e) => e.from),
  );
  return graph.nodes
    .filter((n) => from.has(n.id) && !here.has(n.id))
    .map((n) => n.label)
    .sort();
}

/** Why a file cannot be renamed or deleted, or null. */
export const lockReason = (path: string, repo: Pick<RepoInfo, "required"> | null) =>
  repo?.required?.includes(path) ? "cobalt.json names this file, so the jobs need it." : null;

/** The server's files plus new ones that exist only as unsaved edits in this browser. */
export function withUnsaved(files: FileEntry[], edits: Record<string, string>): FileEntry[] {
  // Until the list arrives, nothing can be called new.
  const added = files.length
    ? Object.keys(edits).filter((p) => !files.some((f) => f.path === p))
    : [];
  return added.length
    ? [
        ...files,
        ...added.map((path) => ({
          path,
          kind: /\.cpy$/i.test(path) ? ("copybook" as const) : ("program" as const),
        })),
      ]
    : files;
}
