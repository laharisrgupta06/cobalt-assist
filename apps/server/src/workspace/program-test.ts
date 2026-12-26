/**
 * Checks for testing one program instead of the whole project (POST /execution/validate with `program`).
 * They refuse a test that could not say anything about the edits, before a container starts.
 */
import { analyzeRepo, builtSources, jobFor, type IntentSpec } from "@cobalt/core";
import { z } from "zod";
import { Fault } from "../ai/sessions.js";
import type { Services } from "../services.js";

export function checkProgramTest(
  s: Services,
  program: unknown,
  changes: unknown,
  intent: IntentSpec,
): void {
  const { manifest } = s.repo.workspace;
  const job = typeof program === "string" ? jobFor(manifest, program) : undefined;
  if (!job)
    throw new Fault(400, "invalid", "No job step runs this program, so it cannot be tested alone");
  const missing = [...intent.scope, ...intent.expectChange]
    .map((x) => x.dataset)
    .find((d) => !job.outputs.includes(d));
  if (missing) throw new Fault(400, "intent", `${missing} is not an output of this program's test`);
  const edits = z.record(z.string(), z.string()).safeParse(changes);
  if (!edits.success) throw new Fault(400, "invalid", "Expected existing workspace sources");
  // Read with the edits applied: they may add or remove a COPY.
  const after = analyzeRepo({ ...s.repo.analysis.files, ...edits.data }, job.manifest);
  const built = builtSources(after, job.manifest);
  if (!Object.keys(edits.data).some((f) => built.has(f)))
    throw new Fault(400, "invalid", "This program's test does not use any of the edited files");
}
