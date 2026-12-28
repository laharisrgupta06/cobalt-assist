import { useEffect, useRef, useState } from "react";
import { CandidateDiff } from "./CandidateDiff";
import type { IntentSpec } from "@cobalt/core";
import type { Proposal, ValidationResult, StageEvent, LlmMeta } from "@cobalt/server";
import { api, projectMode, post, postSse, request } from "../api/client";
import type { FileEntry } from "../api/types";
import { Button } from "../ui/Button";
import type { Theme } from "../theme/palette";
import { IntentCard } from "./IntentCard";
import { Results, Timeline } from "./Results";
import type { Citation } from "./Markdown";

type Files = Record<string, string>;
type Run = {
  result: ValidationResult;
  proposal?: Proposal;
  reviewable: boolean;
  attempts: { proposalId: string; verdict: string }[];
};
type Draft = { intent: IntentSpec; changes: Files };
type Props = {
  files: FileEntry[];
  theme: Theme;
  onCite: (c: Citation) => void;
  onImpact: () => void;
  onApplied: (changes: Files) => void;
  onMeta: (meta: LlmMeta) => void;
};
const scenario =
  projectMode === "banking"
    ? "Reject savings withdrawals leaving less than ₹1,000. Keep current accounts unchanged."
    : "Budget 2027: add a 35% slab above ₹30 lakh.";

