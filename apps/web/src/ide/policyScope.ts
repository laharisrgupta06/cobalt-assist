/**
 * Files to send with a /policy request, so the lineage check starts from the right copybook. Only files the
 * developer pointed at: the attached file, `@` references, copybooks or programs named in the text, and
 * COPY statements in the selected lines. Empty when nothing was pointed at; scope is never required.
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
): string[] {
  const known = new Set(files);
  const byName = new Map<string, string>();
  for (const f of files) byName.set(stem(f), f);
  for (const p of repo?.programs ?? []) byName.set(p.id.toUpperCase(), p.file);
  for (const c of repo?.copybooks ?? []) byName.set(c.name.toUpperCase(), c.file);

  const out: string[] = [];
  const add = (f: string | undefined) => {
    if (f && known.has(f) && !out.includes(f)) out.push(f);
  };
  for (const f of m.scope ?? []) add(f);
  for (const w of m.text.toUpperCase().match(/[A-Z0-9][A-Z0-9_-]*/g) ?? []) add(byName.get(w));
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
  return out.slice(0, MAX);
}
