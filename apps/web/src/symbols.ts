/**
 * Resolve a COBOL word under the cursor to a data-item node of the full graph, and load its data dictionary
 * entry. A field inside a constant table (e.g. SLAB-RATE) shows the decoded table of its nearest ancestor.
 */
import { api } from "./api/client";
import type { GraphData, GraphNode, RepoInfo, SymbolInfo } from "./api/types";

export class SymbolIndex {
  private readonly byLabel = new Map<string, GraphNode[]>();
  private readonly programOfFile = new Map<string, string>();
  private readonly cache = new Map<string, Promise<SymbolInfo | undefined>>();

  constructor(graph: GraphData, repo: RepoInfo) {
    for (const n of graph.nodes) {
      if (n.kind !== "data" && n.kind !== "paragraph") continue;
      const key = n.label.toUpperCase();
      (this.byLabel.get(key) ?? this.byLabel.set(key, []).get(key))?.push(n);
    }
    for (const p of repo.programs) this.programOfFile.set(p.file, p.id);
  }

  /** The best node for `word` as seen from `file`, preferring the file's own program. */
  resolve(word: string, file: string): GraphNode | undefined {
    const list = this.byLabel.get(word.toUpperCase());
    if (!list?.length) return undefined;
    const program = this.programOfFile.get(file);
    const data = list.filter((n) => n.kind === "data");
    const pool = data.length ? data : list;
    return (
      (program ? pool.find((n) => n.program === program) : undefined) ??
      pool.find((n) => n.origin?.file === file) ??
      pool[0]
    );
  }

  /** The one file that declares data item `word`, or undefined when none or several do. */
  declaredIn(word: string): string | undefined {
    const files = new Set(
      (this.byLabel.get(word.toUpperCase()) ?? []).flatMap((n) =>
        n.kind === "data" && n.origin ? [n.origin.file] : [],
      ),
    );
    return files.size === 1 ? [...files][0] : undefined;
  }

  load(id: string): Promise<SymbolInfo | undefined> {
    let p = this.cache.get(id);
    if (!p) {
      p = loadWithTable(id).catch(() => undefined);
      this.cache.set(id, p);
    }
    return p;
  }
}

async function loadWithTable(id: string): Promise<SymbolInfo> {
  const info = await api.symbol(id);
  if (info.table || !info.item || info.item.path.length < 2) return info;
  const m = /^data:([^:]+)::/.exec(id);
  if (!m) return info;
  for (let k = info.item.path.length - 1; k >= 1; k--) {
    const parentId = `data:${m[1]}::${info.item.path.slice(0, k).join(".")}`;
    const parent = await api.symbol(parentId).catch(() => undefined);
    if (parent?.table) return { ...info, table: parent.table };
  }
  return info;
}

/** Plain Markdown summary used in the editor hover. */
export function symbolMarkdown(s: SymbolInfo): string {
  const { node, item } = s;
  if (!item) {
    const where = node.origin ? ` — ${node.origin.file}:${node.origin.line}` : "";
    return `**${node.label}** _${node.kind}_${node.program ? ` in ${node.program}` : ""}${where}`;
  }
  const lines = [
    `**${item.name}**${item.pic ? ` \`PIC ${item.pic}\`` : ""} · level ${item.level}`,
    "",
    `${item.description} · offset ${item.offset}, size ${item.size}`,
  ];
  if (s.table) {
    lines.push("", `**Decoded table ${s.table.name}** (${s.table.rows.length} rows)`, "");
    lines.push(
      `| # | ${s.table.columns.join(" | ")} |`,
      `|---|${s.table.columns.map(() => "---").join("|")}|`,
    );
    s.table.rows.forEach((r, i) =>
      lines.push(`| ${i + 1} | ${s.table?.columns.map((c) => r[c] ?? "").join(" | ")} |`),
    );
    lines.push("", "_Decoded from VALUE clauses by the analyser, not by AI._");
  }
  lines.push(
    "",
    `Defined at \`${item.origin.file}:${item.origin.line}\`${item.copybook ? ` (copybook ${item.copybook})` : ""}${node.program ? ` · seen from ${node.program}` : ""}`,
  );
  if (item.value) lines.push("", `VALUE \`${item.value.text}\``);
  if (item.occurs)
    lines.push(
      "",
      `OCCURS ${item.occurs.max}${item.occurs.indexedBy.length ? ` INDEXED BY ${item.occurs.indexedBy.join(", ")}` : ""}`,
    );
  if (item.redefines) lines.push("", `REDEFINES ${item.redefines}`);
  if (item.conditions.length)
    lines.push(
      "",
      `88-levels: ${item.conditions.map((c) => `${c.name} = ${c.values.map((v) => v.from.text).join(", ")}`).join("; ")}`,
    );
  const acc = (label: string, list?: SymbolInfo["readers"]) =>
    list?.length
      ? [`${label}: ${list.map((r) => `${r.paragraph ?? "?"} (${r.program ?? "?"})`).join(", ")}`]
      : [];
  lines.push("", ...acc("Read by", s.readers), "", ...acc("Written by", s.writers));
  lines.push("", "_Right-click → Show in data dictionary_");
  return lines.join("\n");
}
