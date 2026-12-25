/**
 * The compiler's real output, verbatim: both sides of a validation run, or the saved revision compiled on
 * its own.
 */
import type { CompileResult, ValidationResult } from "../../api/v1";
import type { SavedCompile } from "../../ide/useRunner";

type Open = (file: string, line?: number) => void;

const ms = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`);

export function Log({ text }: { text: string }) {
  return text.trim() ? (
    <pre className="max-h-64 overflow-auto bg-sunken px-2 py-1 font-mono text-xs whitespace-pre-wrap text-ink">
      {text}
    </pre>
  ) : (
    <p className="px-2 text-xs text-ink-3">(empty)</p>
  );
}

/** One set of builds: each program's result, command, diagnostics and verbatim compiler output. */
function Builds({
  label,
  builds,
  onOpen,
}: {
  label: string;
  builds: CompileResult[];
  onOpen: Open;
}) {
  return (
    <section>
      <h4 className="text-xs font-semibold text-ink-2">
        {label} build ·{" "}
        {builds.length
          ? `${builds.filter((b) => b.ok).length}/${builds.length} compiled`
          : "not run"}
      </h4>
      {builds.map((b) => (
        <details key={b.executable} open={!b.ok} className="mt-1">
          <summary className={`cursor-pointer text-xs ${b.ok ? "text-ok" : "text-hazard"}`}>
            {b.executable} · {b.ok ? "ok" : `failed (exit ${b.exitCode ?? "none"})`} ·{" "}
            {ms(b.durationMs)}
            {b.timedOut ? " · timed out" : ""}
          </summary>
          <p className="mt-1 font-mono text-[11px] break-all text-ink-3">{b.command.join(" ")}</p>
          {b.diagnostics.map((d, i) => (
            <button
              key={i}
              type="button"
              disabled={!d.file || !d.line}
              onClick={() => d.file && onOpen(d.file, d.line)}
              className="block w-full px-1 text-left font-mono text-xs hover:bg-accent-tint"
            >
              <span className={d.severity === "error" ? "text-hazard" : "text-warn"}>
                {d.severity}
              </span>{" "}
              {d.file}:{d.line} {d.message}
            </button>
          ))}
          <Log text={[b.stdout, b.stderr].filter(Boolean).join("\n")} />
        </details>
      ))}
    </section>
  );
}

/** The compiler's output for the saved revision, compiled on its own. */
export function SavedCompileOutput({ c, onOpen }: { c: SavedCompile; onOpen: Open }) {
  return (
    <>
      <p className="border-b border-rule px-3 py-1.5 text-xs text-ink-3">
        Saved code, compiled on its own · started {new Date(c.startedAt).toLocaleString()}
      </p>
      <div className="p-3 text-sm">
        {c.results ? (
          <Builds label="Saved" builds={c.results} onOpen={onOpen} />
        ) : (
          <p className="text-ink-3">
            {c.status === "running" ? "Compiling on the server…" : (c.error ?? "No result.")}
          </p>
        )}
      </div>
    </>
  );
}

export function CompilerOutput({ r, onOpen }: { r: ValidationResult; onOpen: Open }) {
  const sides = [
    ["Original", r.compile.baseline],
    ["Changed", r.compile.candidate],
  ] as const;
  return (
    <div className="space-y-3 p-3 text-sm">
      <p className="text-xs text-ink-3">{r.cobcVersion}</p>
      {sides.map(([label, builds]) => (
        <Builds key={label} label={label} builds={builds} onOpen={onOpen} />
      ))}
    </div>
  );
}
