/**
 * Business-impact review of an AI-drafted change policy (Phase 4, docs/API_CONTRACTS.md): the AI's
 * proposed fields, fields the deterministic lineage engine found that the policy omits, the developer's
 * individual decisions (never preselected), the reviewed draft from POST /lineage/review, and the
 * confirmation that creates a criteria ID (POST /criteria). Nothing here authorizes a change by itself.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  v1,
  type AiStatus,
  type Criteria,
  type FieldDecision,
  type FieldImpact,
  type PolicyReview,
} from "../api/v1";

export interface Decision {
  accept: boolean | null;
  reason: string;
}

export interface FieldLineage {
  key: string;
  id: string;
  upstream?: FieldImpact;
  downstream?: FieldImpact;
  error?: string;
}

export interface ReviewState {
  criteria: Criteria;
  review: PolicyReview;
  /** Programs and datasets reached from the policy's roots (POST /lineage). */
  reach?: FieldImpact;
  decisions: Record<string, Decision>;
  draft?: Criteria;
  criteriaId?: string;
  busy?: "draft" | "confirm" | "trace";
  error?: string;
  inspect?: FieldLineage;
  /** The file the developer chose to trace from, when the AI's request gave no starting fields. */
  tracedFrom?: string;
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The decisions to send: every suggested field (required) plus any explicit change to an AI field. */
export function decisionsToSend(
  review: PolicyReview,
  decisions: Record<string, Decision>,
): FieldDecision[] | string {
  const out: FieldDecision[] = [];
  for (const key of review.potentiallyMissingFields) {
    const d = decisions[key];
    if (!d || d.accept === null) return `Decide on ${key} first.`;
    if (!d.reason.trim()) return `Give a reason for ${key}.`;
    out.push({ key, accept: d.accept, reason: d.reason.trim() });
  }
  for (const key of review.proposedFields) {
    const d = decisions[key];
    if (d?.accept === false) {
      if (!d.reason.trim()) return `Give a reason for removing ${key}.`;
      out.push({ key, accept: false, reason: d.reason.trim() });
    }
  }
  return out;
}

/** Field-level difference between two policies' expected changes. */
export function policyDiff(before: Criteria, after: Criteria) {
  const fields = (c: Criteria) =>
    new Set(
      "expectChange" in c.intent
        ? c.intent.expectChange.flatMap((x) => x.fields.map((f) => `${x.dataset}.${f}`))
        : [],
    );
  const a = fields(before),
    b = fields(after);
  return {
    added: [...b].filter((k) => !a.has(k)),
    removed: [...a].filter((k) => !b.has(k)),
    assumptions: after.assumptions.filter((x) => !before.assumptions.includes(x)),
  };
}

/** A review as the server saved it: earlier decisions, the reviewed draft and its confirmation. */
export const restoredReview = (criteria: Criteria, review: PolicyReview): ReviewState => ({
  criteria,
  review,
  decisions: Object.fromEntries(
    (review.decisions ?? []).map(({ key, accept, reason }) => [key, { accept, reason }]),
  ),
  ...(review.draftCriteria ? { draft: review.draftCriteria } : {}),
  ...(review.criteriaId ? { criteriaId: review.criteriaId } : {}),
});

export type ReviewStage = "open" | "drafted" | "confirmed";
export const stageOf = (r: {
  draftCriteria?: unknown;
  draft?: unknown;
  criteriaId?: string | undefined;
}): ReviewStage => (r.criteriaId ? "confirmed" : (r.draft ?? r.draftCriteria) ? "drafted" : "open");

/** The server closes a saved review once it is confirmed, so its decisions can no longer change. */
export const isLocked = (s: Pick<ReviewState, "review" | "criteriaId">): boolean =>
  !!s.criteriaId && !!s.review.reviewId;

