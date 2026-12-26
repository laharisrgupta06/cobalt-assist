/**
 * Testing one program instead of the whole project, in words. Which job steps a program needs, and what a
 * run left out, come from the server; nothing here works them out again.
 */
import type { ProgramTest } from "@cobalt/core";
import type { PartialRun } from "@cobalt/server";
import type { Catalogue, Expectation } from "./ownEdits";

/** "A", "A and B", "A, B and C". */
export const listed = (x: readonly string[]) =>
  x.length > 1 ? `${x.slice(0, -1).join(", ")} and ${x.at(-1)}` : (x[0] ?? "");

/** The outputs that this test can compare; all of them when no program is chosen. */
export const outputsOf = (catalogue: Catalogue, test: ProgramTest | undefined): Catalogue =>
  test ? catalogue.filter((d) => test.outputs.includes(d.name)) : catalogue;

/** Drops the expected outputs, and the condition, that these outputs do not have. */
export function keepOutputs(x: Expectation, outputs: readonly string[]): Expectation {
  const has = (dataset: string) => outputs.includes(dataset);
  return {
    ...x,
    outputs: x.outputs.filter((o) => has(o.slice(0, o.indexOf(".")))),
    where: x.where && has(x.where.dataset) ? x.where : null,
  };
}

/** Before a run: what this test covers, and whether it would test any of the edits. */
export function testPlan(test: ProgramTest, files: readonly string[]) {
  const outside = files.filter((f) => !test.sources.includes(f));
  const none = outside.length === files.length;
  return {
    runs: `Runs ${listed(test.steps)}. Does not run ${listed(test.skipped)}.`,
    problem: none
      ? `${test.name} uses none of your edited files. Choose another program or the whole project.`
      : undefined,
    // Only a hint: an unsaved edit may add a COPY. The result lists what really was not tested.
    outside:
      outside.length && !none
        ? `As saved, ${test.name} does not use ${listed(outside)}, so this may not test ${outside.length > 1 ? "those edits" : "that edit"}.`
        : undefined,
  };
}

/** After a run, whatever its outcome: what the server says the test covered and left out. */
export function leftOut(only: PartialRun): string {
  return [
    `This test covers only ${only.name || only.file} (${only.steps.length > 1 ? "jobs" : "job"} ${listed(only.steps)}).`,
    `Left out: ${listed(only.skipped)}.`,
    ...(only.untested.length ? [`Not tested: ${listed(only.untested)}.`] : []),
    "Test the whole project to check everything.",
  ].join(" ");
}
