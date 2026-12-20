# Intelligence architecture
Express mounts one Services instance per active baseline. RepoService builds analysis and MiniSearch once. Graph nodes identify data, paragraphs and programs. Existing context packs follow data reads, performs and calls. LlmService budgets requests with Governor and caches real responses. Existing change routes store proposals in memory and validate in disposable run directories. The legacy review route owns a separate pending approval and a sample-specific draft.

Audit findings include baseline-only indexing, a single workspace created on startup, payroll synonyms and example prompts, compile-only repair, no conversation ownership and no numerical oracle in classify. A field can change by the wrong amount and still count as expected. Keep classification and add independently approved arithmetic checks. The manifest determines execution and DISPLAY layouts. No arbitrary repository sandbox exists here. See AI_HANDOVER for the new flow.


## Current integration

The v1 router runs beside the old change and explain routes. It resolves only the Services workspace attached to this Express application. A session owns its messages and draft IDs. The server stores a draft with its validated original anchors, scope, criteria, lineage and latest assessment. Criteria use independent files keyed by workspace, revision and UUID. The runner receives a reconstructed edit set and an IntentSpec derived from the reviewed intent. The original verdict remains available under result. Only a new passing aggregate assessment with explicit run confirmation authorizes a working-copy write.

The provider-facing schema carries the required object structure, enums and types. The local Zod validator enforces constraints such as length, allowed numeric scale and exact field names. Deterministic checks reject invalid targets, repeated changes, unsupported operations and unapproved intent changes. Text can stream. Proposed changes are released only after local validation.

## Local data

- conversations/<workspace>/<revision>.json contains session history and drafts.
- criteria/<workspace>/<revision>/<id>.json contains confirmed criteria.
- ai-validation/<workspace>/<runId>.json records a snapshot of the reviewed candidate with evidence.
- runs/<runId> contains harness output. ai-cache contains model responses when caching is enabled.

All paths are below COBALT_HOME. The current file store assumes one trusted local writer. Read [AI_HANDOVER.md](AI_HANDOVER.md) for diagrams, setup and known limitations.
