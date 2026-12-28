import { it, expect } from "vitest";
import { testEnv } from "./helpers.js";
import { createServices } from "../src/index.js";
import { FakeProvider } from "./fake-provider.js";
import { schema } from "../src/ai/assistant.js";
import { resolveSnippets } from "../src/ai/snippets.js";
import { auditSchema, classifyError, sanitized } from "../src/ai/diagnostics.js";
import {
  targets,
  targetZ,
  resolveTargets,
  fields,
  policyZ,
  compilePolicy,
} from "../src/ai/constrained.js";
import { Governor } from "../src/ai/governor.js";
import { probes } from "../../../evaluations/fixtures/payroll.js";
const files = { "a.cbl": "A\nB" };
const ts = targets(files, [{ file: "a.cbl", start: 2, end: 2 }], "rev");
const value = {
  scopeExpansionRequired: false,
  reason: "replace second line",
  edits: [{ targetId: "T1", replacement: "C" }],
};
const resolve = (x: unknown) => resolveTargets(ts, x, files, "rev");
it("pins original line", () => expect(resolve(value).edits[0]?.originalText).toBe("B"));
it("rejects unknown targets", () =>
  expect(() => resolve({ ...value, edits: [{ targetId: "T9", replacement: "C" }] })).toThrow());
it("requires approval to expand", () =>
  expect(() => resolve({ ...value, scopeExpansionRequired: true })).toThrow());
it("cannot rewrite approved criteria", () =>
  expect(() => resolve({ ...value, criteria: {} })).toThrow());
it("checks hashes", () =>
  expect(() => resolveTargets(ts, value, { "a.cbl": "A\nD" }, "rev")).toThrow());
it("rejects duplicate targets", () =>
  expect(() => resolve({ ...value, edits: value.edits.concat(value.edits) })).toThrow());
it("rejects unsupported schemas", () =>
  expect(() => auditSchema({ type: "object", oneOf: [] })).toThrow());
it.each([
  ["unsupported parameter", "unsupported_parameter"],
  ["invalid schema", "invalid_schema"],
  ["bad request", "http_400"],
  ["timeout", "timeout"],
  ["failed_generation", "generation_failed"],
])("classifies %s", (m, k) => expect(classifyError(m!, 400)).toBe(k));
it("redacts failed outputs", () =>
  expect(
    JSON.stringify(sanitized({ message: "private text", code: "private text" })),
  ).not.toContain("private"));
it("resolves trusted snippets", () =>
  expect(resolveSnippets("[S1]", ["X.cbl:1-2"])).toBe("[[X.cbl:1-2]]"));
it("does not invent missing citations", () =>
  expect(resolveSnippets("none", ["X.cbl:1-2"])).toBe("none"));
it("does not map unknown identifiers", () =>
  expect(resolveSnippets("[S2]", ["X.cbl:1-2"])).toBe("[S2]"));
it("reserves then releases unused tokens", () => {
  const g = new Governor(["x"], 100, 10, () => 0);
  const settle = g.reserve("x", 90);
  expect(g.plan(20)).toMatchObject({ waitMs: 60000 });
  settle(10);
  expect(g.plan(20)).toMatchObject({ waitMs: 0 });
});
const s = createServices(testEnv().cfg, {
  provider: new FakeProvider([{ text: JSON.stringify({ ...value, criteria: {} }) }]),
});
const fs = fields(s);
const id = (field: string) => fs.find((f) => f.field === field)!.id;
const p = {
  clarification: "",
  description: "Additional annual tax",
  conditions: [{ field: id("PAY-TAXABLE-ANN"), comparison: ">", value: "3000000" }],
  affected: [
    "PAY-TAX-ANN",
    "PAY-CESS-ANN",
    "PAY-TDS-MON",
    "PAY-NET-MON",
    "F16-TAX-ON-INCOME",
    "F16-CESS",
    "F16-TOTAL-TAX",
    "*",
  ].map(id),
  examples: ["3100000 adds 5000"],
};
const marginal = {
  output: id("PAY-TAX-ANN"),
  operation: "marginal",
  value: "3000000",
  measure: id("PAY-TAXABLE-ANN"),
  oldRate: "0.30",
  newRate: "0.35",
};
const rule = (check = {}) => ({ ...p, checks: [{ ...marginal, ...check }] });
it("audits both wire schemas", () => {
  auditSchema(schema("replacement", targetZ(ts)).schema);
  auditSchema(schema("policy", policyZ(fs)).schema);
});
it.each(["TAX-SLAB-COUNT", "F999"])("rejects invalid output %s", (output) =>
  expect(() => compilePolicy(s, fs, rule({ output }))).toThrow(),
);
it("maps approved catalogue and verifies numerical boundaries", () =>
  expect(Object.values(probes(s, compilePolicy(s, fs, rule()))).every(Boolean)).toBe(true));
it("detects a wrong numerical rule", () =>
  expect(
    Object.values(probes(s, compilePolicy(s, fs, rule({ newRate: "0.36" })))).every(Boolean),
  ).toBe(false));
const req = {
  messages: [{ role: "user" as const, content: "test" }],
  maxTokens: 100,
  mode: "json_object" as const,
};
const opts = { purpose: "repair", promptVersion: "test", maxAttempts: 1, bypassCache: true };
it("validates semantic output in JSON object mode", async () => {
  await expect(s.llm.json(req, schema("replacement", targetZ(ts)), resolve, opts)).rejects.toThrow(
    /Invalid model response/,
  );
});
it("cancels governor waits", async () => {
  const controller = new AbortController();
  for (const m of s.llm.governor.models) s.llm.governor.coolDown(m, 5000);
  await expect(
    s.llm.json({ ...req, signal: controller.signal }, schema("replacement", targetZ(ts)), resolve, {
      ...opts,
      onEvent: (e) => {
        if (e.type === "waiting") controller.abort();
      },
    }),
  ).rejects.toMatchObject({ name: "AbortError" });
});

import { strictExclusions } from "../src/ai/llm.js";
import { assignmentEvidence } from "../src/ai/constrained.js";
it("routes strict requests away from observed generation failures", () => {
  const q = "qwen/qwen3.8-27b",
    models = [q, "openai/gpt-oss-20b"];
  expect(strictExclusions("groq", models, "replacement", "strict")).toEqual([q]);
  expect(strictExclusions("groq", models, "replacement", "json_object")).toEqual([]);
  expect(strictExclusions("groq", models, undefined, "strict")).toEqual([]);
});
it("includes indirect output assignments as evidence", () => {
  const lines = assignmentEvidence(s.repo.analysis.files, fs, ["src/TAXCALC.cbl"]);
  expect(lines.join("\n")).toContain("WS-TDS-MON TO PAY-TDS-MON");
  expect(lines.join("\n")).toContain("PAY-NET-MON = WS-GROSS-MON - WS-TDS-MON");
  expect(lines.join("\n")).toContain("LK-TAX-ANN + LK-CESS-ANN");
});

it("compiles a flat threshold increase as a constant difference only in scope", () => {
  const c = compilePolicy(
    s,
    fs,
    rule({ operation: "conditional_delta", value: "7", measure: "", newRate: "", oldRate: "" }),
  );
  expect(c.rules[0]?.expression).toEqual(["7"]);
  expect(c.rules[0]?.mode).toBe("difference");
  expect(c.rules[0]?.when).toEqual([expect.objectContaining({ op: ">", value: "3000000" })]);
});
