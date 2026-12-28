# CobaltAssist AI handover

## Start with the claim you can demonstrate

A program can compile and change exactly the right employees' records while charging the wrong tax. In this branch the developer approves a formula before the proposal runs. The application compares measured outputs with both the old program and the formula. The easiest demo is the compiled numerical repair test in [Demo scenarios](DEMO_SCENARIOS.md). For questions about model reliability, one live Groq explanation was checked by offline replay after bracket normalization. One live inline refactor yielded a pending diff on retry. Compiler and repair demonstrations use scripted edit providers and real GnuCOBOL. The study guide is [AI quick revision](AI_QUICK_REVISION.md).

This is a local Express backend. The existing browser still uses the legacy routes. Sushant can integrate v1 using [API contracts](API_CONTRACTS.md). Abhiram owns multi-workspace import, isolated execution, new build targets and fixture infrastructure. The baseline workflow here runs trusted, manifest-backed fixed-format COBOL.

## How to run it

Use Node 22 and the pnpm version pinned by package.json. In PowerShell at the repository root on this machine run

```powershell
New-Item -ItemType Directory -Force .cobalt/bin | Out-Null
corepack enable pnpm --install-directory .cobalt/bin
$env:Path = "$PWD\.cobalt\bin;C:\msys64\ucrt64\bin;$env:Path"
$env:COB_CONFIG_DIR = "C:\msys64\ucrt64\share\gnucobol\config"
$env:COB_COPY_DIR = "C:\msys64\ucrt64\share\gnucobol\copy"
pnpm.cmd check:env
pnpm.cmd typecheck
pnpm.cmd test
pnpm.cmd demo:verify
pnpm.cmd build:web
```

This assumes installed dependencies. On a fresh checkout run `pnpm install --frozen-lockfile` after enabling pnpm. On Unix use pnpm in place of pnpm.cmd with cobc 3.2 on PATH. Windows needs the UCRT64 compiler, GCC and runtime. Merely finding cobc.exe did not locate default.conf here. The two COB variables fix that. Compiler-dependent tests can skip if cobc is absent. Check the totals.

Start the API in that shell with `pnpm.cmd dev:server`. It binds to http://127.0.0.1:8787. In another shell run `corepack pnpm dev:web` for http://127.0.0.1:5173. Vite proxies /api. The current WorkspaceManager recreates the demo workspace on startup, including the working copy. Save any desired changes externally before restarting. Use a different COBALT_HOME for a disposable rehearsal. Sessions and review data survive a restart if home, workspace ID and source revision match. Acceptance requires another current-process validation.

## Architecture and request lifecycle

```mermaid
flowchart TD
  UI[POST or POST SSE] --> API[Express v1 routes]
  API --> Session[Revision guard and conversation]
  Session --> Context[Selected lines and graph retrieval]
  Context --> Impact[Deterministic impact]
  Context --> Provider[Governor, cache and provider]
  Provider --> Answer[Text and checked citations]
  Provider --> Criteria[Draft rules for human review]
  Provider --> Edits[Checked anchors and formatted diff]
  Criteria --> Confirm[Confirmed criteria]
  Confirm --> Edits
  Edits --> Harness[Disposable compile and job runs]
  Harness --> Compare[Record classification]
  Compare --> Rules[Independent arithmetic]
  Rules --> Review[Human review]
  Review -->|repair| Context
  Review -->|passing run and confirmation| Working[Working copy]
```

| File relative to apps/server/src | Responsibility |
|---|---|
| app.ts and routes/intelligence.ts | Mount /api/ai/v1, check ownership, run SSE and validation, accept a reviewed run |
| ai/contracts.ts and index.ts | Runtime Zod request schemas and exported type-only client contracts |
| ai/sessions.ts | Routing, baseline digest, active abort controllers, bounded conversation history and saved proposals |
| ai/grounding.ts and ai/verify.ts | Search, graph expansion, exact source ranges and citation checks |
| ai/assistant.ts and ai/prompts/assistant.ts | Build versioned, budgeted prompts and choose text versus strict JSON |
| ai/drafts.ts and ai/language.ts | Scope, anchors, fixed columns, diff, structural comparison, failure evidence |
| ai/criteria.ts | Validate intent and rules, translate to legacy IntentSpec, combine verdicts |
| ai/llm.ts, ai/governor.ts, ai/cache.ts, ai/openai-compatible.ts | Shared inference, fallback, cancellation, cache and model transport |
| characterize/harness.ts | Baseline and candidate builds, job steps, comparison, trace and safety checks |