export function usePolicyReview(status: AiStatus | null) {
  const [s, setS] = useState<ReviewState | null>(null);
  /** Reviews worked on since the page loaded, so opening one again keeps its decisions. */
  const worked = useRef(new Map<string, ReviewState>());
  useEffect(() => {
    if (s?.review.reviewId) worked.current.set(s.review.reviewId, s);
  }, [s]);
  const patch = (x: Partial<ReviewState>) => setS((p) => (p ? { ...p, ...x } : p));

  const open = useCallback(
    (criteria: Criteria, review: PolicyReview) => {
      const mine = review.reviewId ? worked.current.get(review.reviewId) : undefined;
      if (mine && (mine.criteriaId || !review.criteriaId)) {
        setS({ ...mine, busy: undefined, error: undefined });
        return;
      }
      setS(restoredReview(criteria, review));
      if (!status || !review.roots.length) return;
      v1.lineage(status.workspaceId, status.revision, { ids: review.roots })
        .then((reach) => setS((p) => (p && p.review === review ? { ...p, reach } : p)))
        .catch((e) => setS((p) => (p && p.review === review ? { ...p, error: msg(e) } : p)));
    },
    [status],
  );

  /** Re-run the deterministic review from the fields declared or written in one file, without asking
   * the AI again: POST /lineage finds the roots, POST /lineage/review compares them with the policy. */
  const traceFrom = async (file: string) => {
    if (!s || !status) return;
    patch({ busy: "trace", error: undefined });
    try {
      const seed = await v1.lineage(status.workspaceId, status.revision, { file });
      if (!seed.roots.length) {
        patch({ busy: undefined, error: `No fields were found in ${file} to trace from.` });
        return;
      }
      const query = { ids: seed.roots };
      const [review, reach] = await Promise.all([
        v1.lineageReview(status.workspaceId, status.revision, query, s.criteria),
        v1.lineage(status.workspaceId, status.revision, query),
      ]);
      const { draftCriteria: _d, ...rest } = review;
      setS((p) =>
        p
          ? {
              criteria: p.criteria,
              review: rest,
              reach,
              decisions: {},
              tracedFrom: file,
            }
          : p,
      );
    } catch (e) {
      patch({ busy: undefined, error: msg(e) });
    }
  };

  const decide = (key: string, d: Partial<Decision>) =>
    setS((p) =>
      p && !isLocked(p)
        ? {
            ...p,
            draft: undefined,
            criteriaId: undefined,
            decisions: {
              ...p.decisions,
              [key]: { accept: null, reason: "", ...p.decisions[key], ...d },
            },
          }
        : p,
    );

  /** How far a review has got, from this session's work or else what the server saved. */
  const stage = (review: PolicyReview): ReviewStage => {
    const id = review.reviewId;
    if (!id) return stageOf(review);
    // The open review first: `worked` is only filled in after this render.
    return stageOf((s?.review.reviewId === id ? s : worked.current.get(id)) ?? review);
  };

  const buildDraft = async () => {
    if (!s || !status) return;
    const decisions = decisionsToSend(s.review, s.decisions);
    if (typeof decisions === "string") return patch({ error: decisions });
    patch({ busy: "draft", error: undefined });
    try {
      const r = await v1.lineageReview(
        status.workspaceId,
        status.revision,
        { ids: s.review.roots },
        s.criteria,
        decisions,
        s.review.reviewId,
      );
      patch({
        busy: undefined,
        ...(r.draftCriteria
          ? { draft: r.draftCriteria }
          : { error: "The server returned no reviewed draft." }),
      });
    } catch (e) {
      patch({ busy: undefined, error: msg(e) });
    }
  };

  const confirm = async () => {
    if (!s?.draft || !status) return;
    patch({ busy: "confirm", error: undefined });
    try {
      const r = await v1.confirmCriteria(
        status.workspaceId,
        status.revision,
        s.draft,
        s.review.reviewId,
      );
      patch({ busy: undefined, criteriaId: r.criteriaId });
    } catch (e) {
      patch({ busy: undefined, error: msg(e) });
    }
  };

  /** Upstream (reverse) and downstream (forward) lineage of one field. */
  const inspect = async (key: string, id: string) => {
    if (!status) return;
    patch({ inspect: { key, id } });
    try {
      const [upstream, downstream] = await Promise.all([
        v1.lineage(status.workspaceId, status.revision, { ids: [id], direction: "reverse" }),
        v1.lineage(status.workspaceId, status.revision, { ids: [id], direction: "forward" }),
      ]);
      setS((p) =>
        p?.inspect?.id === id ? { ...p, inspect: { key, id, upstream, downstream } } : p,
      );
    } catch (e) {
      setS((p) => (p?.inspect?.id === id ? { ...p, inspect: { key, id, error: msg(e) } } : p));
    }
  };

  return {
    state: s,
    stage,
    open,
    decide,
    traceFrom,
    buildDraft,
    confirm,
    inspect,
    close: () => setS(null),
  };
}
