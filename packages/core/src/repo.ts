/**
 * Analyse a whole repository: programs, copybooks, procedures, code graph and hazards.
 */
import type { Diagnostic } from "./types.js";
import { mapResolver } from "./cobol/preprocess.js";
import { buildCopybookModel, buildProgramModel, type CopybookModel } from "./cobol/program.js";
import { parseProcedure } from "./cobol/parse-procedure.js";
import { buildGraph, type ProgramAnalysis } from "./graph/build.js";
import type { CodeGraph } from "./graph/types.js";
import { detectHazards, type Hazard } from "./impact/hazards.js";
import type { Manifest } from "./manifest.js";

export interface RepoAnalysis {
  files: Record<string, string>;
  manifest?: Manifest;
  programs: ProgramAnalysis[];
  copybooks: CopybookModel[];
  graph: CodeGraph;
  hazards: Hazard[];
  diagnostics: Diagnostic[];
}

const PROGRAM = /\.(cbl|cob|cobol)$/i;
const COPYBOOK = /\.(cpy|copy)$/i;

/** `files` maps repo-relative paths to content (programs, copybooks; other files are ignored). */
export function analyzeRepo(files: Record<string, string>, manifest?: Manifest): RepoAnalysis {
  const copyFiles = Object.fromEntries(Object.entries(files).filter(([p]) => COPYBOOK.test(p)));
  const resolver = mapResolver(copyFiles);
  const copybooks = Object.entries(copyFiles)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([p, c]) => buildCopybookModel(p, c, resolver));
  const programs: ProgramAnalysis[] = Object.entries(files)
    .filter(([p]) => PROGRAM.test(p))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([p, c]) => {
      const model = buildProgramModel(p, c, resolver);
      return { model, proc: parseProcedure(model) };
    });
  const graph = buildGraph(programs, copybooks, manifest);
  const diagnostics = [
    ...copybooks.flatMap((c) => c.diagnostics),
    ...programs.flatMap((p) => [...p.model.diagnostics, ...p.proc.diagnostics]),
  ];
  return {
    files,
    ...(manifest ? { manifest } : {}),
    programs,
    copybooks,
    graph,
    hazards: detectHazards(programs),
    diagnostics,
  };
}
