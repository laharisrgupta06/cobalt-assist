# Intelligence branch status, 20 December 2026

Work is local to feat/ai-intelligence. Read [API contracts](API_CONTRACTS.md) and [AI handover](AI_HANDOVER.md) before integration.

## Implemented and tested

- [x] Stage 0. Architecture audit, typed API and ownership notes. Additive Express mount. The prior README conflict, staged deletion of CLAUDE.md, staged .gitignore and design assets were left in the index. CLAUDE.md was reconstructed locally with the previous guidance and current workflow. It is ignored. AGENTS.md contains shared guidance.
- [x] Stage 1. ai/sessions.ts and routes/intelligence.ts handle conversation CRUD, bounded summaries, local persistence of conversations and drafts, cancellation, deterministic intent routing and POST SSE. One active Services workspace per router.
- [x] Stage 2. ai/grounding.ts uses the existing parser, graph, context packs and lexical index. Demo vocabulary lives in demo-repo/cobalt.json. Citations check physical source and revision. The STOCK example is an isolated parser and edit test.
- [x] Stage 3. ai/drafts.ts validates scope, selected lines, exact anchors, new paths, fixed columns, lifecycle and diff. A reviewed pass may be accepted into working/ only.
- [x] Stage 4. ai/criteria.ts supports five typed intents with independent confirmation. Preservation requires no output changes.
- [x] Stage 5. packages/core/src/testing/assertions.ts implements restricted exact arithmetic and explicit failures. The v1 assessment wraps the existing harness result. Original routes still return the original verdict.
- [x] Stage 6. Explicit repair sends compiler and behavioural evidence, keeps rules and prior drafts, limits revisions and rejects repeated content.
- [x] Stage 7. ai/language.ts compares parsed facts and hazards. No general equivalence guarantee.
- [x] Stage 8. Shared provider, abort handling, model-aware cache and provider confirmation. Existing SDK timeouts, rate governor and fallback retained.
- [x] Stage 9. Typed language adapter and COBOL implementation. Additional languages require language-specific retrieval, build and runtime work.

## Verification record

Windows Node 22.18.0, Corepack pnpm 11.28.12, installed dependencies. Original environment had no pnpm command or cobc. A local Corepack shim enabled nested scripts. Baseline typecheck and build passed. Tests initially passed 255 with 13 skipped. Sandbox tsx failed with uv_os_get_passwd ENOMEM. Native check:env and demo:verify initially failed for missing compiler. Installed MSYS2 UCRT64 GnuCOBOL 3.2 and missing dependencies. PATH alone left 11 original test failures. With COB_CONFIG_DIR and COB_COPY_DIR configured the original 268 passed.

Final checks with that configuration

| Command | Observed |
|---|---|
| pnpm check:env | Passed, compiler built and executed the probe |
| pnpm typecheck | Passed, backend and web |
| pnpm test | 293 passed in 25 files, zero skipped, including 25 new cases |
| pnpm demo:verify | Clean run home, both fixtures passed. Naive had four missing changes, reference had nine expected and zero missing or unexpected out of 89 |
| pnpm build:web | Passed with bundler warnings |

The original React SSR warnings are still visible. The HTTP numerical repair test initially hit the one-model 60-second budget window. Configuring a second fake model exercised normal fallback and the test passed without relaxing the timeout. The 35/36 mutation, arithmetic refactor, numerical repair and regression repair ran real GnuCOBOL. Providers in automated tests are scripted. A separate live Groq explanation of the bundled monthly TDS routine used Unicode brackets. Normalization and an offline replay of that response verified src/TAXCALC.cbl lines 63–65. A first live structured edit did not yield a draft. After simplifying the wire schema, clarifying indentation in the prompt and increasing the smoke output allowance, one bounded Groq retry produced a pending one-line refactor at src/FORM16.cbl:55. The exact first failure was not established. The returned diff split the loop across two lines and used TAX-SLAB-COUNT. That live draft was neither applied nor executed. No automated test needs credentials.

## Remaining integration

- [ ] Abhiram supplies immutable multi-workspace resolution, isolated execution for imported projects, new target configuration, stable fixture identities and fixture generation. WorkspacePort is proposed. Today the app starts with a single manifest-backed workspace.
- [ ] Sushant connects POST SSE, consent, selected-line review, criteria confirmation, validation and explicit acceptance. The current UI still uses legacy routes.
- [ ] Rehearse the integrated UI on a second complete COBOL repository. Preserve working changes before restart. Revalidate after restart. Resolve the existing README merge separately before publishing.
- [ ] Optional future work includes live assertion generation and provider compatibility for more models, local model checks, FORTRAN and more robust language routing. Current routing is deterministic. Test suggestions are advisory. No original repository export, deployment or push was performed.

See [Demo scenarios](DEMO_SCENARIOS.md) for exact commands and [Quick revision](AI_QUICK_REVISION.md) for twenty judging questions.


## Phase 2 update

See [AI_RELIABILITY_STATUS](AI_RELIABILITY_STATUS.md) for the current audit and [AI_EVALUATION_REPORT](AI_EVALUATION_REPORT.md) for measured denominators. Phase 1 numbers above are historical. Groq assertion generation and repair were attempted and failed during this evaluation. The new optional verification fields and readiness route are documented in API_CONTRACTS. Frontend and workspace ownership remain unchanged.