export function Change({ files, theme, onCite, onImpact, onApplied, onMeta }: Props) {
  const [prompt, setPrompt] = useState(scenario);
  const [intent, setIntent] = useState<IntentSpec>();
  const [meta, setMeta] = useState<LlmMeta>();
  const [proposal, setProposal] = useState<Proposal>();
  const [changes, setChanges] = useState<Files>({});
  const [version, setVersion] = useState(0);
  const [diagnostic, setDiagnostic] = useState<{ file: string; line: number }>();
  const [file, setFile] = useState("");
  const [base, setBase] = useState<Files>({});
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [tests, setTests] = useState(false);
  const [events, setEvents] = useState<StageEvent[]>([]);
  const [run, setRun] = useState<Run>();
  const [ack, setAck] = useState(false);
  const [report, setReport] = useState("");
  const [repair, setRepair] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLDivElement>(null);
  const draft = () => request<Draft>("/change/draft");
  const clean = intent && {
    ...intent,
    expectChange: intent.expectChange.map((d) => ({ ...d, fields: d.fields.map((x) => x.trim()) })),
  };
  const body = { request: prompt.trim(), intent: clean };
  function clear() {
    setRun(undefined);
    setEvents([]);
    setAck(false);
    setRepair("");
    setError("");
  }
  function manual() {
    clear();
    setProposal(undefined);
    setSource("Manual edit");
  }
  function page(next: boolean) {
    setTests(next);
    root.current?.scrollTo(0, 0);
  }
  async function task(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  }
  useEffect(() => {
    if (!file || base[file] !== undefined) return;
    void api.file(file, "baseline").then(
      (f) => setBase((b) => ({ ...b, [file]: f.content })),
      (e) => setError(String(e)),
    );
  }, [file, base]);
  function load(next: Files, p?: Proposal) {
    setVersion((v) => v + 1);
    setDiagnostic(undefined);
    setChanges(next);
    setFile(Object.keys(next)[0] ?? "");
    setProposal(p);
    setSource(p ? "AI proposal" : "Prepared developer edit");
    if (p) onMeta(p.meta);
  }
  // Wait for the baseline and the editor to mount before scrolling the review pane.
  const [revealDiff, setRevealDiff] = useState(false);
  function focusDiff() {
    setRevealDiff(true);
  }
  useEffect(() => {
    if (!revealDiff || tests || (file && base[file] === undefined)) return;
    editor.current?.scrollIntoView({ block: "start" });
    setRevealDiff(false);
  }, [revealDiff, tests, file, base]);
  async function generate() {
    const data = await post<{ intent: IntentSpec; issues: string[]; meta: LlmMeta }>(
      "/change/intent",
      { request: prompt },
    );
    manual();
    setIntent(data.intent);
    setMeta(data.meta);
    onMeta(data.meta);
    setError(data.issues.join(" · "));
  }
  async function propose() {
    const checked = await post<{ issues: string[] }>("/change/intent/check", clean);
    if (checked.issues.length) throw Error(checked.issues.join(" · "));
    const p = await post<Proposal>("/change/propose", {
      ...body,
      ...(projectMode === "payroll" && prompt === scenario ? { seeds: ["copybook:TAXSLAB"] } : {}),
    });
    clear();
    load(p.changes, p);
    page(false);
    focusDiff();
  }
  async function validate() {
    clear();
    page(true);
    let finished = false;
    await postSse(
      "/change/validate",
      { ...body, changes, proposalId: proposal?.id },
      {
        onEvent(event, data) {
          if (event === "stage")
            setEvents((prev) => [...prev, (data as { stage: StageEvent }).stage]);
          if (event === "repair") {
            setEvents([]);
            setRepair("Repair · attempt " + (data as { attempt: number }).attempt);
          }
          if (event === "error") throw Error((data as { error: string }).error);
          if (event === "done") {
            finished = true;
            const out = data as Run;
            if (out.proposal) load(out.proposal.changes, out.proposal);
            setRun(out);
          }
        },
      },
    );
    if (!finished) throw Error("Validation stream interrupted. Validate again.");
  }
  const flagged = run?.result.verdict === "needs-review";
  const rejected = proposal?.results.some((x) => x.status === "rejected");
  const canValidate = !!(intent && prompt.trim() && Object.keys(changes).length && !rejected);
  const actions = intent && (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant={flagged || !canValidate ? "primary" : "secondary"}
        disabled={!!busy || !prompt.trim()}
        onClick={() => void task("Proposing", propose)}
      >
        Propose change
      </Button>
      <Button
        variant={run || !canValidate ? "secondary" : "primary"}
        disabled={!!busy || !canValidate}
        onClick={() => void task("Validating", validate)}
      >
        Validate
      </Button>
    </div>
  );
  if (projectMode === "analysis")
    return (
      <p className="p-6">
        An imported project has no reference results, so changes to it cannot be validated here.
        Open it in the main editor to compile it, run it or ask the AI for a suggestion.
      </p>
    );
  return (
    <div ref={root} className="min-h-0 flex-1 overflow-auto bg-paper text-sm">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-ink bg-surface px-3 py-2">
        {!report &&
          ["Draft", "Tests"].map((label, i) => (
            <Button
              key={label}
              variant={tests === !!i ? "primary" : "ghost"}
              aria-pressed={tests === !!i}
              onClick={() => page(!!i)}
            >
              {label}
            </Button>
          ))}
        {!report && !busy && <div className="ml-auto">{actions}</div>}
        <span role="status" className="empty:hidden ml-auto font-mono text-xs">
          {busy ? busy + "…" : report ? "Approved" : ""}
        </span>
        {error && (
          <p className="w-full break-words text-hazard" role="alert">
            {error}
          </p>
        )}
      </div>
      {report ? (
        <section className="space-y-3 p-4">
          <h2 className="font-label text-xl text-ok">Approved · working copy updated</h2>
          <p>Saved Markdown and JSON in .cobalt/evidence. Reset the demo to start over.</p>
          <a
            download={run?.result.runId + ".md"}
            className="text-accent underline"
            href={"data:text/markdown;charset=utf-8," + encodeURIComponent(report)}
          >
            Download evidence
          </a>
          <pre className="whitespace-pre-wrap break-words bg-surface p-3 text-xs">{report}</pre>
        </section>
      ) : (
        <fieldset disabled={!!busy} className="mx-auto min-w-0 max-w-5xl space-y-4 p-4">
          {tests ? (
            <>
              {run ? (
                <details>
                  <summary className="cursor-pointer text-ink-2 hover:text-accent">
                    Validation stages · {new Set(events.map((e) => e.stage)).size} recorded
                  </summary>
                  <Timeline events={events} />
                </details>
              ) : (
                <Timeline events={events} />
              )}
              {repair && <p>{repair} · Review the updated diff in Change.</p>}
              {run ? (
                <>
                  {run.attempts.length > 1 &&
                    run.attempts.map((a, i) => (
                      <p key={a.proposalId}>
                        Attempt {i + 1} · {a.verdict}
                      </p>
                    ))}
                  <Results
                    result={run.result}
                    onDiagnostic={(path, line) => {
                      const f = files.find((x) => x.path === path || x.path.endsWith("/" + path));
                      if (f) {
                        setFile(f.path);
                        setDiagnostic({ file: f.path, line });
                        page(false);
                        focusDiff();
                      }
                    }}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {flagged && (
                      <label className="flex cursor-pointer items-center gap-2 text-hazard">
                        <input
                          type="checkbox"
                          checked={ack}
                          onChange={(e) => setAck(e.target.checked)}
                        />
                        I acknowledge all flagged differences.
                      </label>
                    )}
                    {!run.reviewable && (
                      <p>
                        Approval requires changed files, accepted edits, successful compilation and
                        completed tests.
                      </p>
                    )}
                    <Button
                      variant={flagged && !ack ? "secondary" : "primary"}
                      disabled={!run.reviewable || (flagged && !ack)}
                      onClick={() =>
                        void task("Approving", async () => {
                          const out = await post<{ report: string }>("/change/approve", {
                            runId: run.result.runId,
                            acknowledged: ack,
                          });
                          onApplied(changes);
                          setReport(out.report);
                          page(true);
                        })
                      }
                    >
                      Approve
                    </Button>
                  </div>
                </>
              ) : (
                !busy && (
                  <div className="space-y-3 border border-rule bg-surface p-5">
                    <h2 className="font-label text-xl">No test results yet</h2>
                    <p>
                      {canValidate
                        ? "Select Validate to compile the candidate and compare its outputs."
                        : "Load a draft or prepare a change before running tests."}
                    </p>
                    <Button onClick={() => page(false)}>Back to change</Button>
                  </div>
                )
              )}
            </>
          ) : (
            <>
              <label className="label-caps block">
                Change request
                <textarea
                  className="mt-2 block w-full border border-rule-strong bg-surface p-3 font-sans text-base font-normal normal-case tracking-normal"
                  value={prompt}
                  onChange={(e) => {
                    setPrompt(e.target.value);
                    setIntent(undefined);
                    setMeta(undefined);
                    manual();
                  }}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant={intent ? "secondary" : "primary"}
                  disabled={!prompt.trim()}
                  onClick={() => void task("Drafting intent", generate)}
                >
                  Generate intent
                </Button>
                <Button
                  onClick={() =>
                    void task("Loading draft", async () => {
                      const d = await draft();
                      clear();
                      if (!intent) setIntent(d.intent);
                      load(d.changes);
                      focusDiff();
                    })
                  }
                >
                  Load developer draft
                </Button>
                {!intent && (
                  <Button
                    variant="ghost"
                    onClick={() => setIntent({ description: prompt, scope: [], expectChange: [] })}
                  >
                    Manual intent
                  </Button>
                )}
              </div>
              {meta && (
                <p className="font-mono text-xs">
                  {meta.provider} · {meta.model} · {meta.cached ? "CACHED" : "LIVE"}
                </p>
              )}
              {intent && (
                <>
                  <IntentCard
                    intent={intent}
                    onChange={(i) => {
                      manual();
                      setIntent(i);
                      setMeta(undefined);
                    }}
                  />
                  {projectMode === "payroll" && (
                    <Button onClick={onImpact}>Inspect TAXSLAB impact</Button>
                  )}
                </>
              )}
              <div ref={editor} className="scroll-mt-16 space-y-3">
                {proposal && (
                  <section className="space-y-2 border-l-4 border-accent bg-surface p-3">
                    <p className="font-mono text-xs">
                      {proposal.meta.model} · {proposal.meta.cached ? "CACHED" : "LIVE"}
                    </p>
                    <p>{proposal.rationale}</p>
                    {proposal.citations.map((c, i) => (
                      <Button key={i} size="sm" disabled={!c.valid} onClick={() => onCite(c)}>
                        {c.valid ? "Verified" : "Unconfirmed"} · {c.file}:{c.start}
                      </Button>
                    ))}
                    {proposal.risks.map((risk, i) => (
                      <p key={i}>{risk}</p>
                    ))}
                    {proposal.results.map((x) => (
                      <p
                        key={x.index}
                        className={x.status === "rejected" ? "text-hazard" : "text-ink-2"}
                      >
                        {x.file}:{x.startLine} · {x.status} {x.reason} {x.formatterNotes.join(" ")}
                      </p>
                    ))}
                    <details>
                      <summary>Model attempts</summary>
                      {proposal.meta.attempts.map((x, i) => (
                        <p key={i}>
                          {x.model} · {x.outcome} {x.detail}
                        </p>
                      ))}
                    </details>
                  </section>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  {Object.keys(changes).map((path) => (
                    <Button
                      key={path}
                      size="sm"
                      variant={path === file ? "primary" : "secondary"}
                      onClick={() => setFile(path)}
                    >
                      {path}
                    </Button>
                  ))}
                  <select
                    className="max-w-full border border-rule bg-surface p-1"
                    aria-label="Edit a source file"
                    value=""
                    onChange={(e) => {
                      const f = e.target.value;
                      if (f) setFile(f);
                    }}
                  >
                    <option value="">Edit a source file…</option>
                    {files
                      .filter((f) => f.kind !== "other")
                      .map((f) => (
                        <option key={f.path}>{f.path}</option>
                      ))}
                  </select>
                </div>
                {file && base[file] !== undefined && (
                  <>
                    <p>{source || "Manual edit"} · Baseline → editable candidate</p>
                    <CandidateDiff
                      key={file + "-" + version}
                      theme={theme}
                      readOnly={!!busy}
                      line={diagnostic?.file === file ? diagnostic.line : undefined}
                      original={base[file]!}
                      modified={changes[file] ?? base[file]!}
                      onEdit={(text) => {
                        manual();
                        setChanges((old) => ({ ...old, [file]: text }));
                      }}
                    />
                  </>
                )}
              </div>
            </>
          )}
        </fieldset>
      )}
    </div>
  );
}
