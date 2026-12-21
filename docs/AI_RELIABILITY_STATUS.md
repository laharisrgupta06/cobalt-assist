# Phase 2 reliability checklist

Started at 675d2a6 on feat/ai-intelligence with a clean tree. Phase 1 had 293 passing tests, real GnuCOBOL jobs and a rate mutation, scripted repair and conversation tests, plus isolated Groq explanation and edit smoke checks. No active sample-specific identifiers were found in generic AI or retrieval logic. One source comment uses a sample path.

## Completed

- [x] Audit of ownership, routes, guard, prompts, classifier, evidence, schema handling and previous verification.
- [x] evaluations/run.ts, offline.ts, fixtures, types and report. Each attempt has a task ID, checks, timing, mode and operation. Optional fields record available usage, model, citation, compilation, behaviour or failure. No credentials or raw conversation logs are stored in evaluation results.
- [x] 43 offline tasks passed. Twelve scripted cases and 31 deterministic cases. STOCK, METER and GRADES use separate manifests, copybook limits, PIC layouts and logic. Sixteen synthetic edit cases compiled and matched expected stdout. Initial paragraph generation incorrectly left a second STOP RUN inside the performed paragraph. Corrected the fixture range and re-executed. Trace now routes to impact.
- [x] Twelve fresh Groq requests on bundled payroll. See [report](AI_EVALUATION_REPORT.md) and [attempt records](../evaluations/results/live.json). All failed provider requests were retained. No cached responses. The first 11 calls shared one governor. After waiting beyond its window the final request retried only the rule task with smaller context. The combined run exited nonzero as expected.
- [x] Parser accepts one fenced JSON document. Ordinary unquoted COBOL anchors tolerate indentation drift only at the specified range. CRLF is normalized. Comments, literal changes, overlap, relocation and expanded scope remain guarded. Prompts use bounded selection context and typed schemas. Invalid structured results can surface as 422 invalid_output.
- [x] Verification metadata and local readiness. No frontend changes. Existing fallback, cache partitioning, abort signal and provider timeout retained. Offline demo writes compact evidence and checks restoration.
- [x] Final checks passed. 301 Vitest cases in 26 files with zero skips, typecheck, build:web, check:env, demo:verify, eval:offline, demo:ai and eval:report. The original SSR and bundle warnings remain non-blocking.

## Findings and outstanding checks

| Workflow | Evidence and next step |
|---|---|
| Explanation and follow-up | Both needed a retry. Eight parsed references passed, two attempts had no parsed references. Raw answers were not retained, so missing citations cannot be distinguished from unsupported formatting. Alternate line labels and brackets have regression tests. |
| Editing | The arithmetic change compiled and preserved the observed results. Both selected bound attempts returned provider bad_request. Five of eight structured calls had this provider outcome across workflows. The SDK maps 400 and 422 together. The exact cause was not established. Keep a sanitized rejection category in future provider investigations. |
| Assertions | Neither of the first two calls delivered a usable response. The final attempt referenced internal TAX-SLAB.SLAB-LOWER. Local checks rejected it. No live criteria were activated or numerically scored. The separately reviewed test oracle passed five probes and caught the compiled mutant. |
| Repair | Both requests received real evidence from a compiling regression. One expanded the selected range and was rejected locally. The other got bad_request. No live repair reached compilation. Scripted repair passed against real execution. |
| Generalisation | Three independent examples passed offline. Text and preservation intent responses were scripted. No live synthetic or full banking repository result is implied. |

- [ ] Re-evaluate the final prompt and schema with a separately budgeted future run. Output dataset and field enums, selected line bounds, allowed file enums and explicit instructions were strengthened after failures. Unit checks passed. Improved first-attempt rates remain unproven. Expression tokens still require local validation.
- [ ] Sushant can display optional evidence fields, terminal errors and readiness from [API contracts](API_CONTRACTS.md). Maintain separate interpretation, compile, regression and business indicators.
- [ ] Abhiram supplies isolated execution, multiple workspace snapshots and broader fixture coverage. Preserve stable record keys and baseline decimal strings. The synthetic checks currently compare one stdout case per transformation. No new workspace manager is needed.
- [ ] Rehearse the integrated frontend separately. For judging use the labelled offline path in [demo scenarios](DEMO_SCENARIOS.md) for the business proof and repair.
