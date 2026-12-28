/**
 * Structured parts of an assistant answer, each rendered as its own block so explanations, proposals,
 * criteria and impact never blur into one text: all of it is shown exactly as the server returned it.
 */
import { ChevronRight, FilePen, ListChecks, Waypoints } from "lucide-react";
import { useState, type ReactNode } from "react";
import { projectMode } from "../../api/client";
import type { Answer } from "../../api/v1";
import { usePolicyReview, useProposalReview } from "../../chat/proposalReview";
import type { AssistantItem } from "../../chat/reducer";
import { STANDING, standingOf } from "../../chat/restore";
import { importNote } from "../../ide/execution";
import { ruleText } from "../../ide/ruleText";
import { stageOf } from "../../ide/usePolicyReview";
import { storedRun } from "../../ide/useValidation";
import { VerdictBadge } from "../ide/VerdictBadge";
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
  issue,
}: {
  p: NonNullable<Answer["proposal"]>;
  checks?: string[];
  issue?: AssistantItem["proposalIssue"];
}) {
  const [diff, setDiff] = useState(false);
  const files = Object.keys(p.changes);
  const review = useProposalReview();
  const state = review?.stateOf(p.id) ?? null;
  const standing = standingOf(p, review?.revision ?? null, issue);
  const badge =
    state === "reviewing"
      ? "under review in the editor"
      : state === "applied"
        ? "applied locally"
        : STANDING[standing].label;
  const evidence = storedRun(p);
  return (
    <Card
      icon={FilePen}
      title="Change proposal"
      badge={<span className="text-ink-3">{badge}</span>}
    >
      {p.summary ? <p className="text-ink">{p.summary}</p> : null}
      {STANDING[standing].why && state === null ? (
        <p role="note" className="rounded-sm bg-warn-tint px-2 py-1 text-xs text-ink">
          {STANDING[standing].why}
        </p>
      ) : null}
      {review && standing === "open" && state === null ? (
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
      {projectMode === "analysis" ? (
        <p className={`text-xs font-semibold ${importNote(p.compiled).color}`}>
          {importNote(p.compiled).text}
        </p>
      ) : (
        <List title="Validation required" items={checks ?? p.requiredValidation} />
      )}
      {evidence ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <VerdictBadge run={evidence} />
          {review ? (
            <button
              type="button"
              className="text-accent hover:underline"
              onClick={() => review.evidence(p)}
            >
              Show evidence
            </button>
          ) : null}
        </div>
      ) : null}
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

const STAGE = {
  open: "needs your review",
  drafted: "reviewed, not confirmed",
  confirmed: "confirmed by you",
} as const;

export function CriteriaCard({
  c,
  review,
}: {
  c: NonNullable<Answer["criteria"]>;
  review?: Answer["policyReview"] | undefined;
}) {
  const policy = usePolicyReview();
  const stage = review ? (policy?.stage(review) ?? stageOf(review)) : "open";
  return (
    <Card
      icon={ListChecks}
      title="Proposed acceptance criteria"
      badge={<span className="text-ink-3">{STAGE[stage]}</span>}
    >
      <p className="text-ink">
        <span className="font-mono text-xs text-ink-3">{c.intent.kind}</span> {c.intent.description}
      </p>
      <List
        title={`Rules (${c.rules.length})`}
        items={c.rules.map((r) => {
          const t = ruleText(r);
          return t
            ? `${r.id}: ${t.sentence}${t.caution ? ` ${t.caution}` : ""}`
            : `${r.id}: ${r.description} — ${r.dataset}.${r.field} (${r.mode})`;
        })}
      />
      <List title="Assumptions" items={c.assumptions} />
      <List title="The AI's own examples (not checked)" items={c.examples} />
      {review ? (
        <ImpactCheck review={review} onOpen={() => policy?.open(c, review)} />
      ) : (
        <p className="text-xs text-ink-3">
          No business impact review was returned with this policy.
        </p>
      )}
    </Card>
  );
}

/** What the source analysis found that a rule leaves out, and the way to its review page. */
export function ImpactCheck({
  review,
  disabled = false,
  onOpen,
}: {
  review: NonNullable<Answer["policyReview"]>;
  disabled?: boolean;
  onOpen: () => void;
}) {
  const policy = usePolicyReview();
  const n = review.potentiallyMissingFields.length;
  return (
    <div className="rounded-sm border border-rule bg-sunken px-2 py-1.5 text-xs">
      <p className="text-ink-2">
        <span className="font-semibold text-ink">Business impact check (analysis, not AI):</span>{" "}
        {n
          ? `${n} field${n === 1 ? "" : "s"} may also change but ${n === 1 ? "is" : "are"} not in this policy.`
          : "no additional fields found by the source analysis."}
      </p>
      {policy ? (
        <button
          type="button"
          disabled={disabled}
          onClick={onOpen}
          className="mt-1 rounded-sm border border-accent px-2 py-0.5 text-accent enabled:hover:bg-accent-tint disabled:opacity-60"
        >
          {policy.stage(review) === "open" ? "Review business impact" : "Open the saved review"}
        </button>
      ) : null}
    </div>
  );
}

/** `summary`: the answer is not about impact, so the detail starts folded under a one-line count. */
export function ImpactCard({
  i,
  summary = false,
}: {
  i: NonNullable<Answer["impact"]>;
  summary?: boolean;
}) {
  const [open, setOpen] = useState(!summary);
  if (!open)
    return (
      <button
        type="button"
        aria-expanded={false}
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 text-xs text-ink-3 hover:text-ink"
      >
        <Waypoints size={13} strokeWidth={1.75} aria-hidden />
        Impact (analyser): {i.programs.length} programs, {i.datasets.length} datasets,{" "}
        {i.hazards.length} hazards
        <ChevronRight size={12} strokeWidth={2} aria-hidden />
      </button>
    );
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
