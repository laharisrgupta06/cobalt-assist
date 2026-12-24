/**
 * Workspaces: a read-only `baseline/` copy of a COBOL repo plus a mutable `working/` copy.
 * Validation runs get their own directory under `<home>/runs/<runId>/`.
 */
import { randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, join, relative, sep } from "node:path";
import { parseManifest, type Manifest } from "@cobalt/core";
import { confine } from "./paths.js";

export interface Workspace {
  revision?: string;
  isCurrent?: () => boolean;
  id: string;
  root: string;
  baseline: string;
  working: string;
  manifest: Manifest;
}

const SKIP = new Set(["expected", "scenarios", "build", ".git"]);

/** List repo-relative source files (programs, copybooks, data, manifest), sorted. */
export function listFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      if (statSync(full).isDirectory()) {
        if (!SKIP.has(name)) walk(full);
      } else out.push(relative(dir, full).split(sep).join("/"));
    }
  };
  walk(dir);
  return out.sort();
}

export class WorkspaceManager {
  constructor(private readonly home: string) {}

  private wsRoot(id: string): string {
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error(`bad workspace id: ${id}`);
    return join(this.home, "workspaces", id);
  }

  /** Create (or replace) a workspace by copying a source repository. */
  create(sourceRepo: string, id = "demo"): Workspace {
    const root = this.wsRoot(id);
    rmSync(root, { recursive: true, force: true });
    mkdirSync(root, { recursive: true });
    const filter = (src: string): boolean => !SKIP.has(basename(src)) || src === sourceRepo;
    cpSync(sourceRepo, join(root, "baseline"), { recursive: true, filter });
    cpSync(sourceRepo, join(root, "working"), { recursive: true, filter });
    return this.get(id);
  }

  get(id: string): Workspace {
    const root = this.wsRoot(id);
    const baseline = join(root, "baseline");
    if (!existsSync(baseline)) throw new Error(`workspace not found: ${id}`);
    const info = join(root, "analysis.json");
    const manifest = existsSync(info)
      ? parseManifest(JSON.stringify(JSON.parse(readFileSync(info, "utf8")).suggested))
      : parseManifest(readFileSync(join(baseline, "cobalt.json"), "utf8"));
    return { id, root, baseline, working: join(root, "working"), manifest };
  }

  /** Restore the working copy from the baseline. */
  reset(id: string): Workspace {
    const ws = this.get(id);
    rmSync(ws.working, { recursive: true, force: true });
    cpSync(ws.baseline, ws.working, { recursive: true });
    return ws;
  }

  readFile(ws: Workspace, side: "baseline" | "working", rel: string): string {
    return readFileSync(confine(side === "baseline" ? ws.baseline : ws.working, rel), "utf8");
  }

  /** Write into the working copy only — the baseline is never modified. */
  writeWorkingFile(ws: Workspace, rel: string, content: string): void {
    writeFileSync(confine(ws.working, rel), content);
  }

  /** Files that differ between baseline and working copy. */
  changedFiles(ws: Workspace): Record<string, string> {
    const out: Record<string, string> = {};
    for (const rel of listFiles(ws.working)) {
      const base = join(ws.baseline, rel);
      const now = readFileSync(join(ws.working, rel), "utf8");
      if (!existsSync(base) || readFileSync(base, "utf8") !== now) out[rel] = now;
    }
    return out;
  }

  /** New run directory under `<home>/runs/`. */
  newRun(): { id: string; dir: string } {
    const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
    const dir = join(this.home, "runs", id);
    mkdirSync(dir, { recursive: true });
    return { id, dir };
  }
}
