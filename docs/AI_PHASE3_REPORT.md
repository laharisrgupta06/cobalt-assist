# Phase 3 reliability report · 21 December 2026

The complete fresh round passed five of six original workflows, three on the first attempt. This meets the eventual target and misses the four-first-attempt target. Live loop repair worked twice. Full business-policy generation and numerical repair remain unsafe to rely on for a demo. Use the labelled scripted numerical demonstration.

## Comparable evidence

[Phase 2](AI_EVALUATION_REPORT.md) is unchanged. Phase 3 data is under [evaluations/results](../evaluations/results). Columns correspond to live.json, phase3-live-fresh.json, phase3-live-round2.json and phase3-live-focused.json. Last column combines phase3-extended-live.json and its -retry file. Round two was interrupted after four distinct workflows. No assumptions about the missing follow-up or arithmetic results. Focused runs are diagnostic and do not replace earlier failures.

| Measure | Phase 2 | Fresh v7 | Round 2 v8 | Focused v9 | Extended v8/v9 |
|---|---:|---:|---:|---:|---:|
| Recorded uncached provider calls | 12 | 9 | 6 | 2 | 3 |
| First attempt by observed task | 1/6 | 3/6 | 2/4 | 1/2 | 1/2 |
| Eventual by observed task | 3/6 | 5/6 | 2/4 | 1/2 | 1/2 |
| Structured response accepted locally | 1/8 | 5/6 | 3/5 | 2/2 | 3/3 |
| Provider errors | 5/12 | 1/9 | 2/6 | 0/2 | 0/3 |
| Text with parsed citations | 2/4 | 3/3 | 1/1 | — | — |
| Parsed citations valid | 8/8 | 16/16 | 1/1 | — | — |
| Compiled checks | 1/1 | 4/4 | 3/3 | 2/2 | 1/1 |
| Behaviour passed | 1/1 | 3/4 | 1/3 | 1/2 | 1/1 |
| Full assertion workflow by call | 0/3 | 0/2 | 0/2 | 0/1 | — |
| Loop regression repair | 0/2 | 1/1 | 1/1 | — | — |
| Live numerical repair | — | — | — | — | 0/2 |
| Mean / median elapsed ms per recorded call | 15447 / 2784 | 7224 / 2451 | 1709 / 1116 | 7943 / 7943 | 4512 / 6244 |
| Mean governor ms per call | unknown | 5349 | 0 | 0 | 0 |
| Mean provider round trip ms per call | unknown | 997 | 770 | 1364 | 1431 |

A dash indicates no observation. Compilation and behavioural denominators include only attempts reaching execution. The paired correct/mutant test counts once. Local acceptance means validated structure and proposal or criteria construction. A separate transformation allowlist precedes execution. The first fresh bound edit failed that check. The first explanation cited a valid range in the wrong file. Range validity cannot establish the truth of an explanation. Follow-up and arithmetic each passed once. Small samples, changed order, concurrent compiler tests and different model availability preclude statistical claims.

**Budget**. One attempt per respond invocation, SDK retries zero, per-call trace checked. 15 saved before resuming plus five new, 20 recorded calls, no cache hits. Round two had a ten-call cap and no final restoration marker. Up to four further calls cannot be ruled out without provider accounting. Charge all 24 slots and stop. No live request count inferred from elapsed time.

## Failure analysis

* Groq returned HTTP 400 invalid_request_error with json_validate_failed on Qwen for the first policy and both round-two refactors. These are provider generation/validation failures. No evidence identifies a specific bad parameter or establishes why all five historical errors occurred. Raw failed generations are deliberately discarded. Strict mode now avoids this model when GPT OSS is configured unless explicitly preferred. Focused GPT OSS 120B refactor passed. Qwen strict reliability remains unresolved.
* Every generated criterion used the right 0.35 minus 0.30 marginal delta on positive excess above 3000000. All 20/20 probe checks passed across four policies. Correct tax accepted 4/4, 36% rejected 4/4, full regression passed 0/4. Each proposal was checked only for test use. The first used inclusive scope and included unchanged taxable income. Its illustrative totals were unreliable. Round two used strict greater-than but omitted indirect fields. The focused policy also over-included the rebate.
* [Offline replay](../evaluations/results/phase3-scope-replay.json) executed the correct candidate against each saved criterion unchanged. All missed PAY-TDS-MON and PAY-NET-MON. TAXCALC derives monthly withholding from annual tax and cess. PAYROLL moves the returned amount and subtracts it from gross pay. Some policies also omitted cess or report fields. Providing bounded MOVE and COMPUTE evidence did not solve cross-program propagation. Prioritize deterministic CALL group and field lineage, flag omitted dependents for review and never automatically widen approved scope.
* Both numerical attempts started with a compiled failing 36% candidate and immutable test criteria. Both returned structured proposals outside the exact reviewed transformation. The retry changed only TAXSLAB.cpy line 20's target. Neither revised candidate ran. The precise token mismatch was not persisted. A follow-up should retain safe mismatch classifications and support single-literal changes within prior replacements. STOCK replaced its literal with LIMIT-VALUE and passed compilation and output 001 once. No live claims for METER or GRADES.

