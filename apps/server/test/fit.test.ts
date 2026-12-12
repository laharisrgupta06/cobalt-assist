import { describe, expect, it } from "vitest";
import { estimateTokens, type ContextPack } from "@cobalt/core";
import { asciiHyphens, fitToBudget, promptTokens } from "../src/ai/fit.js";

describe("fitToBudget", () => {
  it("shrinks the context budget until input + max output fits the per-minute budget", () => {
    const budgets: number[] = [];
    const build = (budget: number) => {
      budgets.push(budget);
      const pack: ContextPack = { task: "t", budget, items: [], totalTokens: budget, dropped: [] };
      return {
        pack,
        messages: [{ role: "user" as const, content: "x".repeat(Math.round(budget * 3.5)) }],
      };
    };
    const out = fitToBudget(build, { contextBudget: 6000, maxOutput: 3000, tpm: 8000 });
    expect(promptTokens(out.messages) + 3000).toBeLessThanOrEqual(7700);
    expect(budgets[0]).toBe(6000);
    expect(budgets.length).toBeGreaterThan(1);
    expect(estimateTokens("abc")).toBe(1);
  });
});

describe("asciiHyphens", () => {
  it("normalises typographic hyphens in COBOL names", () => {
    expect(asciiHyphens("LK‑TAX‑ANN and 2–3 and a – b")).toBe("LK-TAX-ANN and 2-3 and a – b");
    expect(asciiHyphens("LK")).toBe("LK");
  });
});
