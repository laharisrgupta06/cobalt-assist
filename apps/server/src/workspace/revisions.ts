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
import { z } from "zod";
import { Fault, digest } from "../ai/sessions.js";
import { RepoService } from "../repo-service.js";
import { indexFor } from "../ai/lineage.js";
import { listFiles, type Workspace } from "./manager.js";
import { confine } from "./paths.js";
import { book, program } from "./import.js";
import { newSourceProblem, requiredFiles } from "./source-paths.js";

export type Changes = Record<string, string>;
export const operationZ = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("create"), path: z.string(), text: z.string() }),
  z.strictObject({ type: z.literal("rename"), from: z.string(), to: z.string() }),
  z.strictObject({ type: z.literal("delete"), path: z.string() }),
]);
export type FileOperation = z.infer<typeof operationZ>;
const source = (path: string) => book.test(path) || program.test(path);
const validText = (text: unknown): text is string =>
  typeof text === "string" && !text.includes("\0") && Buffer.byteLength(text) <= 2097152;
type Head = {
  revision: string;
  approved: Changes;
  clean: boolean;
  /** The revisions before this one, newest first. */
  earlier?: string[];
};
const MAX_EARLIER = 10;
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
  /** `created` names the new files in `changes`. Everything else must already exist. */
  save(expected: string, changes: Changes, approve = false, created: readonly string[] = []) {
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
    const files = listFiles(dir);
    for (const [name, text] of Object.entries(changes)) {
      const others = [...files, ...created.filter((f) => f !== name)];
      const problem = created.includes(name)
        ? newSourceProblem(name, this.source.manifest, others, [dir])
        : files.includes(name) && source(name)
          ? undefined
          : "Expected an existing COBOL source or copybook";
      if (problem) throw new Fault(400, "invalid", problem);
      if (!validText(text)) throw new Fault(400, "invalid", "Expected COBOL text of at most 2 MB");
    }
    const approved = { ...prev.approved };
    for (const [name, text] of Object.entries(changes)) {
      if (approve) approved[name] = text;
      else if (approved[name] !== text) delete approved[name];
    }
    return this.publish(dir, changes, approved);
  }
  /** Creates, renames or deletes one program or copybook, as a new revision. */
  operate(expected: string, op: FileOperation) {
    this.current(expected);
    const dir = this.folder(expected),
      files = listFiles(dir),
      { manifest } = this.source;
    const refuse = (reason: string | undefined) => {
      if (reason) throw new Fault(400, "invalid", reason);
    };
    const { approved } = this.head();
    if (op.type === "create") {
      refuse(newSourceProblem(op.path, manifest, files, [dir]));
      if (!validText(op.text)) refuse("Expected COBOL text of at most 2 MB");
      return this.publish(dir, { [op.path]: op.text }, approved);
    }
    const path = op.type === "rename" ? op.from : op.path;
    if (!files.includes(path) || !source(path)) refuse("Expected an existing program or copybook");
    if (requiredFiles(dir, manifest, files).has(path))
      refuse(`cobalt.json names ${path}, so the build and the jobs need it`);
    const { [path]: _, ...rest } = approved;
    if (op.type === "delete") {
      if (program.test(path) && files.filter((f) => program.test(f)).length === 1)
        refuse("A project needs at least one program");
      return this.publish(dir, {}, rest, (to) => rmSync(confine(to, path)));
    }
    if (book.test(op.from) !== book.test(op.to)) refuse("A rename cannot change the kind of file");
    // Changing only upper and lower case is a rename too, even where the disk treats both as one name.
    const recased = op.from !== op.to && op.from.toLowerCase() === op.to.toLowerCase();
    refuse(
      newSourceProblem(
        op.to,
        manifest,
        files.filter((f) => f !== op.from || op.from === op.to),
        recased ? [] : [dir],
      ),
    );
    return this.publish(dir, {}, rest, (to) =>
      renameSync(confine(to, op.from), confine(to, op.to)),
    );
  }
  /** Files the current revision has and the protected original does not, and the reverse. */
  difference() {
    const before = listFiles(this.source.baseline),
      now = listFiles(this.folder(this.head().revision));
    return {
      added: now.filter((f) => !before.includes(f)),
      removed: before.filter((f) => !now.includes(f)),
    };
  }
  reset(expected: string) {
    this.current(expected);
    return this.publish(this.source.baseline, {}, {});
  }
  private publish(
    from: string,
    changes: Changes,
    approved: Changes,
    arrange?: (dir: string) => void,
  ) {
    const revision = randomUUID();
    const prev = existsSync(this.pointer) ? this.head() : undefined;
    const earlier = prev ? [prev.revision, ...(prev.earlier ?? [])].slice(0, MAX_EARLIER) : [];
    const dir = this.folder(revision),
      tmp = this.pointer + "." + revision;
    mkdirSync(join(this.source.root, "snapshots"), { recursive: true });
    try {
      cpSync(from, dir, { recursive: true, errorOnExist: true, force: false });
      for (const [name, text] of Object.entries(changes)) writeFileSync(confine(dir, name), text);
      arrange?.(dir);
      const repo = new RepoService({ ...this.source, baseline: dir, working: dir });
      indexFor({ repo }, revision);
      const next: Head = {
        revision,
        approved,
        clean: fingerprint(dir) === this.original,
        earlier,
      };
      writeFileSync(tmp, JSON.stringify(next), { flag: "wx" });
      renameSync(tmp, this.pointer);
      return { workspaceId: this.source.id, revision, diagnostics: repo.analysis.diagnostics };
    } catch (e) {
      rmSync(dir, { force: true, recursive: true });
      rmSync(tmp, { force: true });
      const twin = /duplicate ID program:(\S+)/.exec(String(e))?.[1];
      if (twin)
        throw new Fault(
          400,
          "invalid",
          `Two programs would have the PROGRAM-ID ${twin}. Give each program its own`,
        );
      throw e;
    }
  }
}
