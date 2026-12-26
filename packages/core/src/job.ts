/**
 * The part of a batch job chain that one program needs: the steps that run it, plus the earlier steps that
 * may have made their input. Testing a program this way skips the other steps, so the result covers less.
 */
import type { Manifest } from "./manifest.js";
import type { RepoAnalysis } from "./repo.js";

export interface ProgramJob {
  /** The manifest cut down to these steps, with only the executables and datasets they use. */
  manifest: Manifest;
  steps: string[];
  /** Steps of the whole chain that do not run. Empty when the program needs all of them. */
  skipped: string[];
  /** Output datasets that these steps use, so the ones a test can compare. */
  outputs: string[];
}

/** The job for a program's source file, or undefined when no step runs it or nothing can be compared. */
export function jobFor(m: Manifest, program: string): ProgramJob | undefined {
  const runs = new Set(
    m.executables.filter((e) => [e.main, ...e.link].includes(program)).map((e) => e.name),
  );
  const isOutput = (d: string) => m.datasets[d]?.role === "output";
  const needed = new Set<number>();
  // Last step first. cobalt.json does not say which step writes a dataset, so every earlier step that
  // shares an output with a needed one is kept.
  for (let i = m.jobSteps.length - 1; i >= 0; i--) {
    const step = m.jobSteps[i]!;
    if (!runs.has(step.executable) && !needed.has(i)) continue;
    needed.add(i);
    const uses = new Set(Object.values(step.dd).filter(isOutput));
    for (let j = 0; j < i; j++)
      if (Object.values(m.jobSteps[j]!.dd).some((d) => uses.has(d))) needed.add(j);
  }
  const jobSteps = m.jobSteps.filter((_, i) => needed.has(i));
  const used = new Set(jobSteps.flatMap((s) => Object.values(s.dd)));
  const outputs = Object.keys(m.datasets).filter((d) => used.has(d) && isOutput(d));
  if (!outputs.length) return undefined;
  const { boundaryInputs, ...rest } = m;
  return {
    manifest: {
      ...rest,
      jobSteps,
      executables: m.executables.filter((e) => jobSteps.some((s) => s.executable === e.name)),
      datasets: Object.fromEntries(Object.entries(m.datasets).filter(([name]) => used.has(name))),
      ...(boundaryInputs && used.has(boundaryInputs.dataset) ? { boundaryInputs } : {}),
    },
    steps: jobSteps.map((s) => s.step),
    skipped: m.jobSteps.filter((_, i) => !needed.has(i)).map((s) => s.step),
    outputs,
  };
}

type Programs = Pick<RepoAnalysis, "programs">;
const mainAndLinked = (m: Manifest) => new Set(m.executables.flatMap((e) => [e.main, ...e.link]));

/** The files that a manifest's executables are built from: their programs and the copybooks they copy. */
export function builtSources(a: Programs, m: Manifest): Set<string> {
  const programs = mainAndLinked(m);
  const files = new Set(programs);
  for (const { model } of a.programs)
    if (programs.has(model.file)) for (const c of model.copies) if (c.file) files.add(c.file);
  return files;
}

export interface ProgramTest {
  /** The program's source file. */
  file: string;
  /** Its PROGRAM-ID. */
  name: string;
  steps: string[];
  skipped: string[];
  outputs: string[];
  /** The files this test builds. An edit to any other file is not tested by it. */
  sources: string[];
}

/** The programs that can be tested without running the whole chain. */
export function programTests(a: Programs, m: Manifest): ProgramTest[] {
  const programs = mainAndLinked(m);
  return a.programs.flatMap(({ model: { file, programId } }) => {
    const job = programs.has(file) ? jobFor(m, file) : undefined;
    if (!job?.skipped.length) return [];
    const { manifest, ...rest } = job;
    return [{ file, name: programId, ...rest, sources: [...builtSources(a, manifest)].sort() }];
  });
}
