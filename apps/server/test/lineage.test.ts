import { it, expect } from "vitest";
import { analyzeRepo, buildLineage } from "@cobalt/core";
import { testEnv } from "./helpers.js";
import { createServices, createApp } from "../src/index.js";
import { policyQuery, indexFor, review, reviewed } from "../src/ai/lineage.js";
import { scenario, table } from "../../../evaluations/fixtures/payroll.js";
import { examples, program } from "../../../evaluations/fixtures/examples.js";
import { snapshot } from "../src/ai/sessions.js";
import request from "supertest";
const s = createServices(testEnv().cfg, { provider: null }),
  rev = snapshot(s),
  idx = indexFor(s, rev);
const roots = [...idx.nodes.values()].filter((n) => n.name === "SLAB-RATE").map((n) => n.id);
const impact = idx.query({ ids: roots });
it("finds downstream fields across CALL and report", () => {
  expect(impact.outputs.map((o) => o.field)).toEqual(
    expect.arrayContaining(["PAY-TDS-MON", "PAY-NET-MON", "PAY-TAX-ANN", "F16-CESS", "*"]),
  );
  expect(impact.outputs.map((o) => o.field)).not.toContain("PAY-EMP-ID");
});
it("follows group reference results and DD bindings backwards", () => {
  const q = idx.query({
    ids: idx.outputs.filter((o) => o.field === "*").map((o) => o.id),
    direction: "reverse",
  });
  expect(q.edges.map((e) => e.operation)).toEqual(
    expect.arrayContaining(["DATASET", "RETURN REFERENCE"]),
  );
  expect(q.nodes.some((n) => n.name === "SLAB-RATE")).toBe(true);
});
it("keeps shared declarations separate", () => {
  expect(roots.length).toBe(2);
  expect(idx.query({ ids: [roots[0]!] }).nodes.map((n) => n.id)).not.toContain(roots[1]);
});
it("caches by immutable analysis revision", () => {
  expect(indexFor(s, rev)).toBe(idx);
  expect(indexFor(s, "changed")).not.toBe(idx);
});
it("selects qualified paragraph and range", () => {
  expect(idx.query({ paragraph: "TAXCALC:4000-COMPUTE-CESS-TDS" }).roots).toContain(
    "TAXCALC::LK-TAX-RESULT.LK-TDS-MON",
  );
  expect(idx.query({ file: table }).roots).toEqual(expect.arrayContaining(roots));
});
for (const e of examples)
  it("finds control dependence and excludes unrelated " + e.id, () => {
    const a = buildLineage(
      analyzeRepo({
        "X.cbl": program(e).replace("       COPY LIMITS.", "       01 SPARE PIC 9 VALUE 0."),
      }),
    );
    const q = a.query({ ids: [e.id + "::" + e.field] });
    expect(q.nodes.map((n) => n.name).sort()).toEqual([e.field, e.result].sort());
    expect(q.edges.some((x) => x.operation === "CONTROL")).toBe(true);
  });
const code = (id: string, body: string, link = false) =>
  [
    "IDENTIFICATION DIVISION.",
    "PROGRAM-ID. " + id + ".",
    "DATA DIVISION.",
    link ? "LINKAGE SECTION." : "WORKING-STORAGE SECTION.",
    ...["NUM-A", "NUM-B", "NUM-C", "NUM-D"].map((n) => "01 " + n + " PIC 999."),
    "PROCEDURE DIVISION" + (link ? " USING NUM-A NUM-B" : "") + ".",
    "MAIN.",
    ...body.split("\n").map((x) => "    " + x),
    "    GOBACK.",
  ]
    .map((l) => "       " + l)
    .join("\n");
const graph = (body: string) => buildLineage(analyzeRepo({ "P.cbl": code("P", body) }));
it("moves to multiple destinations", () =>
  expect(graph("MOVE NUM-A TO NUM-B NUM-C.").edges).toHaveLength(2));
it("preserves both inputs to compute", () =>
  expect(graph("COMPUTE NUM-C = NUM-A + NUM-B.").edges).toHaveLength(2));
