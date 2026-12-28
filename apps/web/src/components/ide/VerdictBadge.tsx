/**
 * The verdict of one validation run and its separate compiler, regression and business-rule checks. Only a
 * finished run with a passing verdict is green; a refused or failed request is never shown as a result.
 */
import { Ban, CircleAlert, CircleCheck, CircleX } from "lucide-react";
import type { Assessment } from "../../api/v1";
import { RAN_IN, ranIn, resultOf, savedCodeBroken, verdictOf } from "../../ide/execution";
import type { ValidationRun } from "../../ide/useValidation";

const TONE: Record<string, string> = {
  verified: "border-ok/50 text-ok",
  failed: "border-hazard/50 text-hazard",
  inconclusive: "border-warn/50 text-warn",
  not_requested: "border-rule text-ink-3",
};

export function CheckBadge({ label, value }: { label: string; value: string | undefined }) {
  const v = value ?? "not provided";
  return (
    <span className={`rounded-sm border px-1 text-[11px] ${TONE[v] ?? "border-rule text-ink-3"}`}>
      {label}: {v.replace("_", " ")}
    </span>
  );
}

/** Where the programs ran, when the server says so. */
export function RanInBadge({ run }: { run: ValidationRun }) {
  const where = ranIn(resultOf(run));
  if (!where) return null;
  return (
    <span
      className="rounded-sm border border-rule px-1 text-[11px] text-ink-2"
      title={`Compiled and run in the ${RAN_IN[where]}`}
    >
      {where === "docker" ? "ran in Docker" : "ran without Docker"}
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

export function VerdictBadge({ run }: { run: ValidationRun }) {
  const verdict = verdictOf(run);
  const only = resultOf(run)?.only;
  const [Icon, tone, text] =
    run.status === "refused"
      ? ([Ban, "text-warn", "Not validated"] as const)
      : run.status === "running"
        ? ([CircleAlert, "text-ink-3", "Running"] as const)
        : !verdict
          ? ([CircleAlert, "text-hazard", "No result"] as const)
          : verdict === "pass"
            ? ([CircleCheck, "text-ok", VERDICT.pass] as const)
            : verdict === "needs-review"
              ? ([CircleAlert, "text-warn", VERDICT[verdict]] as const)
              : savedCodeBroken(resultOf(run))
                ? ([CircleX, "text-hazard", "Saved code does not compile"] as const)
                : ([CircleX, "text-hazard", VERDICT[verdict]] as const);
  return (
    <span className={`inline-flex items-center gap-1 font-semibold ${tone}`}>
      <Icon size={13} aria-hidden />
      {text}
      {only ? <span className="font-normal text-warn">({only.name || only.file} only)</span> : null}
      {run.stored ? <span className="font-normal text-ink-3">(saved evidence)</span> : null}
    </span>
  );
}

export function CheckBadges({
  a,
  expectation,
}: {
  a: Assessment;
  expectation?: ValidationRun["expectation"];
}) {
  return (
    <>
      <CheckBadge label="compiler" value={a.verification?.compiler} />
      {expectation === "none" && a.verification?.regression === "failed" ? (
        <span className="rounded-sm border border-warn/50 px-1 text-[11px] text-warn">
          results changed: check them
        </span>
      ) : (
        <CheckBadge label="regression" value={a.verification?.regression} />
      )}
      <CheckBadge label="business rules" value={a.verification?.business} />
    </>
  );
}
