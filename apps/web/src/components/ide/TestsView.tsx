/**
 * The Execution and tests view: what this server can run and why, then the bundled reviewed sample change.
 * The sample is offered for Payroll only: Banking bundles just its reference fixture, which must not be
 * loaded as a change in the UI.
 */
import { projectMode } from "../../api/client";
import type { Execution } from "../../ide/execution";
import type { SampleChange } from "../../ide/useSampleChange";
import { ExecutionCard } from "./ExecutionCard";
import { SampleChangeView } from "./SampleChangeView";

interface Props {
  execution: Execution;
  sample: SampleChange;
  /** Files with unsaved edits. */
  unsaved: number;
  /** Saved changes differ from the original; the server runs the sample only on the original. */
  modified: boolean;
  onOpen: (file: string, line?: number) => void;
  onResults: () => void;
}

export function TestsView({ execution, sample, unsaved, modified, onOpen, onResults }: Props) {
  const block = unsaved
    ? "Save or discard your unsaved edits first."
    : modified
      ? "The sample runs only on the original project. Restore the original in the Changes view first."
      : null;
  return (
    <>
      <ExecutionCard x={execution} />
      <SampleChangeView
        sample={sample}
        enabled={execution.sample && projectMode === "payroll"}
        block={block}
        onOpen={onOpen}
        onResults={onResults}
      />
    </>
  );
}
