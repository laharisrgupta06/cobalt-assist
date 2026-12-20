import type { Usage } from "@cobalt/server";
export interface Row {
  id: string;
  category: string;
  instruction: string;
  source: string;
  operation: string;
  checks: string;
  expectedFiles?: string[];
  expectedSymbols?: string[];
  mode: "live" | "scripted" | "deterministic";
  attempt: number;
  model?: string;
  usage?: Usage;
  cached?: boolean;
  ms: number;
  ok: boolean;
  error?: string;
  structured?: boolean;
  applicable?: boolean;
  compiled?: boolean;
  behaviour?: boolean;
  citations?: number;
  valid?: number;
  probes?: Record<string, boolean>;
  correct?: boolean;
  mutationRejected?: boolean;
  restored?: boolean;
  providerMs?: number;
}
export function ensure(value: unknown, reason: string): asserts value {
  if (!value) throw Error(reason);
}
