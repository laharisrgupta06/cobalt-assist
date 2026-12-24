/**
 * The end of the business impact review: build the reviewed policy from the developer's decisions, see
 * how it differs from the AI's draft, confirm it (a criteria ID), then ask the AI to implement it within
 * the files the developer allows. Confirming never approves a change; validation still decides.
 */
import { CircleCheck } from "lucide-react";
import { useState } from "react";
import type { MessageContext } from "../../chat/useChat";
import { isLocked, policyDiff, type usePolicyReview } from "../../ide/usePolicyReview";
import { Button } from "../../ui/Button";
import { Section } from "./PolicyFields";

interface Props {
  policy: ReturnType<typeof usePolicyReview>;
  /** Files the review found evidence in: the choices for the AI's scope. */
  files: string[];
  busy: boolean;
  onSend: (text: string, ctx: MessageContext) => void;
}

export function PolicyDecision({ policy, files, busy, onSend }: Props) {
  const [instruction, setInstruction] = useState("Implement the reviewed policy");
  const [scope, setScope] = useState<Set<string>>(new Set());
  const s = policy.state;
  if (!s) return null;
  const diff = s.draft ? policyDiff(s.criteria, s.draft) : null;
  return (
    <>
      <Section title="Reviewed policy">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            disabled={!!s.busy || isLocked(s)}
            title={
              isLocked(s) ? "This policy is confirmed. Send /policy again to change it." : undefined
            }
            onClick={() => void policy.buildDraft()}
          >
            {s.busy === "draft"
              ? "Building…"
              : s.draft
                ? "Rebuild reviewed policy"
                : "Build reviewed policy"}
          </Button>
          {s.error ? (
            <span role="alert" className="text-xs text-hazard">
              {s.error}
            </span>
          ) : null}
        </div>
        {diff ? (
          <div className="mt-2 space-y-1 text-xs">
            {diff.added.map((k) => (
              <p key={k} className="font-mono text-ok">
                + expect change: {k}
              </p>
            ))}
            {diff.removed.map((k) => (
              <p key={k} className="font-mono text-hazard">
                − expect change: {k}
              </p>
            ))}
            {!diff.added.length && !diff.removed.length ? (
              <p className="text-ink-3">Expected changes are the same as the AI&apos;s policy.</p>
            ) : null}
            {diff.assumptions.map((a, i) => (
              <p key={i} className="text-ink-2">
                + assumption: {a}
              </p>
            ))}
            {s.criteriaId ? (
              <p className="flex items-center gap-1 text-ok">
                <CircleCheck size={13} aria-hidden /> Confirmed. Policy{" "}
                <span className="font-mono">{s.criteriaId}</span>
              </p>
            ) : (
              <Button
                size="sm"
                variant="primary"
                disabled={!!s.busy}
                onClick={() => void policy.confirm()}
              >
                {s.busy === "confirm" ? "Confirming…" : "Confirm this policy"}
              </Button>
            )}
          </div>
        ) : null}
      </Section>

      {s.criteriaId ? (
        <Section title="Implement with AI">
          <p className="text-xs text-ink-3">
            Choose the files the AI may change. The proposal will be checked against this confirmed
            policy when validated.
          </p>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
            {files.map((f) => (
              <label key={f} className="flex items-center gap-1 font-mono text-xs">
                <input
                  type="checkbox"
                  checked={scope.has(f)}
                  onChange={() =>
                    setScope((x) => {
                      const n = new Set(x);
                      if (!n.delete(f)) n.add(f);
                      return n;
                    })
                  }
                />
                {f}
              </label>
            ))}
          </div>
          <form
            className="mt-2 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!instruction.trim() || !scope.size) return;
              onSend(`/edit ${instruction.trim()}`, {
                criteriaId: s.criteriaId!,
                scope: [...scope],
              });
            }}
          >
            <input
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              aria-label="Instruction for the AI"
              className="h-7 min-w-0 flex-1 rounded-sm border border-rule-strong bg-surface px-2"
            />
            <Button size="sm" type="submit" disabled={busy || !scope.size || !instruction.trim()}>
              Ask AI for the change
            </Button>
          </form>
        </Section>
      ) : null}
    </>
  );
}
