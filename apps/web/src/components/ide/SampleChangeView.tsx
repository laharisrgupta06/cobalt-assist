/**
 * The reviewed sample change in the Tests view: what it changes, Validate (real cobc and job runs), the
 * verdict, and Approve. Flagged differences must be acknowledged before approval, and approving saves a new
 * revision. Labelled as hand-written throughout: it is not an AI proposal.
 */
import { Download, FlaskConical, RefreshCw, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { download } from "../../ide/evidence";
import { hunksFor, lineStats, previewLines } from "../../ide/proposals";
import type { SampleChange, SampleDraft } from "../../ide/useSampleChange";
import { Button } from "../../ui/Button";
import { Spinner } from "../../ui/Feedback";
import { RanInBadge, VerdictBadge } from "./VerdictBadge";

interface Props {
  sample: SampleChange;
  /** The bundled sample applies to this project and the server may run it. */
  enabled: boolean;
  /** Why it cannot run right now (unsaved or saved edits), if so. */
  block: string | null;
  onOpen: (file: string, line?: number) => void;
  /** Show the run in the bottom panel. */
  onResults: () => void;
}

export function SampleChangeView({ sample: s, enabled, block, onOpen, onResults }: Props) {
  const [ack, setAck] = useState(false);
  const run = s.run;
  const flagged = run?.status === "done" && run.result?.verdict === "needs-review";
  if (!enabled) return null;
  return (
    <section
      aria-label="Reviewed sample change"
      className="space-y-2 border-t border-rule px-3 py-3 text-sm"
    >
      <h3 className="font-semibold text-ink">Reviewed sample change</h3>
      <p className="text-xs text-ink-3">
        Written by hand and bundled with the project. It is not an AI proposal.
      </p>
      {!s.draft ? (
        <Button size="sm" loading={s.busy === "loading"} onClick={() => void s.load()}>
          Load sample change
        </Button>
      ) : (
        <>
          <p className="text-ink-2">{s.draft.intent.description}</p>
          <ul className="space-y-2">
            {Object.keys(s.draft.changes).map((f) => (
              <SampleFile key={f} draft={s.draft!} file={f} onOpen={onOpen} />
            ))}
          </ul>
          {s.report === null ? (
            <Button
              size="sm"
              variant={run?.status === "done" ? "secondary" : "primary"}
              icon={FlaskConical}
              loading={run?.status === "running"}
              disabled={!!block || s.busy !== null}
              onClick={() => {
                setAck(false);
                void s.validate().then((ok) => ok && onResults());
              }}
            >
              {run && run.status !== "running" ? "Validate again" : "Validate sample"}
            </Button>
          ) : null}
          {block && s.report === null ? <p className="text-xs text-warn">{block}</p> : null}
        </>
      )}
      {run?.status === "running" ? (
        <p role="status" className="flex items-center gap-1.5 text-xs text-ink-3">
          <Spinner /> {run.progress?.at(-1)?.stage ?? "Starting"}…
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
      {run && (run.status === "error" || run.status === "refused") ? (
        <p role="alert" className="text-xs text-hazard">
          {run.error}
        </p>
      ) : null}
      {s.report !== null ? (
        <div role="status" className="space-y-2 text-xs">
          <p className="text-ok">Approved. The change is saved as a new revision.</p>
          <p className="text-ink-3">Reload to work on it. Changes, Restore original undoes it.</p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="primary"
              icon={RefreshCw}
              onClick={() => window.location.reload()}
            >
              Reload workspace
            </Button>
            <Button
              size="sm"
              icon={Download}
              onClick={() =>
                download(`approval-${run?.result?.runId ?? "run"}.md`, s.report!, "text/markdown")
              }
            >
              Approval report
            </Button>
          </div>
        </div>
      ) : run?.status === "done" ? (
        s.reviewable ? (
          <div className="space-y-2 text-xs">
            {flagged ? (
              <label className="flex items-start gap-2 text-ink">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={ack}
                  onChange={(e) => setAck(e.target.checked)}
                />
                I have reviewed the unexpected and missing changes in the results.
              </label>
            ) : null}
            <Button
              size="sm"
              variant="primary"
              icon={ShieldCheck}
              loading={s.busy === "approving"}
              disabled={flagged && !ack}
              onClick={() => void s.approve(ack)}
            >
              Approve and save
            </Button>
          </div>
        ) : (
          <p className="text-xs text-ink-3">
            This run cannot be approved: approval needs a successful compile and completed tests.
          </p>
        )
      ) : null}
      {s.error ? (
        <p role="alert" className="text-xs text-hazard">
          {s.error}
        </p>
      ) : null}
    </section>
  );
}

function SampleFile({
  draft,
  file,
  onOpen,
}: {
  draft: SampleDraft;
  file: string;
  onOpen: Props["onOpen"];
}) {
  const stats = lineStats(hunksFor(draft, file));
  const { lines, more } = previewLines(draft, file, 10);
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(file, lines[0]?.line)}
        className="font-mono text-xs text-accent hover:underline"
      >
        {file}
      </button>{" "}
      <span className="font-mono text-xs">
        <span className="text-ok">+{stats.added}</span>{" "}
        <span className="text-hazard">−{stats.removed}</span>
      </span>
      <pre className="mt-1 overflow-x-auto bg-surface px-2 py-1 font-mono text-[11px] leading-4">
        {lines.map((l, i) => (
          <div key={i} className={l.kind === "add" ? "text-ok" : "text-hazard"}>
            {l.kind === "add" ? "+" : "−"} {l.text.replace(/^ {6}/, "")}
          </div>
        ))}
        {more ? <div className="text-ink-3">{more} more changed lines</div> : null}
      </pre>
    </li>
  );
}
