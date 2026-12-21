/**
 * Lets proposal cards in the chat show and open the editor's review of a proposal, without passing
 * callbacks through every chat component.
 */
import { createContext, useContext } from "react";
import type { Criteria, PolicyReview, ProposalV1 } from "../api/v1";

export type ReviewState = "reviewing" | "applied" | null;

export interface ProposalReview {
  stateOf: (id: string) => ReviewState;
  review: (p: ProposalV1) => void;
}

export const ProposalReviewContext = createContext<ProposalReview | null>(null);
export const useProposalReview = () => useContext(ProposalReviewContext);

/** Opens the business-impact review of a policy answer in the editor area. */
export interface PolicyReviewOpener {
  open: (criteria: Criteria, review: PolicyReview) => void;
}

export const PolicyReviewContext = createContext<PolicyReviewOpener | null>(null);
export const usePolicyReview = () => useContext(PolicyReviewContext);
