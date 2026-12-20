/**
 * Lets proposal cards in the chat show and open the editor's review of a proposal, without passing
 * callbacks through every chat component.
 */
import { createContext, useContext } from "react";
import type { ProposalV1 } from "../api/v1";

export type ReviewState = "reviewing" | "applied" | null;

export interface ProposalReview {
  stateOf: (id: string) => ReviewState;
  review: (p: ProposalV1) => void;
}

export const ProposalReviewContext = createContext<ProposalReview | null>(null);
export const useProposalReview = () => useContext(ProposalReviewContext);
