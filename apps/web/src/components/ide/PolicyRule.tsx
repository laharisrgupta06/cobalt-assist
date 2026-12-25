/**
 * One business rule for review: what the server will check in plain words, a worked example, and the exact
 * rule on demand. The AI's own description is shown separately and labelled, because it can differ.
 */
import { ruleText, type Rule } from "../../ide/ruleText";

export function PolicyRule({ rule: r }: { rule: Rule }) {
  const t = ruleText(r);
  const exact = `${r.dataset}.${r.field} ${r.mode} ${r.op} [${r.expression.join(" ")}] scale ${r.scale} ± ${r.tolerance}`;
  return (
    <div className="space-y-0.5 text-xs">
      {t ? (
        <>
          <p className="text-sm text-ink">
            <span className="font-mono text-xs text-ink-3">{r.id}</span> {t.sentence}
          </p>
          {t.example ? <p className="text-ink-2">Worked out from the rule: {t.example}</p> : null}
          {t.caution ? <p className="text-warn">{t.caution}</p> : null}
        </>
      ) : (
        <p className="text-warn">
          <span className="font-mono">{r.id}</span> This rule could not be put into words. Read the
          exact rule: <span className="font-mono break-all">{exact}</span>
        </p>
      )}
      <p className="text-ink-3">The AI described it as: {r.description}</p>
      {t ? (
        <details className="text-ink-3">
          <summary className="cursor-pointer">Exact rule</summary>
          <span className="font-mono break-all">{exact}</span>
        </details>
      ) : null}
    </div>
  );
}
