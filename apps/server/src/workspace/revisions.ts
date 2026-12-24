import { randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { Fault, digest } from "../ai/sessions.js";
import { RepoService } from "../repo-service.js";
import { indexFor } from "../ai/lineage.js";
import { listFiles, type Workspace } from "./manager.js";
import { confine } from "./paths.js";
import { book, program } from "./import.js";

export type Changes = Record<string, string>;
type Head = { revision: string; approved: Changes; clean: boolean };
export function fingerprint(dir: string) {
  return digest(listFiles(dir).map((path) => [path, readFileSync(confine(dir, path), "utf8")]));
}
// Single-server compare-and-swap. No await is allowed between reading HEAD and renaming it.
// Each request keeps its original snapshot, including while compilation is awaiting a child.
export class Revisions {
  readonly pointer: string;
  readonly original: string;
  constructor(readonly source: Workspace) {
    this.pointer = join(source.root, "HEAD.json");
    this.original = fingerprint(source.baseline);
    if (!existsSync(this.pointer)) this.publish(source.working, {}, {});
  }
  head(): Head {
    return JSON.parse(readFileSync(this.pointer, "utf8"));
  }
  folder(revision: string) {
    return join(this.source.root, "snapshots", revision);
  }
  current(revision: string) {
    if (this.head().revision !== revision)
      throw new Fault(409, "stale", "Reload workspace before applying changes");
  }
  open() {
    const head = this.head();
    const path = this.folder(head.revision);
    return {
      ...this.source,
      baseline: path,
      working: path,
      revision: head.revision,
      isCurrent: () => this.head().revision === head.revision,
    };
  }
  save(expected: string, changes: Changes, approve = false) {
    this.current(expected);
    if (
      !changes ||
      Array.isArray(changes) ||
      typeof changes !== "object" ||
      !Object.keys(changes).length
    )
      throw new Fault(400, "invalid", "Provide source changes");
    const prev = this.head(),
      dir = this.folder(expected);
    const paths = new Set(listFiles(dir));
    for (const [name, text] of Object.entries(changes)) {
      if (
        !paths.has(name) ||
        (!book.test(name) && !program.test(name)) ||
        typeof text !== "string" ||
        text.includes("\0") ||
        Buffer.byteLength(text) > 2097152
      )
        throw new Fault(400, "invalid", "Expected an existing COBOL source or copybook");
    }
    const approved = { ...prev.approved };
    for (const [name, text] of Object.entries(changes)) {
      if (approve) approved[name] = text;
      else if (approved[name] !== text) delete approved[name];
    }
    return this.publish(dir, changes, approved);
  }
  reset(expected: string) {
    this.current(expected);
    return this.publish(this.source.baseline, {}, {});
  }
  private publish(from: string, changes: Changes, approved: Changes) {
    const revision = randomUUID();
    const dir = this.folder(revision),
      tmp = this.pointer + "." + revision;
    mkdirSync(join(this.source.root, "snapshots"), { recursive: true });
    try {
      cpSync(from, dir, { recursive: true, errorOnExist: true, force: false });
      for (const [name, text] of Object.entries(changes)) writeFileSync(confine(dir, name), text);
      const repo = new RepoService({ ...this.source, baseline: dir, working: dir });
      indexFor({ repo }, revision);
      const next = { revision, approved, clean: fingerprint(dir) === this.original };
      writeFileSync(tmp, JSON.stringify(next), { flag: "wx" });
      renameSync(tmp, this.pointer);
      return { workspaceId: this.source.id, revision, diagnostics: repo.analysis.diagnostics };
    } catch (e) {
      rmSync(dir, { force: true, recursive: true });
      rmSync(tmp, { force: true });
      throw e;
    }
  }
}
