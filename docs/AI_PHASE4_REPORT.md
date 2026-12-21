# Phase 4 report · 21 December 2026

**Ready for guarded backend integration.** The graph detected both monthly omissions in every historical policy and in the fresh Groq policy. Scope still requires developer review. Keep live numerical repair experimental.

## Architecture and evidence

[Field lineage](FIELD_LINEAGE.md) describes the graph projection, complexity, supported subset and limits. This reuses parser statements, layouts, existing dependency metadata and the same regression and numerical harness. No frontend, execution engine or workspace manager changes.

One actual value path starts with SLAB-RATE, goes through WS-SLAB-TAX and LK-TAX-ANN to LK-TDS-MON, returns via the reference group at PAYROLL line 61 and reaches WS-TDS-MON. Line 78 moves it to PAY-TDS-MON. Line 79 independently uses it to compute PAY-NET-MON. The monthly outputs are siblings. The report path crosses the PAYSLIPS binding into PAYRPT, where line 99 adds withholding to the department total. It reaches the detail record and report writer. A shortest path from the two table columns can instead start with the SLAB-LOWER condition at TAXCALC line 41. These are possible dependencies. The graph does not prove execution order or actual amounts.

## Historical replay

[Machine-readable evidence](../evaluations/results/phase4-replay.json) preserves the original proposals, source paths, individual decisions, separately completed criteria and verdicts. The offline test reviewer uses the existing scenario intent as an independent list of legitimate effects. It can accept only discovered additions. It does not infer scope from observed diffs. Production has no such automatic reviewer. Originals and numerical expressions remain unchanged.

| Saved criteria | Accepted additions beyond monthly withholding and net | Additional review | Correct 35% | Wrong 36% | Department mutation |
|---|---|---|---|---|---|
| fresh-criteria-2 | F16-CESS, DEPTRPT.* | Remove PAY-TAXABLE-ANN and correct inclusive threshold | Pass after boundary review | Business failed | Regression failed |
| round2-criteria-1 | None | Reject conditional rebate | Pass | Business failed | Regression failed |
| round2-criteria-2 | PAY-CESS-ANN, F16-CESS | Reject conditional rebate | Pass | Business failed | Regression failed |
| focused-criteria-1 | None | Remove proposed rebate | Pass | Business failed | Regression failed |

Original policies passed full regression 0/4 in Phase 3. Field review alone passed 3/4. For the first policy the original >= included the exact boundary, contrary to “above”. The test reviewer separately changed it to > before validation and recorded the field-only failure. This narrows scope. After explicit test-only review correct candidates passed 4/4, wrong-rate candidates failed numerical checks 4/4, unrelated department mutations failed regression 4/4, and boundary probes passed 20/20. Twelve completed-policy candidate runs plus the field-only check used real GnuCOBOL. A business failure is a non-passing aggregate verdict even if regression passed.

## Generalisation and performance

The payroll reference had eight intended outputs including the report wildcard. Nine suggested, eight relevant, one conservative extra (F16-REBATE-87A), zero missing. The conditional rebate is outside the new high-income scenario. STOCK, METER and GRADES found REORDER, CHARGE and AWARD respectively, with zero extras and zero omissions across three expected relationships. Each fixture contained an unrelated field. No banking repository was present in the checked-out branch.

Single-run elapsed milliseconds, excluding parsing and compilation. Payroll query includes seed selection. Measurements vary with machine load.

| Fixture | Build index | Query |
|---|---:|---:|
| Payroll | 2.318 | 0.637 |
| STOCK | 0.046 | 0.017 |
| METER | 0.031 | 0.012 |
| GRADES | 0.028 | 0.010 |

## Live Groq evaluation

Five fresh calls out of twelve authorized, one attempt per invocation, strict GPT OSS 120B, no cache hits. Separate runs were spaced by full governor windows. The two numerical attempts used the same failed fixture in independent disposable runs. Provider round trips exclude compiler work.

