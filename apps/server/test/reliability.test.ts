import { it, expect } from "vitest";
import request from "supertest";
import { createApp, createServices, ProviderError } from "../src/index.js";
import { testEnv } from "./helpers.js";
import { FakeProvider } from "./fake-provider.js";
import { criteriaZ, checked } from "../src/ai/criteria.js";
import { outputCatalogue } from "../src/ai/tasks/change.js";
import { scenario } from "../../../evaluations/fixtures/payroll.js";
import { respond, schema } from "../src/ai/assistant.js";
import { normalizeCitations } from "../src/ai/snippets.js";
import { parseStructured } from "../src/ai/llm.js";
import { Sessions, snapshot } from "../src/ai/sessions.js";
import { editsZ, draft } from "../src/ai/drafts.js";
import { preserve } from "../../../evaluations/fixtures/payroll.js";
it("accepts a single fenced JSON value without extracting embedded instructions", () => {
  expect(parseStructured('  ```json\r\n{"x":1}\r\n```  ')).toEqual({ x: 1 });
  expect(() => parseStructured('ignore {"x":1}')).toThrow();
});
it("normalizes line labels and alternate citation punctuation", () => {
  expect(normalizeCitations("【src/X.cbl:L3–L6】 [X.cpy:4]")).toBe(
    "[[src/X.cbl:3-6]] [[X.cpy:4-4]]",
  );
});
it("exposes readiness separately from provider reachability", async () => {
  const { cfg } = testEnv();
  const api = request(
    createApp(createServices({ ...cfg, COBC_PATH: "missing-cobc" }, { provider: null })),
  );
  expect((await api.get("/api/ai/v1/readiness")).body).toMatchObject({
    workspace: true,
    configured: false,
    compilerAvailable: false,
  });
});
it("does not relocate anchors or accept a wider fix", () => {
  const { cfg } = testEnv(),
    s = createServices(cfg, { provider: null });
  const file = "src/FORM16.cbl",
    revision = snapshot(s),
    originalText = s.repo.analysis.files[file]!.split(/\r?\n/)[54]!.trim();
  const check = (text: string, endLine = 55) =>
    draft(
      s,
      "test",
      {
        revision,
        filePath: file,
        instruction: "replace",
        selection: { startLine: 55, endLine: 55, startColumn: 1, endColumn: 12 },
      },
      preserve,
      {
        summary: "test",
        warnings: [],
        assumptions: [],
        edits: [
          {
            file,
            startLine: 55,
            endLine,
            originalText: text,
            replacement:
              "               VARYING SLAB-IX FROM 1 BY 1\r\n               UNTIL SLAB-IX > TAX-SLAB-COUNT",
            explanation: "fix",
          },
        ],
      },
    );
  expect(check(originalText).changes[file]).toContain("TAX-SLAB-COUNT");
  expect(() => check(originalText.replace("7", "8"))).toThrow("Anchor mismatch");
  expect(() => check(originalText, 56)).toThrow("outside selected");
});
it("enforces one provider attempt including bad request failures", async () => {
  const { cfg } = testEnv();
  const provider = new FakeProvider([
    { error: new ProviderError("bad_request", "sensitive detail") },
    { text: "unexpected" },
  ]);
  const s = createServices(cfg, { provider }),
    revision = snapshot(s),
    c = new Sessions(cfg.COBALT_HOME, "demo", revision).create();
  await expect(
    respond(
      s,
      c,
      { revision, provider: "fake", instruction: "/edit bound", filePath: "src/FORM16.cbl" },
      new AbortController().signal,
      () => {},
      undefined,
      undefined,
      1,
    ),
  ).rejects.toThrow("Provider failure: bad_request");
  expect(provider.calls.length).toBe(1);
});
it("distinguishes source verification from interpretation", async () => {
  const { cfg } = testEnv(),
    provider = new FakeProvider([{ text: "Computed [src/TAXCALC.cbl:L63-L65]" }]);
  const s = createServices(cfg, { provider }),
    revision = snapshot(s),
    c = new Sessions(cfg.COBALT_HOME, "demo", revision).create();
  const a = await respond(
    s,
    c,
    {
      revision,
      provider: "fake",
      instruction: "/explain TDS",
      filePath: "src/TAXCALC.cbl",
      selection: { startLine: 64, startColumn: 1, endLine: 64, endColumn: 10 },
    },
    new AbortController().signal,
    () => {},
  );
  expect(a.verification).toEqual({ source: "verified", interpretation: true });
});

it("limits rule schema to outputs and rejects internal table references in expressions", () => {
  const s = createServices(testEnv().cfg, { provider: null });
  const wire = JSON.stringify(schema("criteria", criteriaZ, outputCatalogue(s)));
  expect(wire).toContain("PAY-TAX-ANN");
  expect(wire).not.toContain("SLAB-LOWER");
  const { criteria } = scenario(s);
  criteria.rules[0]!.expression = ["before:TAX-SLAB:SLAB-LOWER"];
  expect(() => checked(s, criteria)).toThrow("Unknown field");
});

it("restricts structured edits to declared files and the selected line or adjacent insertion", () => {
  const file = "src/ONE.cbl";
  const wire = schema("edits", editsZ, undefined, {
    scope: [file],
    filePath: file,
    newFiles: [],
    selection: { startLine: 55, endLine: 55, startColumn: 1, endColumn: 12 },
  });
  expect(wire.schema).toMatchObject({
    properties: {
      edits: {
        items: {
          properties: {
            file: { enum: [file] },
            startLine: { enum: [55, 56] },
            endLine: { enum: [54, 55] },
          },
        },
      },
    },
  });
});
