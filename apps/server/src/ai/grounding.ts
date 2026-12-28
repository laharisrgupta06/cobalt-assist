import {
  analyzeImpact,
  buildContextPack,
  splitLines,
  seedsForLines,
  estimateTokens,
  type ContextPack,
} from "@cobalt/core";
import type { RepoService } from "../repo-service.js";
import type { Conversation, MessageRequest, Action } from "./contracts.js";
import { withoutMargins } from "./anchors.js";
import { requireValid } from "./sessions.js";
import { packRanges, verifyAnswer } from "./verify.js";

export function selection(repo: RepoService, m: MessageRequest) {
  const f = m.filePath;
  if (f !== undefined) requireValid(Object.hasOwn(repo.analysis.files, f), "Unknown source");
  const r = m.selection;
  if (!r) return;
  requireValid(f, "Selection needs filePath");
  const lines = splitLines(repo.analysis.files[f]!);
  const { startLine: start, endLine: end, startColumn: x, endColumn: y } = r;
  requireValid(
    start <= end &&
      end <= lines.length &&
      x <= lines[start - 1]!.length + 1 &&
      y <= lines[end - 1]!.length + 1 &&
      (start !== end || y > x),
    "Invalid selection",
  );
  return { file: f, start, end: y === 1 ? end - 1 : end };
}