Core modules in packages/core/src are pure TypeScript. Look at retrieval/context-pack.ts for whole paragraph and record collection, edits.ts for anchor application, testing/classify.ts for regression logic and testing/assertions.ts for the numerical oracle. No new database or model framework is required.

A client reads status, displays the model destination and creates a conversation using the returned revision. The server hashes the workspace ID and sorted baseline file contents. It checks the revision and clean working copy before generation and again after asynchronous work. This is simple for a small local project. A large workspace should expose an immutable indexed revision from the workspace service to avoid repeated disk scans.

Explicit commands win, then a supplied action, then regular expressions, then a question or selection explanation. This avoids spending a model call to route every message. Use an explicit action when the wording has two plausible meanings. An edit still needs reviewed scope or an active file. A vague follow-up cannot authorize arbitrary files.

Only one active generation is allowed per conversation. Cancellation aborts waiting and SDK traffic and stops partial responses from entering history. Streamed tokens are previews. Replace them with the completed answer, which may normalize citation brackets. JSON proposals arrive as whole validated objects. Retry by resending the request. Use bypassCache for a fresh answer.

## COBOL context in plain terms

A copybook is a reusable source fragment expanded by COPY. A PIC clause defines the shape of a field. PIC 9(5)V99 represents five integer digits and two fractional digits with an implied decimal point. OCCURS repeats entries and REDEFINES gives another view of the same storage. A paragraph groups executable statements. PERFORM transfers control to a paragraph or loop, and CALL can reach another program.

The parser keeps physical source origins through copybook expansion. The graph connects those origins to field reads and writes, callers, datasets and data flow. The assistant starts with a valid Monaco selection, finds an enclosing paragraph, looks up explicit filenames and identifiers, follows graph neighbors and supplements these with previous symbols and MiniSearch hits. Whole source blocks are costed using the existing token estimate. Overlapping excerpts are skipped. Oversized paragraphs can fall back to just the requested lines. An oversized selection fails explicitly. The context payload lists refs, graph IDs, tokens and dropped counts. Configurable searchAliases belong in the workspace manifest.

A session retains 16 messages, eight recent proposal IDs and an 800-character extractive summary of evicted turns. At most six recent messages contribute 420 characters each to the prompt. Four recent messages contribute retrieval symbols. The last validation ID and verdict are remembered. Detailed evidence enters repair through a proposal ID. Conversation deletion removes associated drafts from the active store. Independent criteria, provider cache and run evidence remain on disk under COBALT_HOME. Protect that directory as source data. Storage is plaintext, designed for one local writer.

Citations look like [[src/TAXCALC.cbl:63-65]]. The verifier checks supplied context, file existence, actual line bounds and revision binding. A backticked identifier immediately before the citation must occur on those lines. Unknown uppercase hyphenated identifiers produce warnings. An in-range citation alone cannot prove a business explanation is true. Preserve warnings and hide invalid jump links.

## Editing, generation and intent

Selection endpoints use one-based Monaco coordinates, exclusive end column. Selecting part of a line authorizes a whole-line replacement. Review the complete diff. Each edit carries file, startLine, endLine, originalText, replacement and explanation. The backend matches the exact original lines before using applyEdits. It rejects relocation, overlap, unexpected paths and invalid columns. Two copying mistakes are corrected first (`ai/anchors.ts`): line-number prefixes copied from the prompt are removed, and endLine is corrected when originalText is an exact copy from startLine. startLine is never changed, and the corrected range must still be inside the selection. Insertions use endLine one less than startLine. A new file needs an explicit newFiles path in an existing manifest source directory. A new executable still needs build integration. The server flags unknown build coverage for review.

All edits target the same original snapshot. The server stores originals, candidate contents, diff, scope, warnings, assumptions and parent ID. A revised proposal supersedes the parent after validation of its structure. Previous evidence remains inspectable. Structural summaries compare parsed fields, dimensions, values, paragraphs, conditional or numeric statements, includes, calls and hazards. Added or removed facts have a null side. Statement positions can shift and generate extra differences. Treat these as review clues.

