/**
 * Compile the saved code on its own, in the isolated runner: which programs built, and the compiler's real
 * output in the panel. Unsaved edits are not part of it.
 */
import { Hammer } from "lucide-react";
import type { Runner } from "../../ide/useRunner";
import { Button } from "../../ui/Button";

interface Props {
  runner: Runner;
  unsaved: number;
  onOutput: (asked?: boolean) => void;
}

export function SavedCompileView({ runner: r, unsaved, onOutput }: Props) {
  const c = r.compile;
  const built = c?.results?.filter((b) => b.ok && !b.syntaxOnly).length ?? 0;
  const checked = c?.results?.reduce((n, b) => n + (b.syntaxOnly?.length ?? 0), 0) ?? 0;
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
            {!c.ok
              ? `Compilation failed (${built} built)`
              : `Compiled ${built} program${built === 1 ? "" : "s"}`}
            {c.ok && checked ? `, and ${checked} more had no errors` : ""}
          </span>
          <button
            type="button"
            className="text-accent hover:underline"
            onClick={() => onOutput(true)}
          >
            Show compiler output
          </button>
        </p>
      ) : c?.error ? (
        <p role="alert" className="text-xs text-hazard">
          {c.error}
        </p>
      ) : null}
    </section>
  );
}
