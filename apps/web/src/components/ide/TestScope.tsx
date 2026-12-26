/**
 * The choice between testing the whole project and testing one program, which runs only the jobs that the
 * program needs.
 */
import type { ProgramTest } from "@cobalt/core";
import { testPlan } from "../../ide/programTest";

interface Props {
  /** Programs that can be tested alone; empty when each one needs the whole job. */
  tests: readonly ProgramTest[];
  /** The chosen program; undefined means the whole project. */
  value: ProgramTest | undefined;
  /** Files with unsaved edits. */
  files: readonly string[];
  onChange: (file: string | null) => void;
}

export function TestScope({ tests, value, files, onChange }: Props) {
  if (!tests.length)
    return (
      <p className="text-xs text-ink-3">
        Every program here runs in the same job, so a test always covers the whole project.
      </p>
    );
  const plan = value && testPlan(value, files);
  return (
    <div className="space-y-1 text-xs">
      <label className="block font-semibold text-ink-2" htmlFor="own-edits-scope">
        What should be tested?
      </label>
      <select
        id="own-edits-scope"
        className="w-full min-w-0 rounded border border-rule-strong bg-surface px-1.5 py-1 text-ink hover:border-ink-2 focus-visible:border-accent"
        value={value?.file ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">Whole project</option>
        {tests.map((t) => (
          <option key={t.file} value={t.file}>
            Only {t.name || t.file}
          </option>
        ))}
      </select>
      {plan ? <p className="text-ink-3">{plan.runs}</p> : null}
      {plan?.problem || plan?.outside ? (
        <p className="text-warn">{plan.problem ?? plan.outside}</p>
      ) : null}
    </div>
  );
}