The discriminated intent kinds preserve_behavior, structural_refactor and code_generation default to no permitted changes in observed outputs. Empty expected fields are valid here. business_rule_change and bug_fix carry baseline scope predicates and allowed fields. A bug fix also describes erroneous and corrected behaviour. Ask for action assertions, inspect the formulas, assumptions and examples, confirm through /criteria and attach the criteriaId to the edit. Without confirmed criteria an ordinary edit defaults to preservation. No rule is auto-approved.

## Numerical checks and repair

Read the complete JSON example in API_CONTRACTS. A rule targets a decoded field and compares actual against a computed expectation. Use value for an absolute expectation, difference for an increment added to baseline, unchanged for exact string equality or relationship for consistency with another candidate field. Independent rules only read baseline values. A relationship can expose disagreement between two outputs but cannot establish the correct answer independently. Datasets join by the same decoded entity key. Review key compatibility before defining a cross-dataset rule.

The expression is a bounded postfix stack. Tokens 10, 3, minus push two numbers then subtract to leave 7. The permitted binary operators are +, -, *, /, min and max. A reference before:DATASET:FIELD loads the baseline record. after:DATASET:FIELD is restricted to relationships. A percentage increase of five percent uses the baseline field followed by 0.05 and * in difference mode. Conditional when predicates are ANDed over baseline data. Define separate rules for alternate branches. No JavaScript is evaluated.

For the illustrative rate increase, 3,100,000 minus 3,000,000 leaves 100,000. Clamp below at zero and multiply by 0.05 to get 5,000 more annual tax before cess. A 36 percent implementation adds 6,000. This is why the 1,000 error survives field classification. Each decimal becomes a BigInt numerator and denominator. Round the final expectation once, half away from zero, at the approved scale. The comparison treats values within tolerance as equal. Difference in the response means actual minus expected.

The harness copies the baseline into run directories, checks blocked operations, compiles both versions, executes identical sample and boundary inputs, decodes records and classifies unexpected or missing changes. Rules consume the resulting before and after records, including unchanged ones. A missing value, unsupported numeric representation, zero divisor, invalid expression or empty matching set cannot pass. Review the outer verdict, compiled, executed, business, regression, coverage and assertions. The nested result preserves the original classifier. Review examples are human-readable and do not create input fixtures. Traces cover paragraphs, not branches. A passing result is limited to exercised inputs and approved checks.

Without a proposalId, /fix works on the saved code (`ai/fix.ts`, `docs/API_CONTRACTS.md`). For a failed draft request /fix with its proposalId. The server sends bounded diagnostics, failures, dependency context, prior edits and unchanged acceptance criteria. A new proposal uses the original baseline. For an ordinary repair the prompt also shows the changed lines and says that measured failures outrank the wording of the original request (`ai/repair.ts`). Content hashes reject repeats in a lineage. A repair that differs from failed code only in spacing, line breaks or letter case is also refused. When local checks refuse an answer, the next model in the fallback order is told the reason. This adds no call. AI_MAX_REPAIRS defaults to two successful repair revisions. Validation and acceptance are separate explicit requests. The legacy compiler-only repair loop remains on the old API. The v1 accept endpoint checks the run ID, confirmation, clean workspace and combined pass before writing only working/. Final export or commit remains a separate developer decision.

## Provider operation and troubleshooting

Use .env.example as a guide. LLM_PROVIDER is groq or openrouter and picks the address, key, models and limits from `ai/providers.ts`, which also holds every setting that depends on a model. Keep GROQ_API_KEY or OPENROUTER_API_KEY in .env. LLM_API_KEY takes precedence over both. To change the defaults configure LLM_BASE_URL, LLM_MODELS in preferred order, LLM_CONTEXT_TOKENS, LLM_TPM_BUDGET, LLM_RPM_BUDGET and LLM_TIMEOUT_MS. The shared service reserves estimated prompt plus output capacity, honors cooldowns, can switch models before streaming begins and validates structured output on cache hits too. The v1 cache incorporates endpoint, model list, workspace, revision, action, prompt version and actual messages. Cached answers have cachedAt metadata. Setting LLM_CACHE=off disables response caching. An OpenAI-compatible local endpoint needs an explicitly configured key value and support for the requested chat and JSON formats. No local model was installed or tested.

