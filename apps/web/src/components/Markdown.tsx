/**
 * Minimal, safe Markdown renderer (no HTML injection) for streamed explanations, with clickable
 * `[[FILE:START-END]]` citation chips coloured by their verification status, and fenced code blocks.
 */
import { CircleCheck, CircleDashed, TriangleAlert } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { Tooltip } from "../ui/Tooltip";
import { CodeBlock } from "./CodeBlock";

export type CiteStatus = "verified" | "unverified" | "pending";

export interface Citation {
  file: string;
  start: number;
  end: number;
}

interface Props {
  text: string;
  /** `clickable: false` renders the chip without navigation (e.g. citations the server rejected). */
  citeStatus: (c: Citation) => { status: CiteStatus; reason?: string; clickable?: boolean };
  onCite: (c: Citation) => void;
}

const CHIP: Record<CiteStatus, string> = {
  verified: "border-ok bg-ok-tint text-ok hover:bg-surface",
  unverified: "border-hazard bg-hazard-tint text-hazard hover:bg-surface",
  pending: "border-rule-strong bg-pending-tint text-ink-2 hover:bg-surface",
};

const INLINE =
  /(\[\[([^\]:]+):(\d+)(?:-(\d+))?\]\]|\*\*[^*]+\*\*|`[^`]+`|(?<![\w*])\*[^\s*](?:[^*]*[^\s*])?\*(?![\w*]))/g;

export function Markdown({ text, citeStatus, onCite }: Props) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; start: number; items: ReactNode[] } | null = null;
  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(
      <Tag
        key={blocks.length}
        // Steps separated by paragraphs are separate lists; keep the numbers the text gave them.
        {...(list.ordered && list.start !== 1 ? { start: list.start } : {})}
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
        const { status, reason, clickable = true } = citeStatus(c);
        const ref = `${c.file.split("/").pop()}:${c.start}${c.end !== c.start ? `-${c.end}` : ""}`;
        const word =
          status === "verified"
            ? "confirmed"
            : status === "unverified"
              ? "not confirmed"
              : "checking";
        const why =
          reason ?? (status === "verified" ? "Checked against the code sent to the model" : word);
        out.push(
          <Tooltip key={i} label={`${ref}: ${why}`} describes={false}>
            <button
              type="button"
              data-status={status}
              disabled={!clickable}
              onClick={() => onCite(c)}
              aria-label={`Citation ${ref}, ${word}${reason ? `: ${reason}` : ""}${clickable ? ". Open in editor" : ""}`}
              className={`mx-1 inline-flex h-6 items-center gap-1 border px-2 align-middle font-mono text-xs ${CHIP[status]}`}
            >
              {status === "verified" ? (
                <CircleCheck size={14} strokeWidth={1.75} aria-hidden />
              ) : status === "unverified" ? (
                <TriangleAlert size={14} strokeWidth={1.75} aria-hidden />
              ) : (
                <CircleDashed size={14} strokeWidth={1.75} aria-hidden />
              )}
              {ref}
            </button>
          </Tooltip>,
        );
      } else if (tok.startsWith("**")) out.push(<strong key={i}>{tok.slice(2, -2)}</strong>);
      else if (tok.startsWith("*")) out.push(<em key={i}>{inline(tok.slice(1, -1))}</em>);
      else
        out.push(
          <code key={i} className="bg-sunken px-1 font-mono text-[0.9em]">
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
  // GitHub-style tables: consecutive `|` lines; the `|---|` row splits the header from the body.
  let table: string[] = [];
  const cells = (row: string) =>
    row
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim());
  const flushTable = () => {
    if (!table.length) return;
    const rows = table.map(cells);
    table = [];
    const sep = rows.findIndex((r) => r.every((c) => /^:?-{2,}:?$/.test(c)));
    const head = sep > 0 ? rows.slice(0, sep) : [];
    const body = sep >= 0 ? rows.slice(sep + 1) : rows;
    blocks.push(
      <div key={blocks.length} className="max-w-full overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          {head.length ? (
            <thead>
              {head.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <th
                      key={j}
                      scope="col"
                      className="border border-rule bg-sunken px-2 py-1 text-left align-top font-semibold"
                    >
                      {inline(c)}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
          ) : null}
          <tbody>
            {body.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j} className="border border-rule px-2 py-1 align-top">
                    {inline(c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>,
    );
  };
  let fence: { lang: string; lines: string[] } | null = null;
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const mark = /^\s*```\s*([\w-]*)\s*$/.exec(line);
    if (fence) {
      if (mark && !mark[1]) {
        blocks.push(
          <CodeBlock key={blocks.length} lang={fence.lang} code={fence.lines.join("\n")} />,
        );
        fence = null;
      } else fence.lines.push(raw);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flushPara();
      flush();
      table.push(line);
      continue;
    }
    flushTable();
    if (mark) {
      flushPara();
      flush();
      fence = { lang: mark[1] ?? "", lines: [] };
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flushPara();
      flush();
      blocks.push(<hr key={blocks.length} className="border-rule" />);
      continue;
    }
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const num = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    const head = /^(#{1,4})\s+(.*)$/.exec(line);
    if (bullet || num) {
      flushPara();
      const ordered = Boolean(num);
      if (list && list.ordered !== ordered) flush();
      list ??= { ordered, start: Number(num?.[1] ?? 1), items: [] };
      list.items.push(<Fragment>{inline((bullet?.[1] ?? num?.[2]) || "")}</Fragment>);
    } else if (head) {
      flushPara();
      flush();
      blocks.push(
        <h4 key={blocks.length} className="label-caps mt-3 text-ink">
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
  if (fence)
    blocks.push(<CodeBlock key={blocks.length} lang={fence.lang} code={fence.lines.join("\n")} />);
  flushTable();
  flushPara();
  flush();
  return <div className="max-w-[68ch] space-y-3 text-base leading-[1.6] text-ink">{blocks}</div>;
}
