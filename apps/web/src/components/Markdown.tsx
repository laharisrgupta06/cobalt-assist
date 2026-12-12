/**
 * Minimal, safe Markdown renderer (no HTML injection) for streamed explanations, with clickable
 * `[[FILE:START-END]]` citation chips coloured by their verification status.
 */
import { Fragment, type ReactNode } from "react";

export type CiteStatus = "verified" | "unverified" | "pending";

export interface Citation {
  file: string;
  start: number;
  end: number;
}

interface Props {
  text: string;
  citeStatus: (c: Citation) => { status: CiteStatus; reason?: string };
  onCite: (c: Citation) => void;
}

const INLINE = /(\[\[([^\]:]+):(\d+)(?:-(\d+))?\]\]|\*\*[^*]+\*\*|`[^`]+`)/g;

export function Markdown({ text, citeStatus, onCite }: Props) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: ReactNode[] } | null = null;
  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(
      <Tag
        key={blocks.length}
        className={`${list.ordered ? "list-decimal" : "list-disc"} ml-5 space-y-1`}
      >
        {list.items.map((it, i) => (
          <li key={i}>{it}</li>
        ))}
      </Tag>,
    );
    list = null;
  };
  const inline = (s: string): ReactNode[] => {
    const out: ReactNode[] = [];
    let last = 0;
    for (const m of s.matchAll(INLINE)) {
      const i = m.index ?? 0;
      if (i > last) out.push(s.slice(last, i));
      const tok = m[0];
      if (tok.startsWith("[[")) {
        const c = { file: (m[2] ?? "").trim(), start: Number(m[3]), end: Number(m[4] ?? m[3]) };
        const { status, reason } = citeStatus(c);
        const cls =
          status === "verified"
            ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-300"
            : status === "unverified"
              ? "border-amber-500/70 bg-amber-500/15 text-amber-300"
              : "border-slate-500/60 bg-slate-500/10 text-slate-300";
        const icon = status === "verified" ? "✓" : status === "unverified" ? "⚠" : "…";
        out.push(
          <button
            key={i}
            type="button"
            onClick={() => onCite(c)}
            title={
              reason ?? (status === "verified" ? "Citation verified against the context" : status)
            }
            className={`mx-0.5 inline-flex items-center gap-1 rounded border px-1.5 py-0 font-mono text-[11px] hover:brightness-125 ${cls}`}
          >
            {icon} {c.file.split("/").pop()}:{c.start}
            {c.end !== c.start ? `-${c.end}` : ""}
          </button>,
        );
      } else if (tok.startsWith("**")) out.push(<strong key={i}>{tok.slice(2, -2)}</strong>);
      else
        out.push(
          <code key={i} className="rounded bg-slate-700/60 px-1 font-mono text-[12px]">
            {tok.slice(1, -1)}
          </code>,
        );
      last = i + tok.length;
    }
    if (last < s.length) out.push(s.slice(last));
    return out;
  };
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) blocks.push(<p key={blocks.length}>{inline(para.join(" "))}</p>);
    para = [];
  };
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const num = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    const head = /^(#{1,4})\s+(.*)$/.exec(line);
    if (bullet || num) {
      flushPara();
      const ordered = Boolean(num);
      if (list && list.ordered !== ordered) flush();
      list ??= { ordered, items: [] };
      list.items.push(<Fragment>{inline((bullet?.[1] ?? num?.[1]) || "")}</Fragment>);
    } else if (head) {
      flushPara();
      flush();
      blocks.push(
        <h4 key={blocks.length} className="mt-2 font-semibold text-slate-100">
          {inline(head[2] ?? "")}
        </h4>,
      );
    } else if (!line.trim()) {
      flushPara();
      flush();
    } else {
      flush();
      para.push(line.trim());
    }
  }
  flushPara();
  flush();
  return <div className="space-y-2 text-[13px] leading-relaxed text-slate-200">{blocks}</div>;
}
