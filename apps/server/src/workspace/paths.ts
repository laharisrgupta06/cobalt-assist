/**
 * Path confinement: every file path from a request is resolved inside a root directory or rejected.
 */
import { isAbsolute, relative, resolve, sep } from "node:path";

export class PathError extends Error {}

/** Resolve `rel` inside `root`; throws PathError if it escapes the root or is absolute. */
export function confine(root: string, rel: string): string {
  if (isAbsolute(rel) || rel.includes("\0")) throw new PathError(`path not allowed: ${rel}`);
  const full = resolve(root, rel);
  const back = relative(root, full);
  if (back === "" || back.startsWith("..") || isAbsolute(back) || back.split(sep).includes("..")) {
    throw new PathError(`path escapes workspace: ${rel}`);
  }
  return full;
}
