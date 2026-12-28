/**
 * Files to send with a /policy request, so the lineage check starts from the right copybook. Only files the
 * developer pointed at: the attached file, `@` references, copybooks or programs named in the text, and
 * COPY statements in the selected lines. Empty when nothing was pointed at; scope is never required.
 * The server looks for the policy's fields only inside a non-empty scope, so the files that declare them
 * are added: those of fields named in the text, and the attached program's copybooks unless the
 * developer already pointed at one.
 */
import type { RepoInfo } from "../api/types";
import type { Selection } from "../chat/reducer";

interface Input {
  text: string;
  filePath?: string;
  scope?: readonly string[];
  selection?: Selection;
}

const MAX = 12; // the server's limit for `scope`
const stem = (path: string) => (path.split("/").pop() ?? path).replace(/\.\w+$/, "").toUpperCase();

export function policyScope(
  m: Input,
  repo: Pick<RepoInfo, "programs" | "copybooks"> | null,
  files: readonly string[],
  read: (path: string) => string | undefined,
  /** The one file declaring a data item, if there is exactly one. */
  declaredIn: (name: string) => string | undefined = () => undefined,
): string[] {
  // The server analyses only COBOL sources and refuses a scope with any other file, such as the
  // ACCOUNTS.dat that the word "accounts" would name.
  const known = new Set(files.filter((f) => /\.(cbl|cob|cobol|cpy|copy)$/i.test(f)));
  const byName = new Map<string, string>();
  for (const f of known) byName.set(stem(f), f);
  for (const p of repo?.programs ?? []) byName.set(p.id.toUpperCase(), p.file);
  for (const c of repo?.copybooks ?? []) byName.set(c.name.toUpperCase(), c.file);

  const out: string[] = [];
  const add = (f: string | undefined) => {
    if (f && known.has(f) && !out.includes(f)) out.push(f);
  };
  for (const f of m.scope ?? []) add(f);
  const words = m.text.toUpperCase().match(/[A-Z0-9][A-Z0-9_-]*/g) ?? [];
  for (const w of words) add(byName.get(w));
  if (m.filePath) {
    if (m.selection) {
      const lines = (read(m.filePath) ?? "").split("\n");
      const picked = lines.slice(m.selection.startLine - 1, m.selection.endLine);
      for (const l of picked)
        // Column 7 holds the comment indicator in fixed format.
        if (l[6] !== "*" && l[6] !== "/")
          add(byName.get(/\bCOPY\s+["']?([\w-]+)/i.exec(l)?.[1]?.toUpperCase() ?? ""));
    }
    add(m.filePath);
  }
  if (!out.length) return out;
  for (const w of words) add(declaredIn(w));
  const books = new Set(repo?.copybooks.map((c) => c.file));
  if (!out.some((f) => books.has(f)))
    for (const c of repo?.programs.find((p) => p.file === m.filePath)?.copies ?? [])
      add(byName.get(c.toUpperCase()));
  return out.slice(0, MAX);
}
