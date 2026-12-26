/**
 * cobalt.json — how to build and run a COBOL repository as a batch job chain.
 */
import { z } from "zod";

const layoutSchema = z.union([
  z.object({ copybook: z.string(), record: z.string() }),
  z.object({ program: z.string(), record: z.string() }),
  z.object({ report: z.literal(true) }),
]);

const constantRef = z.object({ copybook: z.string(), constant: z.string() });
const tableRef = z.object({ copybook: z.string(), table: z.string(), column: z.string() });

export const manifestSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  searchAliases: z.record(z.string(), z.array(z.string())).optional(),
  sourceFormat: z.literal("fixed"),
  programDirs: z.array(z.string()),
  copybookDirs: z.array(z.string()),
  cobcFlags: z.array(z.string()).default([]),
  executables: z.array(
    z.object({ name: z.string(), main: z.string(), link: z.array(z.string()).default([]) }),
  ),
  datasets: z.record(
    z.string(),
    z.object({
      role: z.enum(["input", "output"]),
      path: z.string().optional(),
      layout: layoutSchema,
      key: z.string().optional(),
    }),
  ),
  jobSteps: z.array(
    z.object({ step: z.string(), executable: z.string(), dd: z.record(z.string(), z.string()) }),
  ),
  boundaryInputs: z
    .object({
      dataset: z.string(),
      thresholds: z.array(z.union([tableRef, constantRef])),
      /** Distance either side of each threshold, in the measure's units (e.g. rupees per year). */
      delta: z.number().positive(),
      /** Input field that carries the measure, and how a threshold maps onto it. */
      measure: z.object({
        field: z.string(),
        offset: constantRef.optional(),
        divisor: z.number().positive().default(1),
      }),
      keyPrefix: z.string(),
      template: z.record(z.string(), z.string()).default({}),
    })
    .optional(),
});

export type Manifest = z.infer<typeof manifestSchema>;
export type DatasetLayout = z.infer<typeof layoutSchema>;
export type ThresholdRef = z.infer<typeof tableRef> | z.infer<typeof constantRef>;

/** Parse and validate cobalt.json content. Throws a readable error when invalid. */
export function parseManifest(json: string): Manifest {
  const result = manifestSchema.safeParse(JSON.parse(json));
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
    throw new Error(`invalid cobalt.json:\n${issues.join("\n")}`);
  }
  return result.data;
}

/** The given files that a manifest names: build sources, dataset layouts and inputs, boundary thresholds. */
export function filesNamedIn(m: Manifest, files: readonly string[]): Set<string> {
  const paths = new Set(m.executables.flatMap((e) => [e.main, ...e.link]));
  const copybooks = new Set<string>();
  for (const d of Object.values(m.datasets)) {
    if (d.path) paths.add(d.path);
    if ("program" in d.layout) paths.add(d.layout.program);
    if ("copybook" in d.layout) copybooks.add(d.layout.copybook.toUpperCase());
  }
  const b = m.boundaryInputs;
  for (const ref of [...(b?.thresholds ?? []), ...(b?.measure.offset ? [b.measure.offset] : [])])
    copybooks.add(ref.copybook.toUpperCase());
  const copybook = (f: string) => /([^/]+)\.(?:cpy|copy)$/i.exec(f)?.[1]?.toUpperCase();
  return new Set(files.filter((f) => paths.has(f) || copybooks.has(copybook(f) ?? "")));
}
