/**
 * Run one program of an imported project, in the isolated runner. It runs only after a click, on the saved
 * code, and gets neither data files nor typed input. What it printed appears in the Execution tab.
 */
import { Play } from "lucide-react";
import { outcomeOf } from "../../ide/programRun";
import type { Runner } from "../../ide/useRunner";
import { Button } from "../../ui/Button";

interface Props {
  runner: Runner;
  /** Programs that can run on their own, as the server found them. */
  programs: readonly string[];
  unsaved: number;
  onOutput: () => void;
}

export function RunProgramView({ runner: r, programs, unsaved, onOutput }: Props) {
  const file = programs.includes(r.chosen ?? "") ? r.chosen! : programs[0];
  const run = r.programRun;
  const running = run?.status === "running";
  const outcome = run && !running ? outcomeOf(run) : null;
  return (
    <section
      aria-label="Run a program"
      className="space-y-2 border-t border-rule px-3 py-3 text-sm"
    >
      <h3 className="font-semibold text-ink">Run a program</h3>
      <p className="text-xs text-ink-3">
        Runs the saved code once in Docker, for up to 10 seconds. It gets no data files and no typed
        input, and nothing it writes is kept.
      </p>
      {!file ? (
        <p className="text-xs text-warn">
          No program can run on its own. Each one is called by another program or needs parameters.
        </p>
      ) : (
        <>
          <div>
            <label htmlFor="program-to-run" className="text-xs text-ink-2">
              Program
            </label>
            <select
              id="program-to-run"
              className="mt-1 block w-full rounded-sm border border-rule bg-surface px-2 py-1 font-mono text-xs text-ink"
              value={file}
              disabled={running}
              onChange={(e) => r.chooseProgram(e.target.value)}
            >
              {programs.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </div>
          <Button
            size="sm"
            icon={Play}
            loading={running}
            disabled={unsaved > 0}
            onClick={() => void r.runProgram(file).then((done) => done && onOutput())}
          >
            Run program
          </Button>
        </>
      )}
      {unsaved ? (
        <p className="text-xs text-warn">Save or discard your unsaved edits first.</p>
      ) : null}
      {outcome ? (
        <p role="status" className="flex flex-wrap gap-2 text-xs">
          <span className={outcome.ok ? "text-ok" : "text-hazard"}>{outcome.text}</span>
          {r.programOutdated ? (
            <span className="text-warn">The code was saved again after this run.</span>
          ) : null}
          {run?.result ? (
            <button type="button" className="text-accent hover:underline" onClick={onOutput}>
              Show output
            </button>
          ) : null}
        </p>
      ) : null}
    </section>
  );
}