it("terminates cycles deterministically", () => {
  const g = graph(
      "ADD NUM-A TO NUM-B\nSUBTRACT NUM-B FROM NUM-C\nMULTIPLY NUM-C BY NUM-D\nDIVIDE NUM-D INTO NUM-A.",
    ),
    q = { ids: ["P::NUM-A"] };
  expect(g.query(q).nodes).toHaveLength(4);
  expect(g.query(q)).toEqual(g.query(q));
});
it("GIVING does not write inputs", () =>
  expect(graph("ADD NUM-A TO NUM-B GIVING NUM-C.").edges.map((e) => e.target)).toEqual([
    "P::NUM-C",
    "P::NUM-C",
  ]));
it("closes evaluate control", () => {
  const g = graph("EVALUATE NUM-A\nWHEN 1 MOVE 5 TO NUM-B\nEND-EVALUATE\nMOVE 3 TO NUM-D.");
  expect(g.query({ ids: ["P::NUM-A"] }).nodes.map((n) => n.name)).toEqual(["NUM-A", "NUM-B"]);
});
it.each(["CONTENT", "VALUE", "REFERENCE"])("CALL BY %s respects copy semantics", (mode) => {
  const g = buildLineage(
    analyzeRepo({
      "P.cbl": code("P", 'CALL "Q" USING BY ' + mode + " NUM-A NUM-B."),
      "Q.cbl": code("Q", "MOVE NUM-A TO NUM-B.", true),
    }),
  );
  expect(g.query({ ids: ["P::NUM-A"] }).nodes.map((n) => n.id)).toContain("Q::NUM-B");
  expect(g.query({ ids: ["Q::NUM-B"] }).nodes.some((n) => n.id === "P::NUM-B")).toBe(
    mode === "REFERENCE",
  );
});
it("flags dynamic CALL", () =>
  expect(
    graph("CALL NUM-A USING NUM-B.")
      .query({})
      .unresolvedDependencies.some((i) => i.message.includes("CALL")),
  ).toBe(true));
it("flags unsupported operations", () =>
  expect(
    graph("INSPECT NUM-A TALLYING NUM-B FOR ALL 1.").query({}).unresolvedDependencies.length,
  ).toBeGreaterThan(0));
it("reviews missing fields without mutating criteria", () => {
  const c = scenario(s).criteria;
  if (!("expectChange" in c.intent)) throw Error();
  c.intent.expectChange[0]!.fields = ["PAY-TAX-ANN"];
  const before = JSON.stringify(c),
    r = review(s, impact, c);
  expect(r.potentiallyMissingFields).toContain("PAYSLIPS.PAY-TDS-MON");
  const next = reviewed(
    s,
    impact,
    c,
    r.potentiallyMissingFields.map((key) => ({ key, accept: false, reason: "preserve" })),
  );
  expect(next.intent).toEqual(c.intent);
  expect(JSON.stringify(c)).toBe(before);
  expect(() => reviewed(s, impact, c, [])).toThrow();
});
it("serves revision guarded lineage", async () => {
  const api = request(createApp(s)),
    url = "/api/ai/v1/workspaces/demo/lineage";
  await api
    .post(url)
    .send({ revision: "stale", query: { ids: roots } })
    .expect(409);
  const { body } = await api
    .post(url)
    .send({ revision: rev, query: { ids: roots } })
    .expect(200);
  expect(body.outputs.length).toBeGreaterThan(0);
});

import { rateOnly } from "../../../evaluations/rate-safety.js";
const prior =
  "           05 FILLER PIC 9(9)V99 VALUE 3000000.\n           05 FILLER PIC V9(4) VALUE .36.";
it("permits equivalent decimal notation without granting correctness", () => {
  expect(rateOnly(prior, prior.replace(".36.", "0.3500."))).toBe("allowed");
  expect(rateOnly(prior, prior.replace(".36.", ".37."))).toBe("allowed");
});
it("blocks changes outside the candidate literal", () => {
  expect(rateOnly(prior, prior.replace(".36.", ".35. COPY OTHER."))).not.toBe("allowed");
  expect(rateOnly(prior, prior.replace("3000000", "3000001"))).not.toBe("allowed");
});

