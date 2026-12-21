import { join } from "node:path";
import { mkdirSync, writeFileSync, cpSync } from "node:fs";
import {
  buildAll,
  runJobChain,
  createServices,
  type Services,
  type MessageRequest,
} from "@cobalt/server";
import { FakeProvider } from "../apps/server/test/fake-provider.js";
import { respond } from "../apps/server/src/ai/assistant.js";
import { Sessions, snapshot, route, guard } from "../apps/server/src/ai/sessions.js";
import { retrieve } from "../apps/server/src/ai/grounding.js";
import { unknownIdentifiers } from "../apps/server/src/ai/verify.js";
import { parseStructured } from "../apps/server/src/ai/llm.js";
import { draft } from "../apps/server/src/ai/drafts.js";
import { examples, manifest, program } from "./fixtures/examples.js";
import { preserve, tax, table, form } from "./fixtures/payroll.js";
import { ensure, type Row } from "./types.js";

export async function offline(s: Services, home: string) {
  const rows: Row[] = [];
  async function run(
    id: string,
    category: string,
    instruction: string,
    operation: string,
    source: string,
    checks: string,
    fn: (r: Row) => Promise<void> | void,
  ) {
    const row: Row = {
      id,
      category,
      instruction,
      operation,
      source,
      checks,
      attempt: 1,
      mode: "deterministic",
      ok: false,
      ms: 0,
    };
    const start = Date.now();
    try {
      await fn(row);
      row.ok = true;
    } catch (e) {
      row.error = e instanceof Error ? e.message.slice(0, 120) : "failed";
      console.log(id, row.error);
    }
    row.ms = Date.now() - start;
    rows.push(row);
  }
  for (const e of examples) {
    const root = join(home, e.id),
      file = "src/" + e.id + ".cbl";
    mkdirSync(join(root, "src"), { recursive: true });
    mkdirSync(join(root, "copybooks"));
    writeFileSync(join(root, file), program(e));
    writeFileSync(
      join(root, "copybooks/LIMITS.cpy"),
      "       01 LIMIT-VALUE PIC 999 VALUE " + e.threshold + ".\n",
    );
    writeFileSync(join(root, "cobalt.json"), JSON.stringify(manifest(e.id)));
    const fake = new FakeProvider([
      { text: e.para + " reads " + e.field + " [[" + file + ":14-14]]" },
      {
        text: JSON.stringify({
          ...preserve,
          intent: { kind: "structural_refactor", description: "Preserve " + e.result },
        }),
      },
    ]);
    const d = createServices(
      { ...s.cfg, DEMO_REPO: root, LLM_TPM_BUDGET: 50000, LLM_MODELS: ["fixture"] },
      { provider: fake, workspaceId: e.id },
    );
    const revision = snapshot(d),
      c = new Sessions(home, e.id, revision).create();
    const m = {
      revision,
      filePath: file,
      provider: "fake",
      instruction: "Explain " + e.para + " and " + e.field,
    };
    const ask = (input: MessageRequest) =>
      respond(d, c, input, AbortSignal.timeout(5000), () => {});
    await run(
      e.id + "-read",
      "understanding",
      m.instruction,
      "explain",
      e.id,
      "Selection, declaration, citation and isolation",
      async (r) => {
        r.mode = "scripted";
        r.model = "fake";
        r.expectedFiles = [file];
        r.expectedSymbols = [e.field, e.para];
        const a = await ask({
          ...m,
          selection: { startLine: 14, endLine: 14, startColumn: 1, endColumn: 12 },
        });
        r.citations = a.citations.length;
        r.valid = a.citations.filter((x) => x.valid).length;
        ensure(
          r.valid &&
            r.expectedSymbols.every((x) => a.context?.symbols.some((y) => y.includes(x))) &&
            !fake.calls[0]!.req.messages[1]!.content.includes("TAXSLAB"),
          "Wrong context",
        );
      },
    );
    await run(
      e.id + "-intent",
      "refactoring",
      "Refactor " + e.para + " without changing outputs",
      "assertions",
      e.id,
      "Typed preservation intent",
      async (r) => {
        r.mode = "scripted";
        r.model = "fake";
        const a = await ask({ ...m, instruction: r.instruction, action: "assertions" });
        r.structured = a.criteria?.intent.kind === "structural_refactor";
        ensure(r.structured, "Invalid intent");
      },
    );
    const lines = program(e).split("\n");
    async function change(
      id: string,
      category: string,
      instruction: string,
      start: number,
      end: number,
      replacement: string,
      expected: string,
      newFile = false,
    ) {
      await run(
        e.id + "-" + id,
        category,
        instruction,
        category === "generation" ? "generate" : category === "business" ? "edit" : "refactor",
        e.id,
        "Anchor, compile and stdout " + expected,
        async (r) => {
          const target = newFile ? "src/HELLO.cbl" : file;
          r.expectedFiles = [target];
          const p = draft(
            d,
            c.id,
            {
              revision,
              instruction,
              scope: newFile ? [] : [file],
              newFiles: newFile ? [target] : [],
            },
            preserve,
            {
              summary: instruction,
              assumptions: [],
              warnings: [],
              edits: [
                {
                  file: target,
                  startLine: start,
                  endLine: end,
                  originalText: lines.slice(start - 1, end).join("\n"),
                  replacement,
                  explanation: instruction,
                },
              ],
            },
          );
          r.applicable = !!p.changes[target];
          const dir = join(home, r.id);
          cpSync(root, dir, { recursive: true });
          writeFileSync(join(dir, target), p.changes[target]!);
          const spec = structuredClone(d.repo.workspace.manifest);
          spec.executables[0]!.main = target;
          const bin = join(dir, "bin");
          const builds = await buildAll(
            { cobc: d.cfg.COBC_PATH, timeoutMs: 30000 },
            dir,
            spec,
            bin,
          );
          r.compiled = builds.length === 1 && builds[0]!.ok;
          ensure(r.compiled, "Compilation failed");
          const job = await runJobChain(spec, bin, join(dir, "io"), {}, 10000);
          r.behaviour = job.ok && job.steps[0]?.stdout.trim() === expected;
          ensure(r.behaviour, "Unexpected output");
        },
      );
    }
    await change(
      "constant",
      "refactor",
      "Replace hard-coded threshold with shared constant",
      14,
      14,
      lines[13]!.replace(String(e.threshold), "LIMIT-VALUE"),
      e.expected,
    );
    await change(
      "threshold",
      "business",
      "Raise threshold above current input",
      14,
      14,
      lines[13]!.replace(String(e.threshold), "999"),
      "000",
    );
    await change(
      "paragraph",
      "generation",
      "Generate a paragraph that clears " + e.result + " and call it before display",
      11,
      12,
      "           PERFORM CLEAR-RESULT\n" +
        lines[10] +
        "\n           STOP RUN.\n       CLEAR-RESULT.\n           MOVE ZERO TO " +
        e.result +
        ".",
      "000",
    );
    if (e.id === "GRADES") {
      await change(
        "evaluate",
        "refactor",
        "Convert nested IF to EVALUATE TRUE",
        14,
        18,
        "           EVALUATE TRUE\n               WHEN TEST-SCORE > 60 AND TEST-SCORE < 90\n                   MOVE 5 TO AWARD\n           END-EVALUATE.",
        "005",
      );
      await change(
        "flat",
        "refactor",
        "Simplify nested IF with AND",
        14,
        18,
        "           IF TEST-SCORE > 60 AND TEST-SCORE < 90\n               MOVE 5 TO AWARD\n           END-IF.",
        "005",
      );
    }
    if (e.id === "METER") {
      await change(
        "percent",
        "business",
        "Add a ten percent surcharge",
        15,
        15,
        "               COMPUTE CHARGE = UNITS-USED * 2.2",
        "330",
      );
      await change(
        "arithmetic",
        "generation",
        "Generate triple-unit pricing",
        15,
        15,
        "               COMPUTE CHARGE = UNITS-USED * 3",
        "450",
      );
    }
    if (e.id === "STOCK") {
      await change(
        "validation",
        "generation",
        "Reject inputs above 20",
        14,
        16,
        "           IF ON-HAND > 20\n               MOVE 999 TO REORDER\n           END-IF.",
        "999",
      );
      await change(
        "condition",
        "business",
        "Require quantity below 22 as well",
        14,
        14,
        "           IF ON-HAND > 20 AND ON-HAND < 22",
        "000",
      );
      await change(
        "program",
        "generation",
        "Generate a greeting program",
        1,
        0,
        "       IDENTIFICATION DIVISION.\n       PROGRAM-ID. HELLO.\n       PROCEDURE DIVISION.\n           DISPLAY 'READY'\n           STOP RUN.",
        "READY",
        true,
      );
    }
  }
  const revision = snapshot(s),
    c = new Sessions(home, "demo", revision).create();
  for (const [id, instruction, file, symbol] of [
    ["perform", "Explain PERFORM 2100-TAX-ONE-SLAB", tax, "2100-TAX-ONE-SLAB"],
    ["pic", "Explain PIC for LK-GROSS-ANN", tax, "LK-GROSS-ANN"],
    ["copy", "Explain COPY TAXSLAB", table, "TAX-SLAB-COUNT"],
    ["table", "Explain OCCURS and REDEFINES for TAX-SLAB-TABLE", table, "TAX-SLAB-TABLE"],
    ["trace", "Trace TAX-SLAB-COUNT across programs", table, "TAX-SLAB-COUNT"],
    ["field", "Explain that same field again", table, "TAX-SLAB-COUNT"],
    ["file", "Explain the previously mentioned file", table, "TAX-SLAB-COUNT"],
    ["switch", "Explain F16-EMP-ID instead", form, "F16-EMP-ID"],
    ["modify", "Replace that field in this file", form, "F16-EMP-ID"],
  ] as const) {
    const category = ["field", "file", "switch", "modify"].includes(id)
      ? "conversation"
      : "understanding";
    await run(
      id,
      category,
      instruction,
      id === "modify" ? "edit" : id === "trace" ? "impact" : "explain",
      "payroll",
      "Graph symbol and file",
      (r) => {
        r.expectedFiles = [file];
        r.expectedSymbols = [symbol];
        const m = { revision, instruction };
        const action = route(m);
        ensure(action === r.operation, "Incorrect routing");
        const ctx = retrieve(s.repo, c, m, action, 3000);
        ensure(
          ctx.info.refs.some((x) => x.startsWith(file + ":")) &&
            ctx.info.symbols.some((x) => x.includes(symbol)),
          "Missing source or symbol " + ctx.info.refs.slice(0, 3).join(),
        );
        if (id === "trace") ensure(ctx.impact.affected.program.length >= 2, "Missing program");
        c.messages = [
          {
            role: "assistant",
            text: instruction,
            action,
            context: ctx.info,
            warnings: [],
            citations: [],
          },
        ];
      },
    );
  }
  const invalid: [string, string, () => unknown, RegExp][] = [
    ["stale", "Edit old revision", () => guard(s, "old", revision), /Refresh/],
    [
      "missing",
      "Explain absent file",
      () =>
        retrieve(
          s.repo,
          c,
          { revision, filePath: "absent.cbl", instruction: "Explain" },
          "explain",
          500,
        ),
      /Unknown source/,
    ],
    [
      "ambiguous",
      "Change it",
      () => draft(s, c.id, { revision, instruction: "Change it" }, preserve, {}),
      /Confirm scope/,
    ],
    [
      "unsupported",
      "/delete all",
      () => route({ revision, instruction: "/delete all" }),
      /Unknown command/,
    ],
    ["invalid", "Invalid JSON", () => parseStructured('{"a":}'), /JSON|Unexpected/],
  ];
  for (const [id, instruction, fn, pattern] of invalid)
    await run(id, "failure", instruction, "reject", "payroll", "Expected rejection", () => {
      try {
        fn();
      } catch (e) {
        ensure(pattern.test(String(e)), "Wrong error");
        return;
      }
      throw Error("Accepted");
    });
  await run(
    "unknown",
    "failure",
    "Lookup GHOST-UNKNOWN",
    "lookup",
    "payroll",
    "No invented symbol",
    () =>
      ensure(
        unknownIdentifiers("GHOST-UNKNOWN", s.repo.knownNames()).includes("GHOST-UNKNOWN"),
        "Invented symbol",
      ),
  );
  return rows;
}
