/**
 * Validation runs in this session: AI proposals (POST /proposals/:id/validate), the bundled reviewed
 * sample change and previews of the person's own unsaved edits. Each run is the server's real compile, regression and business-rule outcome. Nothing is
 * shown until it returns. A refusal is its own state ("not run"), never a result, and evidence loaded from
 * an earlier session is marked as stored and cannot be used to accept.
 */
import { useCallback, useState } from "react";
import { ApiError } from "../api/client";
import {
  v1,
  type AiStatus,
  type Assessment,
  type ProposalV1,
  type StageEvent,
  type ValidationResult,
} from "../api/v1";
import { REASON } from "./execution";

// Optional until the server supplies the reviewed expectation on every proposal.
type ReviewProposal = ProposalV1 & { expectation?: "none" | "nothing" | "rule" };

export interface ValidationRun {
  expectation?: ReviewProposal["expectation"];
  proposalId: string;
  summary: string;
  startedAt: string;
  /** "refused": the server declined before running anything. "error": no result came back. */
  status: "running" | "done" | "error" | "refused";
  /** What was validated; absent means an AI proposal. */
  source?: "proposal" | "sample" | "edits";
  /** Loaded with a saved proposal, not run in this session. */
  stored?: boolean;
  /** The proposal's full text per changed file: what cobc compiled for those files. */
  changes?: Record<string, string>;
  /** The server's unified diff of the proposal. */
  diff?: string;
  assessment?: Assessment;
  /** The harness result of a run that has no business-rule assessment (the sample, your own edits). */
  result?: ValidationResult;
  /** Stages reported while the run is in progress. */
  progress?: StageEvent[];
  error?: string;
}

export type RunOutcome = Pick<ValidationRun, "assessment" | "result" | "diff">;

export function useValidation(status: AiStatus | null) {
  const [runs, setRuns] = useState<ValidationRun[]>([]);

  /** Records a run around `exec`; resolves to its outcome, or null when there is no result. */
  const track = useCallback(
    async (
      base: Pick<
        ValidationRun,
        "proposalId" | "summary" | "changes" | "diff" | "source" | "expectation"
      >,
      exec: (onStage: (s: StageEvent) => void) => Promise<RunOutcome>,
    ): Promise<RunOutcome | null> => {
      const startedAt = new Date().toISOString();
      const run: ValidationRun = { ...base, startedAt, status: "running" };
      setRuns((r) => [run, ...r].slice(0, 12));
      const patch = (f: (y: ValidationRun) => ValidationRun) =>
        setRuns((r) =>
          r.map((y) => (y.startedAt === startedAt && y.proposalId === base.proposalId ? f(y) : y)),
        );
      try {
        const out = await exec((s) =>
          patch((y) => ({ ...y, progress: [...(y.progress ?? []), s] })),
        );
        patch((y) => ({ ...y, ...out, status: "done" }));
        return out;
      } catch (e) {
        patch((y) => ({
          ...y,
          status: isRefusal(e) ? "refused" : "error",
          error: validationError(e),
        }));
        return null;
      }
    },
    [],
  );

  const validate = useCallback(
    async (p: ReviewProposal): Promise<Assessment | null> => {
      if (!status) return null;
      const out = await track(
        {
          proposalId: p.id,
          expectation: p.expectation,
          summary: p.summary,
          changes: p.changes,
          diff: p.diff,
        },
        async () => ({
          assessment: await v1.validateProposal(status.workspaceId, p.id, status.revision),
        }),
      );
      return out?.assessment ?? null;
    },
    [status, track],
  );

  /** Shows the evidence saved with a proposal, unless this session already has a run for it. */
  const showStored = useCallback((p: ReviewProposal) => {
    const run = storedRun(p);
    if (!run) return;
    setRuns((r) => {
      const mine = r.find((x) => x.proposalId === p.id);
      return mine ? [mine, ...r.filter((x) => x !== mine)] : [run, ...r].slice(0, 12);
    });
  }, []);

  /** Latest run for a proposal, if any. */
  const latest = (proposalId: string) => runs.find((r) => r.proposalId === proposalId);

  return { runs, current: runs[0] ?? null, track, validate, showStored, latest };
}

/** The run a saved proposal's evidence describes, or null when it was never validated. */
export function storedRun(p: ReviewProposal): ValidationRun | null {
  return p.validation
    ? {
        proposalId: p.id,
        expectation: p.expectation,
        summary: p.summary,
        startedAt: p.validation.result.startedAt,
        status: "done",
        stored: true,
        changes: p.changes,
        diff: p.diff,
        assessment: p.validation,
      }
    : null;
}

/** The run that allows the server's accept: run now, finished, with a top-level verdict of pass. */
export function passingRun(run: ValidationRun | undefined): string | null {
  return run?.status === "done" && !run.stored && run.assessment?.verdict === "pass"
    ? run.assessment.result.runId
    : null;
}

/** The server (or this client, before sending) declined the request, so nothing was compiled or run. */
export function isRefusal(e: unknown): boolean {
  return (
    e instanceof ApiError &&
    (e.status === 403 ||
      [
        "restricted",
        "unsaved",
        "stale",
        "busy",
        "inactive",
        "missing",
        // The isolated runner was not started.
        "disabled",
        "docker_host",
        "docker_unavailable",
        "configuration",
        "input_limit",
      ].includes(e.code ?? ""))
  );
}

/** Plain wording for the server's refusals and failures. */
export function validationError(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  const code = e instanceof ApiError ? e.code : undefined;
  // 503: the isolated runner itself failed, so there is no verdict on the code.
  if (e instanceof ApiError && e.status === 503)
    return `${isRefusal(e) ? "Not run" : "No result"}. ${REASON[code ?? ""] ?? "The isolated runner failed."} (Server: ${text})`;
  if (code === "restricted")
    return `Not run: without an isolated runner, this server compiles only the bundled, reviewed sample patches, so AI proposals and edited code cannot be compiled or run now. Nothing was compiled. (Server: ${text})`;
  if (code === "unsaved")
    return "Not run: save all local edits first (Ctrl+S). Validation runs against the saved revision.";
  if (code === "stale")
    return `No result: the workspace changed since this page loaded. Reload, then validate again. (Server: ${text})`;
  if (code === "busy")
    return `Not run: another task is using this proposal. Try again in a moment.`;
  if (code === "inactive")
    return `Not run: this proposal is no longer waiting for review. (Server: ${text})`;
  if (code === "missing")
    return `Not run: the server no longer holds this proposal. Ask for a new one. (Server: ${text})`;
  if (e instanceof ApiError && e.status === 403)
    return `Not run: the server does not allow this project's code to be executed. (Server: ${text})`;
  return text;
}