## Latency and implementation

Across 20 recorded requests, mean/median harness time was 5234/2174 ms including local checks. Mean assistant time was 3449 ms, governor 2407 ms and provider round trip 1031 ms. Average retrieval 3.91 ms, prompt 0.16 ms, schema 0.51 ms, parse 0.07 ms and validation 4.58 ms. Streaming first token averaged 561 ms and subsequent generation 592 ms across four streams. These overlap provider duration. No separate server queue, recorded 429 waits or internal retries. Harness retries are separate rows. Non-streaming generation and provider-internal compute cannot be separated. Use timings.provider for failures, as the older providerMs fallback can include local work.

Fresh follow-up took 47174 ms including 46011 ms waiting and 1158 ms provider time. A full 60-second reservation window explains the pattern seen in Phase 2, whose timings cannot retrospectively prove attribution. Usage settlement, smaller single-line budgets, cancellation, cumulative wait cap and replanning on wake preserve rate protection. Long capacity waits remain possible. Impact routing and retrieval took 2 ms in one offline trace. Successful explanations took 1879 and 594 ms, focused bound 1139 ms of assistant time, focused policy 1629 ms but failed scope. These are observations, not guarantees.

Groq defaults to strict schemas, GPT OSS low reasoning with include_reasoning false, Qwen hidden reasoning. See [structured outputs](https://console.groq.com/docs/structured-outputs) and [reasoning](https://console.groq.com/docs/reasoning). Schema audit checks required fields, closed objects, nesting, unions and keyword limits. AI_JSON_MODE=json_object opts into JSON with local validators. This fallback was tested offline only. AI_MODEL_EXPLAIN, AI_MODEL_QUESTION, AI_MODEL_EDIT, AI_MODEL_REFACTOR, AI_MODEL_ASSERTIONS and AI_MODEL_REPAIR select preferences from configured models. AI_DEADLINE_MS defaults to 95000. Set these in the server process environment. Failed requests record sanitized metadata in evaluation traces. There is no raw prompt logging requirement.

## Verification and handoff

Restored the v1 router mount dropped by the merge. Added target IDs, source hashes, range checks, field catalogue compilation, clarification and scope expansion, prior edit retention in targeted repairs, snippet resolution and wait events. Existing new-file and non-target paths retain anchored validation. [Sushant integration](API_CONTRACTS.md#phase-3-additions-for-sushant) is additive. Abhiram should retain immutable snapshots, decoded output layouts, comparable keys and per-field regression evidence. No workspace or execution changes required here.

327/327 Vitest tests across 27 files including the prior 301. Typecheck, build:web, check:env and demo:verify passed with GnuCOBOL 3.2.0. Offline 31 deterministic and 12 scripted passed, rehearsal 6/6 scripted, extended 2/2 scripted. These include actual compiler runs. No frontend integration, live JSON fallback, sustained load or multi-workspace verification claimed.

From the repository root in PowerShell with pnpm and cobc configured, run the following offline checks. The replay reads the saved live criteria without provider access.

~~~powershell
pnpm typecheck
pnpm test
pnpm build:web
pnpm check:env
pnpm demo:verify
$env:EVAL_PHASE='3'
pnpm eval:offline
pnpm demo:ai
pnpm exec tsx evaluations/extended.ts
pnpm exec tsx evaluations/replay-scope.ts
~~~

Historical live commands for audit only. Do not rerun under this authorization. New runs require new budget and a separate output location to preserve results. The current prompt is v9, so v7 and v8 results are historical.

~~~powershell
$env:EVAL_PHASE='3'
$env:EVAL_BUDGET='12'
pnpm eval:live
$env:EVAL_ROUND='2'
$env:EVAL_BUDGET='10'
pnpm eval:live
pnpm exec tsx evaluations/extended.ts --live
$env:EVAL_ROUND='3'
$env:EVAL_BUDGET='2'
pnpm eval:live
pnpm exec tsx evaluations/extended.ts --live --numerical-only
~~~