| Symptom | Action |
|---|---|
| 400 selection or scope | Refresh Monaco lines and send exact relative paths. Check that the range has text. |
| 403 consent | Display status.destination and model list. Only include provider after an explicit choice. |
| 409 stale | Preserve working changes before refreshing. A changed baseline requires reindexing. A busy conversation can be cancelled. |
| 503 unavailable | Check key, model availability and token limits. Use /impact or existing read routes offline. |
| Missing compiler trace | Check cobc, the manifest trace flag and environment. Inspect raw compile and job results. |
| Failed assertion | Check key, scale, when condition, baseline input and expected amount before requesting repair. |
| Unknown coverage | Ask the execution owner to add the target to the manifest or provide mapped output fixtures. |

## Extension and limits

Implement LanguageAdapter for a second parser with its own extensions, symbols, dependency edges, prompt and edit formatting. For FORTRAN handle source form, modules, INCLUDE and call semantics separately. Replace COBOL-specific grounding and layout handling and wire an execution adapter before advertising compiler support. FORTRAN is not implemented.

This server assumes trusted local inputs. It has no multi-user authentication. The denylist catches specific constructs. Execution still lacks process isolation. Do not run arbitrary imported projects until the execution owner provides isolation. Unsupported cases include complex preprocessing, full COBOL dialect coverage, COMP-3 numerical comparison, arbitrary key transforms and general proof of equivalence. See [implementation status](IMPLEMENTATION_STATUS.md) for checks, [demo scenarios](DEMO_SCENARIOS.md) for exact commands and [the 20 judging questions](AI_QUICK_REVISION.md) for answers.


## Phase 2 evaluation and recovery

Read [the measurements](AI_EVALUATION_REPORT.md) before presenting live reliability. The initial explanation and edit smoke checks above describe Phase 1. In Phase 2 a fresh six-task run succeeded on three workflows after retries. A single earlier live success is insufficient grounds for assuming the same request will work on stage.

Start with [Demo scenarios](DEMO_SCENARIOS.md). evaluations/run.ts runs the payroll tasks through respond, one governed attempt per call. The offline provider supplies fixtures. The live path disables response cache and uses only the bundled demo and configured Groq endpoint. Only tightly allowlisted transformations can reach the compiler in this evaluation. The assertion probe consumes a separately confirmed test-only rule and never posts to the production criteria store. The numerical fixtures and the separate failed loop repair are distinct demonstrations.

evaluations/offline.ts creates isolated manifest-backed examples under a temporary home. fixtures/examples.ts builds each fixed-format program and shared limit copybook. Generated synthetic edits are deterministic inputs to the real draft validator and compiler. Their stdout checks use a single exercised input per case. Synthetic explanations and preservation intents use a scripted provider. The evaluation runner removes its temporary home after the run and persists compact results under evaluations/results. It never resets the user's current workspace.

If readiness reports a missing compiler, check the MSYS2 variables above. If the provider rejects the schema, preserve the failure, review the proposed scope and use the explicitly labelled offline rehearsal. Repeated requests may wait for the 60-second governor window. Never retry an invalid model edit by loosening its anchors. The report counts invalid output, including errors before compilation.

## Phase 4 · verified change planning

Use [field lineage](FIELD_LINEAGE.md) and the [integration contracts](API_CONTRACTS.md#phase-4-lineage-and-review). Start with one qualified field and follow its evidence path to the outputs. Review the graph's extra suggestions and the model's original policy side by side. Only confirm a policy after verifying the threshold, permitted outputs and formula independently. Existing validation still checks every protected difference and runs independent numerical assertions. A fresh approval and passing validation are required before applying.

Run `pnpm eval:lineage` with GnuCOBOL for the offline historical demonstration. The scenario acts as the test reviewer. Keep original model responses visible. Use `pnpm exec tsx evaluations/extended.ts --numerical-only --literal` for a scripted repair in a temporary workspace. Live commands and limitations are in [the report](AI_PHASE4_REPORT.md).
