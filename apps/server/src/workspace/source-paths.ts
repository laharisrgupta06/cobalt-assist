/**
 * Rules for the source files a workspace may gain or lose: where a new program or copybook may go, and
 * which files cobalt.json needs. Shared by the Explorer's file operations and by files the AI creates.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { filesNamedIn, parseManifest, type Manifest } from "@cobalt/core";
import { book } from "./import.js";

const NAME = /^[A-Za-z0-9_-]+\.(cbl|cob|cpy)$/i;
/** Names Windows reserves for devices, so the project could not be copied there. */
const RESERVED = /^(aux|nul|con|prn|com\d|lpt\d)\./i;

/** Folders for new files. Copybooks go beside the programs if a project has no folder for them. */
export const sourceFolders = (m: Manifest) => ({
  program: m.programDirs,
  copybook: m.copybookDirs.length ? m.copybookDirs : m.programDirs,
});

/**
 * Why `path` cannot become a new source file, or undefined if it can. `existing` lists the project's files;
 * `roots` are the directories that must not already hold it.
 */
export function newSourceProblem(
  path: string,
  manifest: Manifest,
  existing: readonly string[],
  roots: readonly string[],
): string | undefined {
  const name = basename(path),
    folder = dirname(path),
    folders = sourceFolders(manifest)[book.test(path) ? "copybook" : "program"];
  if (!NAME.test(name) || RESERVED.test(name))
    return "Unsafe source path. Use letters, digits, - or _ and end with .cbl, .cob or .cpy";
  // The folder is matched as written, so `..`, doubled slashes and absolute paths never match.
  if (path !== (folder === "." ? name : `${folder}/${name}`) || !folders.includes(folder))
    return `Use an existing source directory: ${folders.join(", ") || "none"}`;
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  if (existing.some((p) => same(p, path)) || roots.some((r) => existsSync(join(r, path))))
    return "File exists";
  const stem = (p: string) => basename(p).replace(/\.[^.]+$/, "");
  const twin = book.test(path) && existing.find((p) => book.test(p) && same(stem(p), stem(path)));
  if (twin) return `COPY finds copybooks by name, and ${twin} already has this one`;
  if (!roots.every((r) => statSync(join(r, folder), { throwIfNoEntry: false })?.isDirectory()))
    return "Use an existing source directory";
}

/** Files that the project's own cobalt.json names. The build and the jobs cannot run without them. */
export function requiredFiles(dir: string, manifest: Manifest, files: readonly string[]) {
  const own = join(dir, "cobalt.json");
  try {
    // An imported project keeps its manifest as data; `manifest` is then only what the import suggested.
    if (existsSync(own)) return filesNamedIn(parseManifest(readFileSync(own, "utf8")), files);
  } catch {
    // An unreadable manifest names nothing.
  }
  return filesNamedIn(manifest, files);
}
