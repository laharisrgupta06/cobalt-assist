/**
 * Where an answer's text came from. "Live" is claimed only for a real provider's fresh reply: a cached
 * reply says when it was generated, and a scripted test provider's reply is a fixture, never AI output.
 */
import type { Answer } from "../api/v1";

export type AnswerOrigin = "analysis" | "fixture" | "cached" | "live";

/** Ids used by scripted providers (`FakeProvider` in the server tests reports "fake"). */
const SCRIPTED = /^(fake|fixture|scripted|mock|stub|test)\b/i;

export const isScripted = (provider: string): boolean => SCRIPTED.test(provider);

export function originOf(meta: Answer["meta"]): AnswerOrigin {
  if (!meta) return "analysis";
  if (isScripted(meta.provider)) return "fixture";
  return meta.cached ? "cached" : "live";
}
