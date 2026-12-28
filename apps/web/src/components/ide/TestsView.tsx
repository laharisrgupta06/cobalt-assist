/**
 * The Execution and tests view: what this server can run and why, then, where the server has the isolated
 * runner, testing your own edits and compiling the saved code, and the bundled reviewed sample change.
 * The sample is offered for Payroll only: Banking bundles just its reference fixture, which must not be
 * loaded as a change in the UI.
 */
import { projectMode } from "../../api/client";
import { isImport, type Execution } from "../../ide/execution";
import type { Runner } from "../../ide/useRunner";
import type { SampleChange } from "../../ide/useSampleChange";
import { ExecutionCard } from "./ExecutionCard";
import { OwnEditsView } from "./OwnEditsView";
import { RunProgramView } from "./RunProgramView";
import { SampleChangeView } from "./SampleChangeView";
import { SavedCompileView } from "./SavedCompileView";

interface Props {
  execution: Execution;
  sample: SampleChange;
  runner: Runner;
  /** Files with unsaved edits. */
  unsaved: ReadonlySet<string>;
  /** Saved changes differ from the original; the server runs the sample only on the original. */
  modified: boolean;
  onOpen: (file: string, line?: number) => void;
  onCompare: (file: string) => void;
  /** Shows the latest run, or the compiler's output, in the bottom panel. */
  /** `asked`: the person clicked a link to see it. */
  onResults: (tab: "validation" | "compiler" | "run", asked?: boolean) => void;
  onCheck: () => Promise<void>;
}

export function TestsView(p: Props) {
  const { execution, sample, runner, unsaved, modified, onOpen } = p;
  const results = () => p.onResults("validation");
  const block = unsaved.size
    ? "Save or discard your unsaved edits first."
    : modified
      ? "The sample runs only on the original project. Restore the original in the Changes view first."
      : null;
  return (
    <>
      <ExecutionCard x={execution} onCheck={p.onCheck} />
      {execution.manual ? (
        <OwnEditsView
          runner={runner}
          files={[...unsaved].sort()}
          onCompare={p.onCompare}
          onResults={results}
        />
      ) : null}
      {execution.compile ? (
        <SavedCompileView
          runner={runner}
          unsaved={unsaved.size}
          imported={isImport(execution)}
          onOutput={(asked) => p.onResults("compiler", asked)}
        />
      ) : null}
      {execution.programs ? (
        <RunProgramView
          runner={runner}
          programs={execution.programs}
          unsaved={unsaved.size}
          onOutput={() => p.onResults("run")}
        />
      ) : null}
      <SampleChangeView
        sample={sample}
        enabled={execution.sample && projectMode === "payroll"}
        block={block}
        onOpen={onOpen}
        onResults={results}
      />
    </>
  );
}