| Call and evidence under evaluations/results | Provider ms | Outcome |
|---|---:|---|
| [Payroll v10](../evaluations/results/phase4-live.json) | 1326 | Model proposed seven outputs, omitted PAY-TDS-MON and PAY-NET-MON, included the rebate. Both omissions suggested. |
| [Repair v10](../evaluations/results/phase4-extended-live-retry.json) | 1954 | Correct target, changed line count. Blocked. |
| [Meter v10](../evaluations/results/phase4-meter-live.json) | 1120 | Used example totals as marginal rates for a flat charge. Failed. |
| [Literal repair v12](../evaluations/results/phase4-extended-live-literal.json) | 720 | Kept the target but chose the wrong literal location. Blocked. |
| [Meter v12](../evaluations/results/phase4-meter-live-repeat.json) | 833 | Clarified conditional_delta versus marginal. Passed synthetic checks for 99, 100 and 150 units. |

The fresh payroll policy needed two accepted additions and one rejected proposal. Test-only review yielded a passing correct implementation, failed numerical mutant and rejected unrelated change. Autonomous complete payroll policy success was 0/1. The independent meter policy passed 1/2 attempts using synthetic records, without compiler verification of this policy.

Live numerical repair passed 0/2. No rejected candidate was run. Phase 3 did not retain candidate text, so equivalence of those earlier responses cannot be established. The new fixture permits a single ordinary numeric initializer at the authorized location, without demanding textual equality or prechecking the expected answer. The rest of the candidate stays fixed. A scripted .3500 equivalent compiled and passed. Other rewrites can still be blocked. After the failed live literal choice, unchanged original initializer lines were excluded from the catalogue. This final guard has scripted and regression coverage only.

## Verification and handoff

356/356 Vitest tests in 28 files, including 327 prior tests. Typecheck, production web build, check:env, demo:verify, 43/43 offline cases, 6/6 scripted rehearsal and 2/2 extended scripted checks passed. Scripted meter and literal-only checks also passed. Results describe small fixtures, with no claim of language-wide coverage.

Sushant should implement graph layout, source navigation, conditional and conservative indicators, omission decisions with reasons, criterion diff and explicit confirmation as specified in [API contracts](API_CONTRACTS.md#phase-4-lineage-and-review). Abhiram should maintain immutable analysis identity, physical origins, USING order, manifest DD bindings, comparable record layouts and stable keys. Keep execution isolated. No new external infrastructure is required. Next validate these assumptions on an unfamiliar imported workspace and exercise user-reviewed literal selection.

## Reproduction

From the repository root with pnpm, tsx and GnuCOBOL configured, run in PowerShell. Phase 4 output labels preserve Phase 2 and Phase 3 evidence.

~~~powershell
pnpm check:env
pnpm typecheck
pnpm test
pnpm build:web
pnpm demo:verify
$env:EVAL_PHASE='4'
pnpm eval:offline
pnpm demo:ai
pnpm eval:lineage
pnpm exec tsx evaluations/extended.ts
pnpm exec tsx evaluations/extended.ts --numerical-only --literal
pnpm exec tsx evaluations/meter-policy.ts
~~~

For separately authorized live runs use the commands below individually. Each sends at most one request. Keep a full rate window between processes and preserve existing results first. The current prompts and literal guard differ from the earlier trials.

~~~powershell
pnpm eval:lineage --live
pnpm exec tsx evaluations/extended.ts --live --numerical-only
pnpm exec tsx evaluations/meter-policy.ts --live
pnpm exec tsx evaluations/extended.ts --live --numerical-only --literal
pnpm exec tsx evaluations/meter-policy.ts --live --repeat
~~~

## Judge explanation

A field lineage graph shows which values feed other values. The model recognized the new rate but missed what happened after the calculation returned to its caller. The graph traces both payroll deductions and reports back to those calculations. Developers decide whether each possible effect belongs in the change. Independent arithmetic catches a wrong rate even when it touches only allowed fields. On a new project the same process starts with parsed statements and the supplied record and job metadata.
