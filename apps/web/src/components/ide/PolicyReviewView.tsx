/**
 * Business impact review (editor tab). The AI drafted a change policy; the deterministic lineage engine
 * traced which outputs can depend on it. The developer decides on each suggested field, reviews the
 * resulting draft, confirms it (a criteria ID), and only then asks the AI to implement it. Lineage output
 * never authorizes a change; analysis is flow-insensitive and incomplete (analysisComplete is false).
 */
import { Scale } from "lucide-react";
import { useState } from "react";
import type { MessageContext } from "../../chat/useChat";
import { isLocked, type usePolicyReview } from "../../ide/usePolicyReview";
import type { Theme } from "../../theme/palette";
import { Button } from "../../ui/Button";
import { Spinner } from "../../ui/Feedback";
import { FieldLineageView } from "./FieldLineageView";
import { PolicyDecision } from "./PolicyDecision";
import { PolicyFields, Section, SourceTag } from "./PolicyFields";

interface Props {
  policy: ReturnType<typeof usePolicyReview>;
  /** Project source files, to choose where tracing starts. */
  files: string[];
  theme: Theme;
  busy: boolean;
  onOpen: (file: string, line: number) => void;
  onSend: (text: string, ctx: MessageContext) => void;
}

export function PolicyReviewView({
  policy,
  files: projectFiles,
  theme,
  busy,
  onOpen,
  onSend,
}: Props) {
  const s = policy.state;
  const [traceFile, setTraceFile] = useState("");
  if (!s)
    return (
      <div className="p-6 text-sm text-ink-3">
        <p>No business policy is under review.</p>
        <p className="mt-1 text-xs">
          Ask the assistant with <span className="font-mono">/policy</span> followed by the business
          change, then choose “Review business impact” on the policy it drafts. A saved review opens
          again from its conversation.
        </p>
      </div>
    );
  const { criteria: c, review: r, reach } = s;
  const scoped = "scope" in c.intent ? c.intent.scope : [];
  const files = [
    ...new Set([
      ...r.dependencyEvidence.flatMap((e) => e.evidence.map((x) => x.origin.file)),
      ...(reach?.nodes.map((n) => n.origin.file) ?? []),
    ]),
  ].sort();
  const insp = s.inspect;

  return (
    <div className="h-full overflow-auto bg-surface text-sm">
      <header className="flex flex-wrap items-center gap-2 px-4 py-3">
        <Scale size={16} strokeWidth={1.75} aria-hidden className="text-accent" />
        <h2 className="font-semibold text-ink">Business impact review</h2>
        <span className="ml-auto flex flex-wrap gap-1">
          <SourceTag kind="ai" /> <SourceTag kind="analysis" /> <SourceTag kind="you" />
        </span>
        <p className="w-full text-ink-2">{c.intent.description}</p>
      </header>

      <Section title="Policy drafted by the AI (review before use)">
        {scoped.length ? (
          <p className="text-xs text-ink-2">
            Applies to:{" "}
            <span className="font-mono">
              {scoped.map((x) => `${x.dataset}.${x.field} ${x.op} ${x.value}`).join(" and ")}
            </span>
          </p>
        ) : null}
        <ul className="mt-1 space-y-0.5 text-xs">
          {c.rules.map((x) => (
            <li key={x.id}>
              <span className="font-mono text-ink">{x.id}</span> {x.description} ·{" "}
              <span className="font-mono">
                {x.dataset}.{x.field} {x.mode} {x.op} [{x.expression.join(" ")}] scale {x.scale} ±{" "}
                {x.tolerance}
              </span>
            </li>
          ))}
        </ul>
        {c.examples.length ? (
          <p className="mt-1 text-xs text-ink-3">Examples: {c.examples.join("; ")}</p>
        ) : null}
      </Section>

      <Section title="Reach (analysis of parsed statements, not proof of execution)">
        {!r.roots.length ? (
          <p className="text-xs text-warn">
            The analysis had no starting fields: the request named no fields and no files were in
            scope, so nothing could be traced and no omissions could be found. Choose a file the
            change starts in.
          </p>
        ) : reach ? (
          <p className="text-xs text-ink-2">
            {s.tracedFrom ? (
              <>
                Traced from <span className="font-mono">{s.tracedFrom}</span> (your choice) ·{" "}
              </>
            ) : null}
            Programs: <span className="font-mono">{reach.programs.join(", ") || "none"}</span> ·
            Datasets: <span className="font-mono">{reach.datasets.join(", ") || "none"}</span> ·{" "}
            {reach.nodes.length} fields, {reach.edges.length} dependencies from {r.roots.length}{" "}
            root field{r.roots.length === 1 ? "" : "s"}
          </p>
        ) : s.error ? null : (
          <p className="flex items-center gap-1.5 text-xs text-ink-3">
            <Spinner /> Tracing lineage…
          </p>
        )}
        <form
          className="mt-1.5 flex flex-wrap items-center gap-2 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            if (traceFile) void policy.traceFrom(traceFile);
          }}
        >
          <label htmlFor="trace-file" className="text-ink-3">
            Trace from file
          </label>
          <select
            id="trace-file"
            value={traceFile}
            onChange={(e) => setTraceFile(e.target.value)}
            className="h-6 rounded-sm border border-rule-strong bg-surface px-1 font-mono"
          >
            <option value="">Choose a file…</option>
            {projectFiles
              .filter((f) => /\.(cbl|cob|cpy)$/i.test(f))
              .map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
          </select>
          <Button size="sm" type="submit" disabled={!traceFile || !!s.busy}>
            {s.busy === "trace" ? "Tracing…" : "Trace (no AI)"}
          </Button>
        </form>
        <p className="mt-1 text-[11px] text-ink-3">
          Flow-insensitive: a path means a value can flow, not that it does for every record. The
          analysis is never complete; validation is the final check.
        </p>
      </Section>

      <Section
        title={`Output fields (${r.proposedFields.length} proposed by AI, ${r.potentiallyMissingFields.length} more found by analysis)`}
      >
        <PolicyFields
          review={r}
          decisions={s.decisions}
          onDecide={policy.decide}
          locked={isLocked(s)}
          onInspect={(k, id) => void policy.inspect(k, id)}
          inspecting={insp?.id ?? null}
          onOpen={onOpen}
        />
        <details className="mt-2 text-xs">
          <summary className="cursor-pointer text-ink-3">
            {r.protectedByDefault.length} other output fields stay protected (must not change)
          </summary>
          <p className="mt-1 font-mono break-words text-ink-2">{r.protectedByDefault.join(", ")}</p>
        </details>
      </Section>

      {insp ? (
        <Section title={`Lineage of ${insp.key}: where its value comes from and goes`}>
          {insp.error ? (
            <p className="text-xs text-hazard">{insp.error}</p>
          ) : insp.upstream && insp.downstream ? (
            <FieldLineageView
              upstream={insp.upstream}
              downstream={insp.downstream}
              focus={insp.id}
              theme={theme}
              onOpen={onOpen}
            />
          ) : (
            <p className="flex items-center gap-1.5 text-xs text-ink-3">
              <Spinner /> Tracing upstream and downstream…
            </p>
          )}
        </Section>
      ) : null}

      <Section title={`Unresolved or uncertain dependencies (${r.unresolvedDependencies.length})`}>
        {r.unresolvedDependencies.length ? (
          <ul className="space-y-0.5 text-xs">
            {r.unresolvedDependencies.map((u, i) => (
              <li key={i} className="text-warn">
                {u.origin ? (
                  <button
                    type="button"
                    className="mr-1 font-mono text-accent hover:underline"
                    onClick={() => onOpen(u.origin!.file, u.origin!.line)}
                  >
                    {u.origin.file.split("/").pop()}:{u.origin.line}
                  </button>
                ) : null}
                {u.message}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-ink-3">None reported.</p>
        )}
      </Section>

      <PolicyDecision policy={policy} files={files} busy={busy} onSend={onSend} />
    </div>
  );
}
