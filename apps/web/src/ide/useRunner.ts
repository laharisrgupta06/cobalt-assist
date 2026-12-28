/**
 * What a person can ask of the isolated runner without an AI proposal: compile the saved revision
 * (POST /execution/compile), test unsaved edits against it (POST /execution/validate), and run one program
 * of an imported project (POST /execution/run).
 * Neither saves, accepts or approves anything.
 */
import type { IntentSpec, ProgramTest } from "@cobalt/core";
import { useState } from "react";
import { execution, type AiStatus, type CompileResult } from "../api/v1";
import { NOTHING, sameEdits, type Expectation } from "./ownEdits";
import type { ProgramRunState } from "./programRun";
import { keepOutputs, outputsOf } from "./programTest";
import { isRefusal, validationError, type useValidation } from "./useValidation";

export const OWN_EDITS_ID = "own-edits";

/** One compile of the saved revision. `results` exist only when the server returned them. */
export interface SavedCompile {
  startedAt: string;
  status: "running" | "done" | "error" | "refused";
  ok?: boolean;
  results?: CompileResult[];
  error?: string;
}

export function useRunner(
  validation: ReturnType<typeof useValidation>,
  status: AiStatus | null,
  edits: Record<string, string>,
  /** Edited files that are not in the saved project yet. The server tests only changes to saved files. */
  created: readonly string[] = [],
  /** Programs that can be tested alone. Servers without this option do not send any list. */
  tests?: readonly ProgramTest[],
) {
  const [compile, setCompile] = useState<SavedCompile | null>(null);
  // Kept here, not in the view, so it survives closing the sidebar to look at the results.
  const [expect, setExpect] = useState<Expectation>(NOTHING);
  const [program, setProgram] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [programRun, setProgramRun] = useState<ProgramRunState | null>(null);
  // A saved change can take the chosen program away; the whole project is tested then.
  const test = tests?.find((t) => t.file === program);
  const revision = status?.revision;
  const run = validation.latest(OWN_EDITS_ID);

  const compileSaved = async (): Promise<boolean> => {
    if (!revision || compile?.status === "running") return false;
    const startedAt = new Date().toISOString();
    setCompile({ startedAt, status: "running" });
    try {
      const { ok, results } = await execution.compile(revision);
      setCompile({ startedAt, status: "done", ok, results });
      return true;
    } catch (e) {
      const status = isRefusal(e) ? "refused" : "error";
      setCompile({ startedAt, status, error: validationError(e) });
      return false;
    }
  };

  const runProgram = async (file: string): Promise<boolean> => {
    if (!revision || programRun?.status === "running") return false;
    const base = { program: file, startedAt: new Date().toISOString(), revision };
    setProgramRun({ ...base, status: "running" });
    try {
      const result = await execution.run(revision, file);
      setProgramRun({ ...base, status: "done", result });
      return true;
    } catch (e) {
      const status = isRefusal(e) ? "refused" : "error";
      setProgramRun({ ...base, status, error: validationError(e) });
      return false;
    }
  };

  const testEdits = async (intent: IntentSpec): Promise<boolean> => {
    if (!revision || created.length || run?.status === "running") return false;
    const changes = { ...edits };
    const out = await validation.track(
      { proposalId: OWN_EDITS_ID, source: "edits", summary: intent.description, changes },
      async () => {
        const result = await execution.preview(revision, changes, intent, test?.file);
        return { result, diff: result.diff };
      },
    );
    return !!out;
  };

  return {
    /** The outputs that the chosen test compares. */
    catalogue: outputsOf(status?.catalogue ?? [], test),
    tests,
    test,
    /** Tests one program, or the whole project (null). */
    choose: (file: string | null) => {
      setProgram(file);
      const next = tests?.find((t) => t.file === file);
      if (next) setExpect((x) => keepOutputs(x, next.outputs));
    },
    expect,
    setExpect,
    compile,
    compileSaved,
    /** The imported program to run, when more than one can. */
    chosen,
    chooseProgram: setChosen,
    programRun,
    /** The code was saved again after that run. */
    programOutdated: !!programRun && programRun.revision !== revision,
    runProgram,
    created,
    run,
    /** The edits changed after the shown run, so its result no longer describes them. */
    outdated: run?.status === "done" && !sameEdits(run.changes, edits),
    testEdits,
  };
}

export type Runner = ReturnType<typeof useRunner>;
