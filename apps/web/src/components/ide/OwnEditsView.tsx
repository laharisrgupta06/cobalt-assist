/**
 * Test your own unsaved edits in the isolated runner before saving them: what they are expected to change,
 * an explicit review, then the server's real result. The run is a preview; it never approves or saves.
 */
import { FlaskConical } from "lucide-react";
import { useState } from "react";
import { intentOf } from "../../ide/ownEdits";
import { resultOf, savedCodeBroken } from "../../ide/execution";
import { leftOut, testPlan } from "../../ide/programTest";
import type { Runner } from "../../ide/useRunner";
import { Button } from "../../ui/Button";
import { Spinner } from "../../ui/Feedback";
import { ExpectationFields } from "./ExpectationFields";
import { TestScope } from "./TestScope";
import { RanInBadge, VerdictBadge } from "./VerdictBadge";

interface Props {
  runner: Runner;
  /** Files with unsaved edits. */
  files: readonly string[];
  /** Shows a file's edits next to the original. */
  onCompare: (file: string) => void;
  onResults: () => void;
}

export function OwnEditsView({ runner: r, files, onCompare, onResults }: Props) {
  const [reviewed, setReviewed] = useState(false);
  const { intent, problem } = intentOf(r.expect, r.catalogue);
  const run = r.run;
  const only = resultOf(run)?.only;
  const unusable = !!r.test && !!testPlan(r.test, files).problem;
  return (
    <section
      aria-label="Test your edits"
      className="space-y-2 border-t border-rule px-3 py-3 text-sm"
    >
      <h3 className="font-semibold text-ink">Test your edits</h3>
      {files.length ? (
        <>
          <p className="text-xs text-ink-3">
            Runs your unsaved edits and the saved code on the same inputs, in the isolated runner.
            Nothing is saved or approved.
          </p>
          <ul className="text-xs">
            {files.map((f) => (
              <li key={f}>
                <button
                  type="button"
                  className="font-mono text-accent hover:underline"
                  title={`Compare ${f} with the original`}
                  onClick={() => onCompare(f)}
                >
                  {f}
                </button>
              </li>
            ))}
          </ul>
          {r.tests ? (
            <TestScope tests={r.tests} value={r.test} files={files} onChange={r.choose} />
          ) : null}
          <ExpectationFields value={r.expect} catalogue={r.catalogue} onChange={r.setExpect} />
          <label className="flex items-start gap-2 border-t border-rule pt-2 text-xs text-ink">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={reviewed}
              onChange={(e) => setReviewed(e.target.checked)}
            />
            I have reviewed these edits and want to run them.
          </label>
          <Button
            size="sm"
            variant={run?.status === "done" && !r.outdated ? "secondary" : "primary"}
            icon={FlaskConical}
            loading={run?.status === "running"}
            disabled={!intent || !reviewed || unusable || r.created.length > 0}
            onClick={() => {
              if (!intent) return;
              // Each run needs its own review: the edits may change before the next one.
              setReviewed(false);
              void r.testEdits(intent).then((ok) => ok && onResults());
            }}
          >
            {run && run.status !== "running" ? "Test edits again" : "Test edits"}
          </Button>
          {r.created.length ? (
            <p className="text-xs text-warn">
              {r.created.join(", ")} {r.created.length > 1 ? "are new files" : "is a new file"} that
              is not saved yet. Only edits to saved files can be tested here: use Save all first.
            </p>
          ) : null}
          {problem ? <p className="text-xs text-warn">{problem}</p> : null}
        </>
      ) : (
        <p className="text-xs text-ink-3">
          Edit a file and come back before saving: your edits are compared with the saved code, so
          there is nothing left to compare once they are saved.
        </p>
      )}
      {run?.status === "running" ? (
        <p role="status" className="flex items-center gap-1.5 text-xs text-ink-3">
          <Spinner /> Compiling and running both versions…
        </p>
      ) : run ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <VerdictBadge run={run} />
          <RanInBadge run={run} />
          <button type="button" className="text-accent hover:underline" onClick={onResults}>
            Show results
          </button>
        </div>
      ) : null}
      {run?.status === "error" || run?.status === "refused" ? (
        <p role="alert" className="text-xs text-hazard">
          {run.error}
        </p>
      ) : null}
      {only ? <p className="text-xs text-warn">{leftOut(only)}</p> : null}
      {run && savedCodeBroken(resultOf(run)) ? (
        <p className="text-xs text-ink-3">
          Your edits were not compiled: there is nothing to compare them with until the saved code
          compiles. If they fix it, save them and use Compile saved code.
        </p>
      ) : null}
      {r.outdated ? (
        <p className="text-xs text-warn">
          Your edits changed after this run. Test again to check them.
        </p>
      ) : null}
    </section>
  );
}