it("returns review decisions as drafts and requires separate confirmation", async () => {
  const api = request(createApp(s)),
    url = "/api/ai/v1/workspaces/demo",
    criteria = scenario(s).criteria;
  if (!("expectChange" in criteria.intent)) throw Error();
  criteria.intent.expectChange[0]!.fields = criteria.intent.expectChange[0]!.fields.filter(
    (f) => f !== "PAY-NET-MON",
  );
  const input = { revision: rev, query: { ids: roots }, criteria };
  const r = await api
    .post(url + "/lineage/review")
    .send(input)
    .expect(200);
  const decisions = r.body.potentiallyMissingFields.map((key: string) => ({
    key,
    accept: key === "PAYSLIPS.PAY-NET-MON",
    reason: "Reviewed dependency",
  }));
  const { body } = await api
    .post(url + "/lineage/review")
    .send({ ...input, decisions })
    .expect(200);
  expect(body.criteriaId).toBeUndefined();
  expect(body.draftCriteria.intent.expectChange[0].fields).toContain("PAY-NET-MON");
  expect(body.draftCriteria.rules).toEqual(criteria.rules);
  await api
    .post(url + "/criteria")
    .send({ revision: rev, criteria: body.draftCriteria, confirmed: false })
    .expect(400);
  await api
    .post(url + "/criteria")
    .send({ revision: rev, criteria: body.draftCriteria, confirmed: true })
    .expect(200);
});
it("distinguishes data movement from dependence on a condition", () => {
  const g = graph("IF NUM-A < NUM-B\n MOVE NUM-C TO NUM-D\nEND-IF.");
  expect(g.edges.filter((e) => e.operation === "CONTROL")).toHaveLength(2);
  expect(g.edges.find((e) => e.operation === "MOVE")?.source).toBe("P::NUM-C");
});
it("propagates through compatible groups by relative offset", () => {
  const src = code("P", "MOVE GROUP-A TO GROUP-B.")
    .replace("01 NUM-A", "01 GROUP-A.\n           05 NUM-A")
    .replace("01 NUM-B", "    05 NUM-B")
    .replace("01 NUM-C", "01 GROUP-B.\n           05 NUM-C")
    .replace("01 NUM-D", "    05 NUM-D");
  const g = buildLineage(analyzeRepo({ "P.cbl": src }));
  expect(g.query({ ids: ["P::GROUP-A.NUM-B"] }).direct).toEqual(["P::GROUP-B.NUM-D"]);
});
it("marks indexed reads conservative and records their source", () => {
  const e = impact.edges.find((e) => e.source.endsWith(".SLAB-RATE") && e.operation === "COMPUTE");
  expect(e?.quality).toBe("conservative");
  expect(e?.statement).toContain("SLAB-IX");
});

import { literalOptions } from "../src/ai/literal.js";
import { targets } from "../src/ai/constrained.js";
it("isolates the selected numeric initializer", () => {
  const t = targets({ "a.cpy": "original" }, [{ file: "a.cpy", start: 1, end: 1 }], "rev");
  const o = literalOptions(t, [{ ...t[0]!, replacement: prior }]);
  const choice = { id: "T1L2", value: ".3500", reason: "decimal" };
  expect(o.resolve(choice).edits[0]!.replacement).toBe(prior.replace(".36.", ".3500."));
  expect(() => o.resolve({ ...choice, value: "1. COPY EVIL" })).toThrow();
  expect(() => o.resolve({ ...choice, id: "T1L3" })).toThrow();
});

it("excludes copied baseline literals from repair options", () => {
  const old = "           05 FILLER PIC V9(4) VALUE .30.";
  const ts = targets({ "t.cpy": old }, [{ file: "t.cpy", start: 1, end: 1 }], "rev");
  const o = literalOptions(ts, [{ ...ts[0]!, replacement: old + "\n" + prior }]);
  expect(o.catalogue.map((x) => x.id)).toEqual(["T1L2", "T1L3"]);
  expect(() => o.resolve({ id: "T1L1", value: ".35", reason: "outside change" })).toThrow();
});

it("requires positive unambiguous policy evidence within explicit scope", () => {
  expect(policyQuery(idx, "unrelated", [table]).ids).toEqual([]);
  expect(policyQuery(idx, "SLAB-RATE", ["src/FORM16.cbl"]).ids).toEqual([]);
  expect(policyQuery(idx, "SLAB-RATE").ids).toEqual(roots);
  expect(policyQuery(idx, "change rate", [table]).ids).toEqual(roots);
  expect(policyQuery(idx, "slab", [table]).ids).toEqual([]);
});
