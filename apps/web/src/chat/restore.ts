/**
 * Proposals of a saved conversation. A saved turn may carry its proposal, or only the proposal's id; either
 * way the server's stored copy (GET /proposals/:id) decides its current status. A proposal the server no
 * longer holds is kept visible as expired, never offered for review.
 */
import { failureCode, type ProposalV1 } from "../api/v1";
import type { AssistantItem, ChatItem } from "./reducer";

export type ProposalLookup = { found: ProposalV1 } | { gone: true } | { failed: string };

const idOf = (i: ChatItem) =>
  i.kind === "assistant" ? (i.answer?.proposal?.id ?? i.answer?.proposalId) : undefined;

export const proposalIds = (items: readonly ChatItem[]): string[] => [
  ...new Set(items.map(idOf).filter((x): x is string => !!x)),
];

/** A proposal is used only in the project and conversation it was written for. */
export const ownedBy = (
  p: Pick<ProposalV1, "workspaceId" | "conversationId">,
  workspaceId: string,
  conversationId: string,
): boolean => p.workspaceId === workspaceId && p.conversationId === conversationId;

/** Whether a saved proposal may go back under review: same project, same revision, still pending. */
export const recoverable = (
  p: Pick<ProposalV1, "workspaceId" | "revision" | "status">,
  at: { workspaceId: string; revision: string },
): boolean =>
  p.workspaceId === at.workspaceId && p.revision === at.revision && p.status === "pending";

export async function lookupProposals(
  ids: readonly string[],
  get: (id: string) => Promise<ProposalV1>,
  owned: (p: ProposalV1) => boolean = () => true,
): Promise<Map<string, ProposalLookup>> {
  const out = new Map<string, ProposalLookup>();
  await Promise.all(
    ids.map(async (id) => {
      try {
        const p = await get(id);
        out.set(
          id,
          owned(p) ? { found: p } : { failed: "it belongs to another project or conversation." },
        );
      } catch (e) {
        out.set(
          id,
          failureCode(e) === "missing"
            ? { gone: true }
            : { failed: e instanceof Error ? e.message : String(e) },
        );
      }
    }),
  );
  return out;
}

/** Puts looked-up proposals into the items that refer to them; other items are unchanged. */
export function withProposals(
  items: readonly ChatItem[],
  found: ReadonlyMap<string, ProposalLookup>,
): ChatItem[] {
  return items.map((i) => {
    const id = idOf(i);
    const hit = id ? found.get(id) : undefined;
    if (i.kind !== "assistant" || !i.answer || !hit) return i;
    if ("found" in hit) {
      const { proposalIssue: _, ...rest } = i;
      return { ...rest, answer: { ...i.answer, proposal: hit.found } } satisfies AssistantItem;
    }
    return {
      ...i,
      proposalIssue: "gone" in hit ? { kind: "gone" } : { kind: "failed", message: hit.failed },
    };
  });
}

export type ProposalStanding =
  "open" | "expired" | "stale" | "accepted" | "rejected" | "superseded" | "unchecked";

/** Whether a proposal can still be acted on, given the revision now loaded. */
export function standingOf(
  p: Pick<ProposalV1, "status" | "revision">,
  revision: string | null,
  issue?: AssistantItem["proposalIssue"],
): ProposalStanding {
  if (p.status !== "pending") return p.status;
  if (issue?.kind === "gone") return "expired";
  if (revision !== null && p.revision !== revision) return "stale";
  return issue ? "unchecked" : "open";
}

export const STANDING: Record<ProposalStanding, { label: string; why: string | null }> = {
  open: { label: "waiting for review", why: null },
  expired: {
    label: "expired",
    why: "The server no longer holds this proposal, so it cannot be reviewed or validated. Ask again for a new one.",
  },
  stale: {
    label: "out of date",
    why: "The code changed after this proposal was written. It is kept for reference; ask again to get one for the current code.",
  },
  accepted: { label: "accepted", why: null },
  rejected: { label: "rejected", why: null },
  superseded: { label: "replaced by a revision", why: null },
  unchecked: {
    label: "status unknown",
    why: "The server could not be asked whether this proposal is still open. Reopen the conversation to try again.",
  },
};
