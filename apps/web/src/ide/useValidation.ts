/**
 * Validation runs of AI proposals in this session (POST /proposals/:id/validate). Each run is the
 * server's real compile, regression and business-rule assessment; nothing is shown until it returns,
 * and a failed request is shown as a failure, never as a result.
 */
import { useCallback, useState } from "react";
import { ApiError } from "../api/client";
import { v1, type AiStatus, type Assessment, type ProposalV1 } from "../api/v1";

export interface ValidationRun {
  proposalId: string;
  summary: string;
  startedAt: string;
  status: "running" | "done" | "error";
  /** The proposal's full text per changed file: what cobc compiled for those files. */
  changes?: Record<string, string>;
  /** The server's unified diff of the proposal. */
  diff?: string;
  assessment?: Assessment;
  error?: string;
}

export function useValidation(status: AiStatus | null) {
  const [runs, setRuns] = useState<ValidationRun[]>([]);

  const validate = useCallback(
    async (p: ProposalV1): Promise<Assessment | null> => {
      if (!status) return null;
      const startedAt = new Date().toISOString();
      const run: ValidationRun = {
        proposalId: p.id,
        summary: p.summary,
        startedAt,
        status: "running",
        changes: p.changes,
        diff: p.diff,
      };
      setRuns((r) => [run, ...r].slice(0, 12));
      const patch = (x: Partial<ValidationRun>) =>
        setRuns((r) =>
          r.map((y) => (y.startedAt === startedAt && y.proposalId === p.id ? { ...y, ...x } : y)),
        );
      try {
        const assessment = await v1.validateProposal(status.workspaceId, p.id, status.revision);
        patch({ status: "done", assessment });
        return assessment;
      } catch (e) {
        patch({ status: "error", error: validationError(e) });
        return null;
      }
    },
    [status],
  );

  /** Latest run for a proposal, if any. */
  const latest = (proposalId: string) => runs.find((r) => r.proposalId === proposalId);

  return { runs, current: runs[0] ?? null, validate, latest };
}

/** The run that allows the server's accept: finished, with a top-level verdict of pass. */
export function passingRun(run: ValidationRun | undefined): string | null {
  return run?.status === "done" && run.assessment?.verdict === "pass"
    ? run.assessment.result.runId
    : null;
}

/** Plain wording for the server's refusals; nothing was compiled or run in either case. */
export function validationError(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  if (e instanceof ApiError && e.code === "restricted")
    return `Not run: this server compiles only the bundled, reviewed sample patches until an isolated runner exists, so AI proposals cannot be compiled or executed here yet. Nothing was compiled. (Server: ${text})`;
  if (e instanceof ApiError && e.code === "unsaved")
    return "Not run: save all local edits first (Ctrl+S). Validation runs against the saved revision.";
  return text;
}
