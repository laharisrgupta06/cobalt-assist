/**
 * Structured parts of an assistant answer, each rendered as its own block so explanations, proposals,
 * criteria and impact never blur into one text: all of it is shown exactly as the server returned it.
 */
import { ChevronRight, FilePen, ListChecks, Waypoints } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { Answer } from "../../api/v1";
import { useProposalReview } from "../../chat/proposalReview";
import { CodeBlock } from "../CodeBlock";

function Card({
  icon: Icon,
  title,
  badge,
  children,
}: {
  icon: typeof FilePen;
  title: string;
  badge?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-sm border border-rule bg-surface">
      <header className="flex h-8 items-center gap-2 border-b border-rule px-3 text-xs font-semibold text-ink-2">
        <Icon size={14} strokeWidth={1.75} aria-hidden />
        <span>{title}</span>
        {badge ? <span className="ml-auto font-normal">{badge}</span> : null}
      </header>
      <div className="space-y-2 p-3 text-sm">{children}</div>
    </section>
  );
}

function List({ title, items, mono = false }: { title: string; items: string[]; mono?: boolean }) {
  if (!items.length) return null;
  return (
    <div>
      <h4 className="text-xs text-ink-3">{title}</h4>
      <ul className={`mt-1 space-y-0.5 ${mono ? "font-mono text-xs" : ""}`}>
        {items.map((x, i) => (
          <li key={i} className="break-words text-ink">
            {x}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ProposalCard({
  p,
  checks,
}: {
  p: NonNullable<Answer["proposal"]>;
  checks?: string[];
}) {
  const [diff, setDiff] = useState(false);
  const files = Object.keys(p.changes);
  const review = useProposalReview();
  const state = review?.stateOf(p.id) ?? null;
  const badge =
    state === "reviewing"
      ? "under review in the editor"
      : state === "applied"
        ? "applied locally"
        : p.status;
  return (
    <Card
      icon={FilePen}
      title="Change proposal"
      badge={<span className="text-ink-3">{badge}</span>}
    >
      {p.summary ? <p className="text-ink">{p.summary}</p> : null}
      {review && p.status === "pending" && state === null ? (
        <button
          type="button"
          onClick={() => review.review(p)}
          className="self-start rounded-sm border border-accent px-2 py-0.5 text-xs text-accent hover:bg-accent-tint"
        >
          Review in the editor
        </button>
      ) : null}
      <List title={`Files (${files.length})`} items={files} mono />
      <p className="text-xs text-ink-3">
        {p.edits.length} edit{p.edits.length === 1 ? "" : "s"}, anchored to the original lines.
      </p>
      <List title="Assumptions" items={p.assumptions} />
      <List title="Warnings" items={p.warnings} />
      {p.semantic.length ? (
        <div>
          <h4 className="text-xs text-ink-3">Structural changes (parsed, not AI)</h4>
          <table className="mt-1 w-full text-xs">
            <thead>
              <tr className="text-left text-ink-3">
                <th className="font-normal">Fact</th>
                <th className="font-normal">Before</th>
                <th className="font-normal">After</th>
              </tr>
            </thead>
            <tbody>
              {p.semantic.map((s) => (
                <tr key={s.key} className="border-t border-rule align-top">
                  <td className="py-0.5 pr-2 font-mono break-all text-ink">{s.key}</td>
                  <td className="py-0.5 pr-2 font-mono break-all text-ink-2">{s.before ?? "—"}</td>
                  <td className="py-0.5 font-mono break-all text-ink-2">{s.after ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <List title="Validation required" items={checks ?? p.requiredValidation} />
      {p.diff ? (
        <div>
          <button
            type="button"
            onClick={() => setDiff((d) => !d)}
            aria-expanded={diff}
            className="flex items-center gap-1 text-xs text-accent hover:underline"
          >
            <ChevronRight
              size={12}
              strokeWidth={2}
              aria-hidden
              className={diff ? "rotate-90" : ""}
            />
            {diff ? "Hide diff" : "Show diff"}
          </button>
          {diff ? (
            <div className="mt-2">
              <CodeBlock lang="diff" code={p.diff} />
            </div>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}

export function CriteriaCard({ c }: { c: NonNullable<Answer["criteria"]> }) {
  return (
    <Card
      icon={ListChecks}
      title="Proposed acceptance criteria"
      badge={<span className="text-ink-3">needs your review</span>}
    >
      <p className="text-ink">
        <span className="font-mono text-xs text-ink-3">{c.intent.kind}</span> {c.intent.description}
      </p>
      <List
        title={`Rules (${c.rules.length})`}
        items={c.rules.map(
          (r) => `${r.id}: ${r.description} — ${r.dataset}.${r.field} (${r.mode})`,
        )}
      />
      <List title="Assumptions" items={c.assumptions} />
      <List title="Examples" items={c.examples} />
    </Card>
  );
}

export function ImpactCard({ i }: { i: NonNullable<Answer["impact"]> }) {
  return (
    <Card icon={Waypoints} title="Impact (analyser)">
      <List title="Programs" items={i.programs} mono />
      <List title="Datasets" items={i.datasets} mono />
      <List title="Hazards" items={i.hazards} />
      {!i.programs.length && !i.datasets.length && !i.hazards.length ? (
        <p className="text-ink-3">Nothing else is affected.</p>
      ) : null}
    </Card>
  );
}
