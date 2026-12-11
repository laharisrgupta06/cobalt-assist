/**
 * Load copybook/program models and record layouts from a repo directory on disk.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  buildCopybookModel,
  buildProgramModel,
  mapResolver,
  type CopybookModel,
  type CopybookResolver,
  type DatasetLayout,
  type Manifest,
  type RecordLayoutRef,
} from "@cobalt/core";

export function copybookFiles(repoDir: string, manifest: Manifest): Record<string, string> {
  const files: Record<string, string> = {};
  for (const d of manifest.copybookDirs) {
    const dir = join(repoDir, d);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) files[`${d}/${f}`] = readFileSync(join(dir, f), "utf8");
  }
  return files;
}

export function repoResolver(repoDir: string, manifest: Manifest): CopybookResolver {
  return mapResolver(copybookFiles(repoDir, manifest));
}

export function copybookLookup(
  repoDir: string,
  manifest: Manifest,
): (name: string) => CopybookModel | undefined {
  const files = copybookFiles(repoDir, manifest);
  const resolver = mapResolver(files);
  return (name: string) => {
    const found = resolver.resolve(name);
    return found ? buildCopybookModel(found.file, found.content, resolver) : undefined;
  };
}

/** Record layout for a dataset, or undefined for report-style datasets. */
export function datasetLayout(
  repoDir: string,
  manifest: Manifest,
  layout: DatasetLayout,
  key: string | undefined,
): RecordLayoutRef | undefined {
  if ("report" in layout) return undefined;
  const resolver = repoResolver(repoDir, manifest);
  const data =
    "copybook" in layout
      ? copybookLookup(repoDir, manifest)(layout.copybook)?.data
      : buildProgramModel(
          layout.program,
          readFileSync(join(repoDir, layout.program), "utf8"),
          resolver,
        ).data;
  const rec = data?.items.find((i) => i.name === layout.record.toUpperCase() && i.level === 1);
  if (!data || !rec) throw new Error(`record ${layout.record} not found for dataset layout`);
  return { data, recordId: rec.id, keyField: (key ?? "").toUpperCase() };
}