export function retrieve(
  repo: RepoService,
  c: Conversation,
  m: MessageRequest,
  task: Action,
  budget: number,
  places: { file: string; line: number }[] = [],
) {
  const a = repo.analysis,
    g = a.graph,
    range = selection(repo, m);
  const query = m.instruction.toUpperCase();
  const names = new Set(query.split(/[^A-Z0-9-]+/));
  const nodes = [...g.nodes.values()];
  const files = Object.keys(a.files).filter((f) =>
    query.includes(f.split("/").at(-1)!.toUpperCase()),
  );
  const focus = [...new Set([...(m.filePath ? [m.filePath] : []), ...files, ...(m.scope ?? [])])];
  for (const f of focus) requireValid(Object.hasOwn(a.files, f), "Unknown source");
  const direct = [
    ...(range ? seedsForLines(g, range.file, [range.start, range.end]) : []),
    ...nodes.filter((n) => names.has(n.label.toUpperCase())).map((n) => n.id),
    ...focus.flatMap((f) =>
      nodes
        .filter(
          (n) => n.origin?.file === f && ["paragraph", "copybook", "program"].includes(n.kind),
        )
        .slice(0, 6)
        .map((n) => n.id),
    ),
  ];
  const hits = repo.search.search(m.instruction.replace(/^\/\w+\s*/, ""), 6).map((h) => h.id);
  const prior = c.messages
    .slice(-4)
    .flatMap((t) => t.context?.symbols ?? [])
    .filter((id) => g.node(id));
  const roots = [...new Set([...direct, ...hits.slice(0, 2), ...prior])].slice(0, 18);
  const edges = roots
    .flatMap((id) => [...g.outgoing(id), ...g.incoming(id)])
    .filter((e) => !["CONTAINS", "CHILD_OF"].includes(e.kind));
  const dependencies = edges.flatMap((e) => [e.from, e.to]).filter((id) => !roots.includes(id));
  const seeds = [...new Set([...direct, ...dependencies.slice(0, 10), ...prior, ...hits])].slice(
    0,
    36,
  );
  const impact = analyzeImpact(g, roots, a.hazards);
  const pack = buildContextPack(a, repo.search, { task, budget: 1e7, seeds, impact });
  const items: ContextPack["items"] = [];
  let used = 0;
  const ranges: { file: string; start: number; end: number }[] = [];
  function add(file: string, start: number, end: number, label: string, required = false) {
    const lines = splitLines(a.files[file] ?? "");
    if (start < 1 || end > lines.length || start > end) return;
    if (ranges.some((r) => r.file === file && r.start <= end && r.end >= start)) return;
    const ref = file + ":" + start + "-" + end;
    const text = withoutMargins(lines, lines.slice(start - 1, end).join("\n"))
      .split("\n")
      .map((l, i) => i + start + "|" + l)
      .join("\n");
    const tokens = estimateTokens(text + label + ref) + 6;
    if (used + tokens > budget) {
      requireValid(!required, "Selection exceeds context budget");
      pack.dropped.push({ ref, label, tokens });
      return;
    }
    used += tokens;
    ranges.push({ file, start, end });
    items.push({ ref, label, kind: "paragraph", text, tokens, priority: 0 });
  }
  if (range) {
    const p = a.programs
      .flatMap((x) => x.proc.paragraphs)
      .find(
        (x) =>
          x.origin.file === range.file && x.origin.line <= range.start && x.endLine >= range.end,
      );
    if (p) add(range.file, p.origin.line, p.endLine, p.name + " (contains selection)");
    if (!items.length) add(range.file, range.start, range.end, "selected lines", true);
  }
  // An error can be reported some lines after its cause, so most of the room goes before it.
  for (const f of new Set(places.map((p) => p.file))) {
    const last = splitLines(a.files[f] ?? "").length;
    if (last <= 40) continue; // shown whole below
    let open: { start: number; end: number } | undefined;
    const show = () => open && add(f, open.start, open.end, "around an error or a saved change");
    for (const line of places
      .flatMap((p) => (p.file === f ? [p.line] : []))
      .sort((x, y) => x - y)) {
      const start = Math.max(1, line - 14),
        end = Math.min(last, line + 8);
      if (open && start <= open.end + 1) open.end = Math.max(open.end, end);
      else {
        show();
        open = { start, end };
      }
    }
    show();
  }
  for (const f of focus) {
    const lines = splitLines(a.files[f] ?? "");
    if (lines.length && lines.length <= 40) add(f, 1, lines.length, "source");
    else if (
      lines.length &&
      !seeds.some((id) => g.node(id)?.origin?.file === f && id.startsWith("para:"))
    )
      add(f, 1, Math.min(10, lines.length), "header excerpt");
  }
  for (const i of pack.items) {
    if (i.kind === "table" || i.kind === "hazard") continue;
    const r = packRanges({ ...pack, items: [i] })[0];
    if (r) add(r.file, r.start, r.end, i.label);
  }
  const symbols = nodes
    .filter(
      (n) =>
        n.origin &&
        ranges.some(
          (r) => r.file === n.origin!.file && r.start <= n.origin!.line && r.end >= n.origin!.line,
        ),
    )
    .map((n) => n.id);
  return {
    pack: { ...pack, items, totalTokens: used },
    impact,
    paths: edges.slice(0, 12).map(({ from, kind, to }) => ({ from, kind, to })),
    info: {
      symbols: [...new Set([...seeds.filter((id) => symbols.includes(id)), ...symbols])].slice(
        0,
        24,
      ),
      refs: items.map((i) => i.ref),
      tokens: used,
      dropped: pack.dropped.length,
    },
  };
}
export function citations(repo: RepoService, pack: ContextPack, text: string, revision: string) {
  const v = verifyAnswer(text, pack, repo.knownNames());
  const warnings = v.unknownIdentifiers.map((x) => "Unknown identifier " + x);
  let cursor = 0;
  const refs = v.citations.map((x) => {
    const lines = Object.hasOwn(repo.analysis.files, x.file)
      ? splitLines(repo.analysis.files[x.file]!)
      : [];
    const pos = text.indexOf(x.text, cursor);
    cursor = pos + x.text.length;
    const prefix = text.slice(0, pos);
    const symbol = /\x60([A-Z0-9-]+)\x60\s*$/i.exec(prefix)?.[1]?.toUpperCase();
    if (
      !x.valid ||
      x.start < 1 ||
      x.end > lines.length ||
      (symbol &&
        !lines
          .slice(x.start - 1, x.end)
          .join(" ")
          .toUpperCase()
          .split(/[^A-Z0-9-]+/)
          .includes(symbol))
    ) {
      warnings.push("Unverified " + x.text);
      return { ...x, revision, valid: false, reason: x.reason ?? "Source or symbol mismatch" };
    }
    return { ...x, revision };
  });
  if (!refs.some((r) => r.valid))
    warnings.push("No verified source citation. Treat as interpretation.");
  return { citations: refs, warnings };
}
