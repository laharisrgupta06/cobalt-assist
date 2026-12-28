/**
 * Compile the saved code on its own, in the isolated runner: which programs built, and the compiler's real
 * output in the panel. Unsaved edits are not part of it.
 */
import { Hammer } from "lucide-react";
import type { CompileResult } from "../../api/v1";
import type { Runner } from "../../ide/useRunner";
import { Button } from "../../ui/Button";

interface Props {
  runner: Runner;
  unsaved: number;
  /** An import: every program is tried, and those that cannot run get a syntax check. */
  imported: boolean;
  onOutput: (asked?: boolean) => void;
}

function outcome(ok: boolean, results: CompileResult[], imported: boolean) {
  const built = results.filter((b) => b.ok && !b.syntaxOnly).length;
  if (!ok) return `Compilation failed (${built} built${imported ? "" : " before it stopped"})`;
  const checked = results.reduce((n, b) => n + (b.syntaxOnly?.length ?? 0), 0);
  const programs = (n: number) => `${n} program${n === 1 ? "" : "s"}`;
  if (checked && !built) return `Checked ${programs(checked)}: no errors`;
  if (checked) return `Compiled ${programs(built)}, and ${checked} more had no errors`;
  return built === 1 ? "Compiled the 1 program" : `Compiled all ${built} programs`;
}

export function SavedCompileView({ runner: r, unsaved, imported, onOutput }: Props) {
  const c = r.compile;
  return (
    <section
      aria-label="Compile saved code"
      className="space-y-2 border-t border-rule px-3 py-3 text-sm"
    >
      <h3 className="font-semibold text-ink">Compile saved code</h3>
      <p className="text-xs text-ink-3">
        Compiles every program in the saved revision, without running any of them.
      </p>
      <Button
        size="sm"
        icon={Hammer}
        loading={c?.status === "running"}
        disabled={unsaved > 0}
        onClick={() => void r.compileSaved().then((ok) => ok && onOutput())}
      >
        {c && c.status !== "running" ? "Compile again" : "Compile"}
      </Button>
      {unsaved ? (
        <p className="text-xs text-warn">Save or discard your unsaved edits first.</p>
      ) : null}
      {c?.status === "done" ? (
        <p role="status" className="flex flex-wrap gap-2 text-xs">
          <span className={c.ok ? "text-ok" : "text-hazard"}>
            {outcome(!!c.ok, c.results ?? [], imported)}
          </span>
          <button
            type="button"
            className="text-accent hover:underline"
            onClick={() => onOutput(true)}
          >
            Show compiler output
          </button>
          {c.ok ? null : (
            <span className="basis-full text-ink-2">
              To have the AI repair it, send <code className="font-mono">/fix</code> in the
              assistant.
            </span>
          )}
        </p>
      ) : c?.error ? (
        <p role="alert" className="text-xs text-hazard">
          {c.error}
        </p>
      ) : null}
    </section>
  );
}
