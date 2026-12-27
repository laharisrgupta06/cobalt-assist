/**
 * Per-model rate-limit governor (sliding 60 s window). Groq admits a request against tokens-per-minute using
 * input tokens + max_completion_tokens, so reservations use that sum. Models that answer 429 cool down;
 * models that are unavailable are disabled for the session.
 */
import type { RateInfo } from "./provider.js";

const WINDOW_MS = 60_000;

interface Reservation {
  at: number;
  tokens: number;
}

interface ModelState {
  reservations: Reservation[];
  coolUntil: number;
  disabled?: string;
  rate?: RateInfo & { at: number };
}

export type Plan =
  | { model: string; waitMs: 0 }
  | { model: string; waitMs: number }
  | { model: undefined; reason: string };

export interface ModelStatus {
  model: string;
  budget: number;
  usedTokens: number;
  requests: number;
  coolingMs: number;
  disabled?: string;
  providerRemainingTokens?: number;
  providerRemainingRequestsToday?: number;
}

export class Governor {
  private readonly state = new Map<string, ModelState>();

  constructor(
    readonly models: string[],
    private readonly tpm: number,
    private readonly rpm: number,
    private readonly now: () => number = Date.now,
  ) {
    for (const m of models) this.state.set(m, { reservations: [], coolUntil: 0 });
  }

  private live(m: string): ModelState {
    const s = this.state.get(m) ?? { reservations: [], coolUntil: 0 };
    const t = this.now();
    s.reservations = s.reservations.filter((r) => t - r.at < WINDOW_MS);
    this.state.set(m, s);
    return s;
  }

  private used(s: ModelState): number {
    return s.reservations.reduce((a, r) => a + r.tokens, 0);
  }

  /** Milliseconds until `m` can take a request of `tokens`, or Infinity if it never can. */
  waitFor(m: string, tokens: number): number {
    const s = this.live(m);
    if (s.disabled || tokens > this.tpm) return Infinity;
    const t = this.now();
    let wait = Math.max(0, s.coolUntil - t);
    // Provider-reported remaining tokens (fresh within the window) can be lower than our own estimate.
    if (
      s.rate?.remainingTokens !== undefined &&
      t - s.rate.at < 5_000 &&
      s.rate.remainingTokens < tokens
    ) {
      wait = Math.max(wait, s.rate.resetTokensMs ?? 6_000);
    }
    let used = this.used(s);
    const sorted = [...s.reservations].sort((a, b) => a.at - b.at);
    let k = 0;
    let free = t;
    while (
      (used + tokens > this.tpm || s.reservations.length - k >= this.rpm) &&
      k < sorted.length
    ) {
      const r = sorted[k] as Reservation;
      used -= r.tokens;
      free = r.at + WINDOW_MS;
      k++;
    }
    return Math.max(wait, free - t);
  }

  /** Give the preferred model a bounded wait before looking for the earliest alternative. */
  plan(tokens: number, exclude: Set<string> = new Set(), preferred?: string, patienceMs = 0): Plan {
    const candidates = [...this.models]
      .sort((a, b) => Number(b === preferred) - Number(a === preferred))
      .filter((m) => !exclude.has(m) && !this.live(m).disabled);
    if (candidates.length === 0) return { model: undefined, reason: "no models available" };
    if (tokens > this.tpm)
      return {
        model: undefined,
        reason: `request needs ~${tokens} tokens; the per-minute budget is ${this.tpm}`,
      };
    let best: { model: string; waitMs: number } | undefined;
    for (const m of candidates) {
      const w = this.waitFor(m, tokens);
      if (w === 0 || (m === preferred && w <= patienceMs)) return { model: m, waitMs: w };
      if (!best || w < best.waitMs) best = { model: m, waitMs: w };
    }
    return best && Number.isFinite(best.waitMs)
      ? best
      : { model: undefined, reason: "no model has capacity" };
  }

  /** Whether a request of `tokens` can ever run within the per-minute budget. */
  fits(tokens: number): boolean {
    return tokens <= this.tpm;
  }

  reserve(m: string, tokens: number) {
    const ticket = { at: this.now(), tokens };
    this.live(m).reservations.push(ticket);
    return (actual: number) => {
      if (Number.isSafeInteger(actual) && actual > 0) ticket.tokens = actual;
    };
  }

  observe(m: string, rate: RateInfo): void {
    if (Object.keys(rate).length > 0) this.live(m).rate = { ...rate, at: this.now() };
  }

  coolDown(m: string, ms: number): void {
    this.live(m).coolUntil = this.now() + ms;
  }

  disable(m: string, reason: string): void {
    this.live(m).disabled = reason;
  }

  status(): ModelStatus[] {
    const t = this.now();
    return this.models.map((m) => {
      const s = this.live(m);
      const fresh = s.rate && t - s.rate.at < WINDOW_MS ? s.rate : undefined;
      return {
        model: m,
        budget: this.tpm,
        usedTokens: this.used(s),
        requests: s.reservations.length,
        coolingMs: Math.max(0, s.coolUntil - t),
        ...(s.disabled ? { disabled: s.disabled } : {}),
        ...(fresh?.remainingTokens !== undefined
          ? { providerRemainingTokens: fresh.remainingTokens }
          : {}),
        ...(s.rate?.remainingRequests !== undefined
          ? { providerRemainingRequestsToday: s.rate.remainingRequests }
          : {}),
      };
    });
  }
}
