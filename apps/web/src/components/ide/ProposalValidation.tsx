/**
 * Validation row of the proposal bar: Validate, the server's verdict with separate checks, repair from the
 * evidence, and the server accept (only after a passing run in this session). When the server cannot or
 * will not run the proposal, the row says why and what can still be done.
 */
import { FlaskConical, ShieldCheck, Wrench } from "lucide-react";
import { useState } from "react";
import type { ProposalV1 } from "../../api/v1";
import { comparedWith, importNote, isImport, resultOf, type Execution } from "../../ide/execution";
import { ruleChangeNote } from "../../ide/ruleChange";
import type { ValidationRun } from "../../ide/useValidation";
import { Button } from "../../ui/Button";
import { Spinner } from "../../ui/Feedback";
import { CheckBadges, RanInBadge, VerdictBadge } from "./VerdictBadge";

/** The server's default AI_MAX_REPAIRS. A server with a lower limit still refuses the request itself. */
const MAX_REPAIRS = 2;

interface Props {
  run: ValidationRun | undefined;
  execution: Execution;
  /** What the compiler said about this proposal, for an imported project. */
  compiled?: ProposalV1["compiled"];
  block: string | null;
  /** How many times the AI has already repaired this proposal, as counted by the server. */
  repairs: number;
  /** The server found a changed number in a VALUE clause, so a repair can be limited to one number. */
  numberRepair: boolean;
  canAccept: boolean;
  accepting: boolean;
  busy: boolean;
  onValidate: () => void;
  onRepair: (numericLiteral: boolean) => void;
  onAccept: () => void;
  onResults: () => void;
  /** Opens the Tests view: what this server can run, and the reviewed sample. */
  onExecution: () => void;
}

export function ProposalValidation(p: Props) {
  const [confirm, setConfirm] = useState(false);
  const run = p.run;
  const a = run?.status === "done" ? run.assessment : undefined;
  const failed = a && a.verdict !== "pass";
  const block = p.execution.block ?? p.block;
  const refused = run?.status === "refused";
  const repairable = p.repairs < MAX_REPAIRS;
  const note = ruleChangeNote(run, p.repairs);
  const reference = comparedWith(resultOf(run));
  if (isImport(p.execution)) {
    const said = importNote(p.compiled);
    return (
      <div className="mt-1.5 border-t border-accent/30 pt-1.5 text-xs">
        <p className={`font-semibold ${said.color}`}>{said.text}</p>
        <p className="mt-0.5 text-ink-2">
          Read the full diff, then revise, reject or apply it to your local copy.{" "}
          {p.execution.kind === "standalone" ? (
            <>
              After you save it, you can{" "}
              <button type="button" className="text-accent hover:underline" onClick={p.onExecution}>
                run the program
              </button>
              .
            </>
          ) : (
            "Compile and test it yourself before you rely on it."
          )}
        </p>
      </div>
    );
  }
  return (
    <div className="mt-1.5 space-y-1 border-t border-accent/30 pt-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="ghost"
          icon={FlaskConical}
          disabled={p.busy || run?.status === "running" || !!block}
          onClick={p.onValidate}
          title={block ?? "Compile and run the original and changed programs on a copy"}
        >
          {run && run.status !== "running" ? "Validate again" : "Validate"}
        </Button>
        {run?.status === "running" ? (
          <span className="flex items-center gap-1.5 text-ink-3" role="status">
            <Spinner /> Waiting for the server to compile and run the original and changed jobs…
          </span>
        ) : run ? (
          <VerdictBadge run={run} />
        ) : (
          <span className="text-ink-3">Not validated yet.</span>
        )}
        {a ? (
          <>
            <CheckBadges a={a} expectation={run?.expectation} />
            {run ? <RanInBadge run={run} /> : null}
            <button type="button" className="text-accent hover:underline" onClick={p.onResults}>
              Show results
            </button>
          </>
        ) : null}
        {block ? <span className="text-warn">{block}</span> : null}
      </div>
      {run?.status === "error" || refused ? (
        <p role="alert" className={refused ? "text-ink-2" : "text-hazard"}>
          {refused ? null : "No validation result: "}
          {run.error}
        </p>
      ) : !run && !block && p.execution.hint ? (
        <p className="text-ink-3">{p.execution.hint}</p>
      ) : null}
      {refused || block || (!run && p.execution.hint) ? (
        <p className="text-ink-3">
          You can still review the diff, revise or reject this proposal, or apply it locally without
          validation.{" "}
          <button type="button" className="text-accent hover:underline" onClick={p.onExecution}>
            What can this server run?
          </button>
        </p>
      ) : null}
      {a && run?.stored ? (
        <p className="text-ink-3">
          This evidence was saved earlier. Validate again before accepting.
        </p>
      ) : null}
      {reference ? <p className="text-ink-2">{reference}</p> : null}
      {note ? (
        <p role="note" className="text-warn">
          {note}
        </p>
      ) : null}
      {failed && repairable ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            icon={Wrench}
            disabled={p.busy}
            onClick={() => p.onRepair(false)}
          >
            Ask AI to repair
          </Button>
          {a.business === "failed" && p.numberRepair ? (
            <Button size="sm" variant="ghost" disabled={p.busy} onClick={() => p.onRepair(true)}>
              Repair one number only
            </Button>
          ) : null}
          <span className="text-ink-3">
            The repair uses this run&apos;s evidence and comes back as a new proposal to review and
            validate.
          </span>
        </div>
      ) : null}
      {p.canAccept ? (
        confirm ? (
          <div className="flex flex-wrap items-center gap-2 rounded-sm border border-warn/50 bg-surface px-2 py-1">
            <span className="text-ink">
              Save this validated change as a new revision? The IDE reloads on it. Restore original
              in the Changes view undoes it.
            </span>
            <Button
              size="sm"
              variant="primary"
              icon={ShieldCheck}
              disabled={p.accepting}
              onClick={() => {
                setConfirm(false);
                p.onAccept();
              }}
            >
              Accept change
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button
            size="sm"
            variant="primary"
            icon={ShieldCheck}
            disabled={p.accepting}
            onClick={() => setConfirm(true)}
          >
            {p.accepting ? "Accepting…" : "Accept validated change"}
          </Button>
        )
      ) : failed ? (
        <p className="text-ink-3">
          {repairable
            ? "The server accepts only a run with a passing verdict. Repair, revise or reject this proposal."
            : "The AI has used both repairs and this change still fails. Press Revise and say what is wrong, or reject it."}
        </p>
      ) : null}
    </div>
  );
}
