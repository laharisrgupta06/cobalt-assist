/**
 * What the AI thinks an edit should change, before it writes any code. The developer corrects it and
 * confirms it, says that nothing should change, or goes on without a rule. The run is checked against that
 * choice. Names come from the server's lists, so a rule cannot name a field that does not exist.
 * A rule asked for with /policy is only confirmed here; the AI writes code for it on a separate click.
 */
import { CircleCheck, ListChecks, Plus, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { v1, type AiStatus, type Criteria, type PolicyReview, type RuleDraft } from "../../api/v1";
import { usePolicyReview } from "../../chat/proposalReview";
import {
  blankCard,
  cardOf,
  changing,
  criteriaOf,
  isNumber,
  MAX_CONDITIONS,
  unchecked,
  type Check,
  type Condition,
  type RuleCardState,
} from "../../chat/ruleCard";
import { OPS } from "../../ide/ownEdits";
import { ruleText } from "../../ide/ruleText";
import { Button } from "../../ui/Button";
import { IconButton } from "../../ui/IconButton";
import { ImpactCheck } from "./AnswerParts";

export type RuleChoice = { criteria: Criteria } | "nothing" | "none";

interface Props {
  draft: RuleDraft;
  status: AiStatus;
  /** Only the newest card can be answered; older ones show what was decided. */
  open: boolean;
  busy: boolean;
  /** For a /policy rule, resolves to the ID of the confirmed rule. */
  onChoose: (choice: RuleChoice) => Promise<string | undefined>;
  /** For a /policy rule: what the source analysis says it leaves out. */
  review?: PolicyReview | undefined;
  /** For a /policy rule: the files that a change may touch, and the request to write it. */
  files: string[];
  onWrite: (criteriaId: string) => void;
}

const control =
  "min-w-0 rounded-sm border border-rule-strong bg-surface px-1.5 py-1 text-xs text-ink hover:border-ink-2 focus-visible:border-accent";
const short = (key: string) => key.slice(key.indexOf(".") + 1);

export function RuleCard(p: Props) {
  const { draft, status, open, busy, onChoose, review } = p;
  const policy = !!draft.policy;
  const impact = usePolicyReview();
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const sources = { catalogue: status.catalogue, inputs: status.inputs };
  const drafted = draft.criteria;
  const [card, setCard] = useState<RuleCardState>(() =>
    drafted ? cardOf(drafted, sources) : blankCard(draft.request.instruction),
  );
  const [editing, setEditing] = useState(draft.expects !== "nothing");
  const [chosen, setChosen] = useState<"rule" | "nothing" | "none" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const heading = useId();
  // The chat scrolls to its end; show the card from its top instead, so the rule is read first.
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const t = requestAnimationFrame(() => box.current?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(t);
  }, []);

  if (!open) {
    const label =
      chosen === "rule"
        ? `Confirmed rule: ${card.description}`
        : chosen === "nothing"
          ? "You said that no result should change."
          : chosen === "none"
            ? "Skipped: this edit has no rule."
            : draft.expects === "rule"
              ? `Drafted rule: ${drafted!.intent.description}`
              : draft.expects === "nothing"
                ? "Drafted rule: no result should change."
                : "No rule was drafted.";
    return (
      <p className="flex items-start gap-2 rounded-sm border border-rule bg-surface px-3 py-2 text-xs text-ink-2">
        <ListChecks size={14} strokeWidth={1.75} aria-hidden className="mt-px shrink-0" />
        <span className="min-w-0 break-words">{label}</span>
      </p>
    );
  }

  const choose = async (choice: RuleChoice) => {
    setProblem(null);
    setSending(true);
    const kind = typeof choice === "string" ? choice : "rule";
    setChosen(kind);
    try {
      const id = await onChoose(choice);
      if (policy) setConfirmed(id ?? null);
    } catch (e) {
      setChosen(null);
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };
  const confirm = () => {
    const r = criteriaOf(card, sources, drafted);
    if (r.criteria) void choose({ criteria: r.criteria });
    else setProblem(r.problem);
  };
  /** A corrected rule is analysed again; the AI's own draft keeps the review that is saved with it. */
  const reviewImpact = async () => {
    if (!review || !drafted) return;
    if (!touched) return impact?.open(drafted, review);
    const r = criteriaOf(card, sources, drafted);
    if (!r.criteria) return setProblem(r.problem);
    setSending(true);
    try {
      const { draftCriteria: _d, ...fresh } = await v1.lineageReview(
        status.workspaceId,
        status.revision,
        { ids: review.roots },
        r.criteria,
      );
      impact?.open(r.criteria, fresh);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };
  const patch = (x: Partial<RuleCardState>) => {
    setProblem(null);
    setTouched(true);
    setCard((c) => ({ ...c, ...x }));
  };
  const setCondition = (i: number, x: Partial<Condition>) =>
    patch({ conditions: card.conditions.map((c, j) => (j === i ? { ...c, ...x } : c)) });
  const setCheck = (i: number, x: Partial<Check>) =>
    patch({ checks: card.checks.map((c, j) => (j === i ? { ...c, ...x } : c)) });

  const records = sources.catalogue.filter((d) => !d.report && d.fields.length);
  const inputs = sources.inputs.map((d) => ({ ...d, label: `${d.name} (input)` }));
  const originals = [...records.map((d) => ({ ...d, label: d.name })), ...inputs];
  const may = changing(card);
  const loose = unchecked(card);
  const addable = sources.catalogue.flatMap((d) =>
    d.report
      ? [{ key: `${d.name}.*`, label: `${d.name}: any line of this report` }]
      : d.fields
          .filter((f) => f.name !== d.key)
          .map((f) => ({ key: `${d.name}.${f.name}`, label: `${d.name}: ${f.name}` })),
  );
  const picOf = (key: string) => {
    const [dataset, field] = [key.slice(0, key.indexOf(".")), short(key)];
    return (
      originals.find((d) => d.name === dataset)?.fields.find((f) => f.name === field)?.pic ?? ""
    );
  };
  const disabled = busy || sending;
  const fields = (
    list: { name: string; label: string; key?: string; fields: { name: string; pic: string }[] }[],
    keep: (d: { key?: string }, f: { name: string; pic: string }) => boolean = () => true,
  ) =>
    list.map((d) => (
      <optgroup key={d.name} label={d.label}>
        {d.fields
          .filter((f) => keep(d, f))
          .map((f) => (
            <option key={f.name} value={`${d.name}.${f.name}`}>
              {f.name}
            </option>
          ))}
      </optgroup>
    ));

  return (
    <section
      ref={box}
      aria-labelledby={heading}
      className="rounded-sm border border-accent/40 bg-surface text-sm"
    >
      <header className="flex min-h-8 items-center gap-2 border-b border-rule px-3 py-1.5">
        <ListChecks size={14} strokeWidth={1.75} aria-hidden className="shrink-0 text-accent" />
        <h3 id={heading} className="text-xs font-semibold text-ink-2">
          {policy ? "What is the business rule?" : "What should this edit change?"}
        </h3>
        <span className="ml-auto text-xs text-ink-3">
          {policy ? "No code is written" : "No code written yet"}
        </span>
      </header>
      <div className="space-y-3 p-3">
        {draft.note ? (
          <p role="note" className="rounded-sm bg-warn-tint px-2 py-1 text-xs text-ink">
            {draft.note}
          </p>
        ) : null}
        {!editing ? (
          <p className="text-ink">
            {policy
              ? "The AI read this as a request that changes no result, so there is no rule to check."
              : "The AI read this as an edit that changes no result. If a result does change, the run fails."}
          </p>
        ) : (
          <fieldset disabled={disabled || !!confirmed} className="min-w-0 space-y-3">
            <Part title="Rule">
              <textarea
                aria-label="Rule"
                rows={2}
                value={card.description}
                onChange={(e) => patch({ description: e.target.value })}
                className={`${control} block w-full resize-y text-sm`}
              />
            </Part>
            <Part
              title="Which records"
              hint={
                card.conditions.length > 1
                  ? "All of these must be true of the record before the change."
                  : card.conditions.length
                    ? "This must be true of the record before the change."
                    : "Every record."
              }
            >
              {card.conditions.map((c, i) => (
                <Row
                  key={i}
                  name={`Condition ${i + 1}`}
                  onRemove={() => patch({ conditions: card.conditions.filter((_, j) => j !== i) })}
                >
                  <select
                    aria-label="Field"
                    title={c.field}
                    className={`${control} flex-1 basis-28 font-mono`}
                    value={c.field}
                    onChange={(e) => setCondition(i, { field: e.target.value })}
                  >
                    <option value="" disabled>
                      Choose a field…
                    </option>
                    {fields(originals)}
                  </select>
                  <select
                    aria-label="Comparison"
                    className={control}
                    value={c.op}
                    onChange={(e) =>
                      setCondition(i, { op: OPS.find((o) => o === e.target.value) ?? "=" })
                    }
                  >
                    {OPS.map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                  <input
                    aria-label="Value"
                    className={`${control} w-24 font-mono`}
                    value={c.value}
                    onChange={(e) => setCondition(i, { value: e.target.value })}
                  />
                </Row>
              ))}
              {card.conditions.length < MAX_CONDITIONS ? (
                <Add
                  onClick={() =>
                    patch({ conditions: [...card.conditions, { field: "", op: "=", value: "" }] })
                  }
                >
                  Add a condition
                </Add>
              ) : null}
            </Part>
            <Part title="What each field must become">
              {card.checks.map((c, i) => (
                <Row
                  key={i}
                  name={`Check ${i + 1}`}
                  onRemove={() => patch({ checks: card.checks.filter((_, j) => j !== i) })}
                >
                  {c.kind === "other" ? (
                    <p className="text-xs text-ink">
                      {ruleText(c.rule!)?.sentence ?? c.rule!.description}
                    </p>
                  ) : (
                    <>
                      <select
                        aria-label="Field"
                        className={`${control} w-full font-mono`}
                        value={c.field}
                        onChange={(e) =>
                          setCheck(i, { field: e.target.value, value: "", from: "" })
                        }
                      >
                        <option value="" disabled>
                          Choose a field…
                        </option>
                        {fields(
                          records.map((d) => ({ ...d, label: d.name })),
                          (d, f) => f.name !== d.key,
                        )}
                      </select>
                      <select
                        aria-label="Becomes"
                        className={control}
                        value={c.kind}
                        onChange={(e) =>
                          setCheck(i, {
                            kind: e.target.value === "original" ? "original" : "value",
                          })
                        }
                      >
                        <option value="value">becomes</option>
                        <option value="original">goes back to the original</option>
                      </select>
                      {c.kind === "value" ? (
                        <input
                          aria-label="Value"
                          className={`${control} flex-1 font-mono`}
                          value={c.value}
                          onChange={(e) => setCheck(i, { value: e.target.value })}
                        />
                      ) : (
                        <select
                          aria-label="Original field"
                          className={`${control} flex-1 font-mono`}
                          value={c.from}
                          onChange={(e) => setCheck(i, { from: e.target.value })}
                        >
                          <option value="" disabled>
                            Choose a field…
                          </option>
                          {fields(
                            originals,
                            (_, f) => !c.field || isNumber(f.pic) === isNumber(picOf(c.field)),
                          )}
                        </select>
                      )}
                    </>
                  )}
                </Row>
              ))}
              <Add
                onClick={() =>
                  patch({
                    checks: [...card.checks, { field: "", kind: "value", value: "", from: "" }],
                  })
                }
              >
                Add a check
              </Add>
            </Part>
            <Part
              title="What may change"
              hint={may.length ? "Any other change fails the run." : "Nothing chosen yet."}
            >
              <ul className="flex flex-wrap gap-1">
                {may.map((key) => (
                  <li
                    key={key}
                    title={key}
                    className="inline-flex h-6 items-center gap-1 rounded-sm border border-rule px-1.5 font-mono text-xs text-ink"
                  >
                    {key.endsWith(".*") ? key.slice(0, -2) : short(key)}
                    {loose.includes(key) ? (
                      <button
                        type="button"
                        aria-label={`Do not let ${short(key)} change`}
                        onClick={() =>
                          patch({ mayChange: card.mayChange.filter((k) => k !== key) })
                        }
                        className="rounded-sm p-0.5 text-ink-3 hover:bg-accent-tint hover:text-ink"
                      >
                        <X size={11} strokeWidth={2} aria-hidden />
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
              {addable.some((f) => !may.includes(f.key)) ? (
                <select
                  aria-label="Let another field change"
                  className={`${control} w-full`}
                  value=""
                  onChange={(e) => patch({ mayChange: [...card.mayChange, e.target.value] })}
                >
                  <option value="" disabled>
                    Let another field change…
                  </option>
                  {addable
                    .filter((f) => !may.includes(f.key))
                    .map((f) => (
                      <option key={f.key} value={f.key}>
                        {f.label}
                      </option>
                    ))}
                </select>
              ) : null}
              {loose.length ? (
                <p className="text-xs text-warn">
                  No check covers{" "}
                  {loose.map((k) => (k.endsWith(".*") ? k.slice(0, -2) : short(k))).join(", ")}, so
                  any new value there is accepted.
                </p>
              ) : null}
            </Part>
          </fieldset>
        )}
        {problem ? (
          <p role="alert" className="text-xs text-hazard">
            {problem}
          </p>
        ) : null}
        {policy && review && editing ? (
          <ImpactCheck review={review} disabled={disabled} onOpen={() => void reviewImpact()} />
        ) : null}
        {confirmed ? (
          <Confirmed
            files={p.files}
            busy={disabled}
            onWrite={() => p.onWrite(confirmed)}
            onChange={() => {
              setConfirmed(null);
              setChosen(null);
            }}
          />
        ) : null}
        <div className="flex flex-wrap gap-2">
          {editing && !confirmed ? (
            <Button variant="primary" size="sm" loading={sending} disabled={busy} onClick={confirm}>
              {policy ? "Confirm this rule" : "Confirm and write the change"}
            </Button>
          ) : null}
          {policy ? null : (
            <Button
              size="sm"
              variant={editing ? "secondary" : "primary"}
              disabled={disabled}
              onClick={() => void choose("nothing")}
            >
              Nothing should change
            </Button>
          )}
          {!editing ? (
            <Button size="sm" disabled={disabled} onClick={() => setEditing(true)}>
              Add a rule
            </Button>
          ) : null}
          {policy ? null : (
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={() => void choose("none")}
            >
              Skip
            </Button>
          )}
        </div>
        {confirmed ? null : (
          <p className="text-xs text-ink-3">
            {policy
              ? "Confirming only settles the rule. You decide afterwards whether the AI writes the change."
              : "Skip writes the change without a rule. If a result then changes, the run can't pass."}
          </p>
        )}
      </div>
    </section>
  );
}

/** After a /policy rule is confirmed: nothing has been written, and what can come next. */
function Confirmed({
  files,
  busy,
  onWrite,
  onChange,
}: {
  files: string[];
  busy: boolean;
  onWrite: () => void;
  onChange: () => void;
}) {
  return (
    <div className="space-y-2">
      <p role="status" className="flex items-center gap-1.5 text-ok">
        <CircleCheck size={14} strokeWidth={1.75} aria-hidden /> Rule confirmed. No code was
        written.
      </p>
      <p className="text-xs text-ink-2">
        {files.length ? (
          <>
            The AI can write the change now, and a run then checks it against this rule. It may
            change only <span className="font-mono">{files.join(", ")}</span>.
          </>
        ) : (
          "To have the AI write the change, open the program and send it with /edit."
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        {files.length ? (
          <Button size="sm" variant="primary" disabled={busy} onClick={onWrite}>
            Write the change with AI
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" disabled={busy} onClick={onChange}>
          Change the rule
        </Button>
      </div>
    </div>
  );
}

function Part({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="space-y-1.5">
      <p className="text-xs font-semibold text-ink-2">{title}</p>
      {hint ? <p className="text-xs text-ink-3">{hint}</p> : null}
      {children}
    </div>
  );
}

function Row({
  name,
  onRemove,
  children,
}: {
  name: string;
  onRemove: () => void;
  children: ReactNode;
}) {
  return (
    <div role="group" aria-label={name} className="flex items-start gap-1">
      <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">{children}</div>
      <IconButton label={`Remove ${name.toLowerCase()}`} icon={X} size={24} onClick={onRemove} />
    </div>
  );
}

function Add({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 rounded-sm px-1 py-0.5 text-xs text-accent hover:bg-accent-tint"
    >
      <Plus size={12} strokeWidth={2} aria-hidden /> {children}
    </button>
  );
}
