# AI evaluation report

The unit of evaluation is a task. Each row in the JSON is an attempt. An eventual pass means at least one successful attempt. Timings include governor waits, local preparation and applicable compiler checks. No statistical inference is justified from these small samples.

The live tasks use the bundled payroll workspace and fresh sequential Groq calls. Cache reads are disabled. Each task gets up to two attempts. One additional focused rule retry was allowed within the same twelve-request ceiling after reducing the prompt. Scripted runs exercise the same service using declared fixtures. Deterministic tasks inspect graph retrieval, routing, rejection, or the actual output of compiled synthetic changes. A valid citation verifies a range, not the truth of prose. A passing program has only been checked on exercised inputs.

For numerical evaluation the fixture provider and the live model never receive the reference patch. The test-only oracle is stored in fixtures/payroll.ts. A separate confirmation check gates evaluation of proposed criteria. Correct and wrong-rate fixtures run through GnuCOBOL. The five controlled amounts test the delta with zero baseline tax. Repair starts with a compiling loop regression, receives actual failure evidence and must preserve the original intent. The executable allowlist can reject otherwise valid alternatives.

## Measurements

Rates are counts over eligible observations. First and eventual use unique task IDs. Structured validity includes only attempts with a returned or rejected structured response. Compiler and behaviour fractions cover attempted checks. Citation validity counts individual parsed references. Citation coverage includes text attempts with no parsed reference. Numerical probes count matched expectations. A dash means no observations.

### scripted (12 tasks, 12 attempts)

First attempt 12/12. Eventual 12/12. Mean 660 ms per attempt.
Structured success per request 7/7. Local validation on responses with a recorded verdict 7/7. Compiled 4/4. Behaviour 4/4. Repair 1/1.
Citation validity 5/5. Citation coverage 5/5. Numerical probes 5/5. Correct rate accepted 1/1. Wrong rate rejected 1/1.

| Task | Attempt | Model | ms | Result |
|---|---:|---|---:|---|
| monthly | 1 | fake | 10 | Pass |
| follow | 1 | fake | 6 | Pass |
| bound | 1 | fake | 2614 | Pass |
| compute | 1 | fake | 1296 | Pass |
| marginal | 1 | fake | 3607 | Pass |
| repair | 1 | fake | 381 | Pass |
| STOCK-read | 1 | fake | 2 | Pass |
| STOCK-intent | 1 | fake | 2 | Pass |
| METER-read | 1 | fake | 1 | Pass |
| METER-intent | 1 | fake | 1 | Pass |
| GRADES-read | 1 | fake | 0 | Pass |
| GRADES-intent | 1 | fake | 1 | Pass |

### deterministic (31 tasks, 31 attempts)

First attempt 31/31. Eventual 31/31. Mean 158 ms per attempt.
Structured success per request —. Local validation on responses with a recorded verdict —. Compiled 16/16. Behaviour 16/16. Repair —.
Citation validity —. Citation coverage —. Numerical probes —. Correct rate accepted —. Wrong rate rejected —.

| Task | Attempt | Model | ms | Result |
|---|---:|---|---:|---|
| STOCK-constant | 1 | — | 364 | Pass |
| STOCK-threshold | 1 | — | 297 | Pass |
| STOCK-paragraph | 1 | — | 309 | Pass |
| STOCK-validation | 1 | — | 313 | Pass |
| STOCK-condition | 1 | — | 307 | Pass |
| STOCK-program | 1 | — | 303 | Pass |
| METER-constant | 1 | — | 354 | Pass |
| METER-threshold | 1 | — | 280 | Pass |
| METER-paragraph | 1 | — | 296 | Pass |
| METER-percent | 1 | — | 312 | Pass |
| METER-arithmetic | 1 | — | 317 | Pass |
| GRADES-constant | 1 | — | 297 | Pass |
| GRADES-threshold | 1 | — | 291 | Pass |
| GRADES-paragraph | 1 | — | 292 | Pass |
| GRADES-evaluate | 1 | — | 299 | Pass |
| GRADES-flat | 1 | — | 255 | Pass |
| perform | 1 | — | 1 | Pass |
| pic | 1 | — | 2 | Pass |
| copy | 1 | — | 2 | Pass |
| table | 1 | — | 2 | Pass |
| trace | 1 | — | 2 | Pass |
| field | 1 | — | 2 | Pass |
| file | 1 | — | 2 | Pass |
| switch | 1 | — | 2 | Pass |
| modify | 1 | — | 2 | Pass |
| stale | 1 | — | 0 | Pass |
| missing | 1 | — | 0 | Pass |
| ambiguous | 1 | — | 0 | Pass |
| unsupported | 1 | — | 0 | Pass |
| invalid | 1 | — | 0 | Pass |
| unknown | 1 | — | 0 | Pass |

### live (6 tasks, 12 attempts)

First attempt 1/6. Eventual 3/6. Mean 15447 ms per attempt.
Structured success per request 1/8. Local validation on responses with a recorded verdict 1/3. Compiled 1/1. Behaviour 1/1. Repair 0/2.
Citation validity 8/8. Citation coverage 2/4. Numerical probes —. Correct rate accepted —. Wrong rate rejected —.

| Task | Attempt | Model | ms | Result |
|---|---:|---|---:|---|
| monthly | 1 | openai/gpt-oss-120b | 1831 | Missing or invalid source citation |
| monthly | 2 | qwen/qwen3.8-27b | 2719 | Pass |
| follow | 1 | openai/gpt-oss-20b | 1398 | Missing or invalid source citation |
| follow | 2 | openai/gpt-oss-120b | 55070 | Pass |
| bound | 1 | qwen/qwen3.8-27b | 1358 | Provider failure: bad_request |
| bound | 2 | openai/gpt-oss-20b | 3308 | Provider failure: bad_request |
| compute | 1 | openai/gpt-oss-120b | 57821 | Pass |
| marginal | 1 | qwen/qwen3.8-27b | 863 | Provider failure: bad_request |
| marginal | 2 | openai/gpt-oss-20b | 4180 | Provider failure: bad_request |
| repair | 1 | openai/gpt-oss-120b | 51432 | Invalid model response: schema validation failed: Edit outside selected lines |
| repair | 2 | qwen/qwen3.8-27b | 2849 | Provider failure: bad_request |
| marginal | 3 | openai/gpt-oss-120b | 2536 | Invalid model response: schema validation failed: Unknown field TAX-SLAB.SLAB-LOWER |

## Boundaries

No cached runs are included. Synthetic layouts and inputs are deliberately small. No untrusted repository execution, banking integration, UI operation, or general semantic equivalence was tested. See [reliability status](AI_RELIABILITY_STATUS.md) for diagnosis and unverified changes. Detailed task instructions, attempt timings and available usage counts are in evaluations/results.
