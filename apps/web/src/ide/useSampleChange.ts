/**
 * The bundled reviewed sample change (GET /change/draft): a hand-written patch the server is willing to
 * compile and run while AI proposals are refused. Loads it, validates it (POST /change/validate, streamed)
 * and approves it (POST /change/approve), which saves a new revision. It is never shown as AI output.
 */
import type { IntentSpec } from "@cobalt/core";
import { useState } from "react";
import { api, post, postSse, request } from "../api/client";
import type { StageEvent, ValidationResult } from "../api/v1";
import type { RunOutcome, useValidation } from "./useValidation";

export const SAMPLE_ID = "reviewed-sample";

export interface SampleDraft {
  intent: IntentSpec;
  changes: Record<string, string>;
  originals: Record<string, string>;
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Validates through the reviewed-sample route; throws unless a complete result arrived. */
export async function validateSample(
  draft: SampleDraft,
  onStage: (s: StageEvent) => void,
): Promise<RunOutcome & { reviewable: boolean }> {
  let out: { result: ValidationResult; reviewable: boolean } | undefined;
  let failure: string | undefined;
  await postSse(
    "/change/validate",
    { request: draft.intent.description, intent: draft.intent, changes: draft.changes },
    {
      onEvent(event, data) {
        if (event === "stage") onStage((data as { stage: StageEvent }).stage);
        else if (event === "error") failure = (data as { error: string }).error;
        else if (event === "done") out = data as typeof out;
      },
    },
  );
  if (failure) throw new Error(failure);
  if (!out) throw new Error("The connection closed before a result arrived. Validate again.");
  return { result: out.result, diff: out.result.diff, reviewable: out.reviewable };
}

export function useSampleChange(validation: ReturnType<typeof useValidation>) {
  const [draft, setDraft] = useState<SampleDraft | null>(null);
  const [busy, setBusy] = useState<"loading" | "approving" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reviewable, setReviewable] = useState<string | null>(null);
  const [report, setReport] = useState<string | null>(null);

  const load = async () => {
    setBusy("loading");
    setError(null);
    try {
      const d = await request<Omit<SampleDraft, "originals">>("/change/draft");
      const originals = Object.fromEntries(
        await Promise.all(
          Object.keys(d.changes).map(
            async (f) => [f, (await api.file(f, "baseline")).content] as const,
          ),
        ),
      );
      setDraft({ ...d, originals });
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(null);
    }
  };

  const run = validation.latest(SAMPLE_ID);
  const validate = async (): Promise<boolean> => {
    if (!draft || run?.status === "running") return false;
    setError(null);
    setReviewable(null);
    const out = await validation.track(
      {
        proposalId: SAMPLE_ID,
        source: "sample",
        summary: draft.intent.description,
        changes: draft.changes,
      },
      async (onStage) => {
        const { reviewable: ok, ...rest } = await validateSample(draft, onStage);
        setReviewable(ok ? (rest.result?.runId ?? null) : null);
        return rest;
      },
    );
    return !!out;
  };

  /** Saves the validated sample as a new revision. The server checks the run id and the acknowledgement. */
  const approve = async (acknowledged: boolean) => {
    if (!reviewable || run?.result?.runId !== reviewable) return;
    setBusy("approving");
    setError(null);
    try {
      const r = await post<{ report: string }>("/change/approve", {
        runId: reviewable,
        acknowledged,
      });
      setReport(r.report);
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(null);
    }
  };

  return { draft, busy, error, run, reviewable: !!reviewable, report, load, validate, approve };
}

export type SampleChange = ReturnType<typeof useSampleChange>;
