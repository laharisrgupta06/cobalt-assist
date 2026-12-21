/**
 * Validation row of the proposal bar: Validate, the server's verdict with separate compiler, regression
 * and business badges, repair from the evidence, and the server accept (only after a passing run).
 * Everything shown comes from the returned Assessment; a missing field shows "not provided".
 */
import { CircleCheck, CircleX, FlaskConical, ShieldCheck, Wrench } from "lucide-react";
import { useState } from "react";
import type { Assessment } from "../../api/v1";
import type { ValidationRun } from "../../ide/useValidation";
import { Button } from "../../ui/Button";
import { Spinner } from "../../ui/Feedback";

type Check = "verified" | "failed" | "inconclusive" | "not_requested" | string;

const TONE: Record<string, string> = {
  verified: "border-ok/50 text-ok",
  failed: "border-hazard/50 text-hazard",
  inconclusive: "border-warn/50 text-warn",
  not_requested: "border-rule text-ink-3",
};

export function CheckBadge({ label, value }: { label: string; value: Check | undefined }) {
  const v = value ?? "not provided";
  return (
    <span className={`rounded-sm border px-1 text-[11px] ${TONE[v] ?? "border-rule text-ink-3"}`}>
      {label}: {v.replace("_", " ")}
    </span>
  );
}

export const VERDICT: Record<Assessment["verdict"], string> = {
  pass: "Passed",
  "needs-review": "Needs review",
  blocked: "Blocked by the safety check",
  "compile-failed": "Compilation failed",
  "run-failed": "Execution failed",
};

interface Props {
  run: ValidationRun | undefined;
  block: string | null;
  canAccept: boolean;
  accepting: boolean;
  busy: boolean;
  onValidate: () => void;
  onRepair: (numericLiteral: boolean) => void;
  onAccept: () => void;
  onResults: () => void;
}

export function ProposalValidation(p: Props) {
  const [confirm, setConfirm] = useState(false);
  const a = p.run?.status === "done" ? p.run.assessment : undefined;
  const failed = a && a.verdict !== "pass";
  return (
    <div className="mt-1.5 space-y-1 border-t border-accent/30 pt-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="ghost"
          icon={FlaskConical}
          disabled={p.busy || p.run?.status === "running" || !!p.block}
          onClick={p.onValidate}
          title={p.block ?? "Compile and run the original and changed programs on a copy"}
        >
          {a || p.run?.status === "error" ? "Validate again" : "Validate"}
        </Button>
        {p.run?.status === "running" ? (
          <span className="flex items-center gap-1.5 text-ink-3" role="status">
            <Spinner /> Validating with cobc: compiling and running the original and changed jobs…
          </span>
        ) : p.run?.status === "error" ? (
          <span role="alert" className="text-hazard">
            Validation request failed: {p.run.error}
          </span>
        ) : a ? (
          <>
            <span
              className={`inline-flex items-center gap-1 font-semibold ${a.verdict === "pass" ? "text-ok" : "text-hazard"}`}
            >
              {a.verdict === "pass" ? (
                <CircleCheck size={13} aria-hidden />
              ) : (
                <CircleX size={13} aria-hidden />
              )}
              {VERDICT[a.verdict]}
            </span>
            <CheckBadge label="compiler" value={a.verification?.compiler} />
            <CheckBadge label="regression" value={a.verification?.regression} />
            <CheckBadge label="business rules" value={a.verification?.business} />
            <button type="button" className="text-accent hover:underline" onClick={p.onResults}>
              Show results
            </button>
          </>
        ) : (
          <span className="text-ink-3">Not validated yet.</span>
        )}
        {p.block ? <span className="text-warn">{p.block}</span> : null}
      </div>
      {failed ? (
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
          {a.business === "failed" ? (
            <Button size="sm" variant="ghost" disabled={p.busy} onClick={() => p.onRepair(true)}>
              Repair one number only
            </Button>
          ) : null}
          <span className="text-ink-3">
            The repair uses this run's evidence and comes back as a new proposal to review and
            validate.
          </span>
        </div>
      ) : null}
      {p.canAccept ? (
        confirm ? (
          <div className="flex flex-wrap items-center gap-2 rounded-sm border border-warn/50 bg-surface px-2 py-1">
            <span className="text-ink">
              Write this validated change to the server&apos;s working copy? Until the backend can
              re-index a changed working copy, further AI requests will be refused until the
              workspace is reset.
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
      ) : a && a.verdict !== "pass" ? (
        <p className="text-ink-3">
          The server accepts only a run with a passing verdict. Repair, revise or reject this
          proposal.
        </p>
      ) : null}
    </div>
  );
}
