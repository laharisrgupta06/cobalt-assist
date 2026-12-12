# CobaltAssist — Project Plan

> **Understand the past. Engineer the future.**
> Team DoomBots · CODE RED '26 · Track 01 – Unisys · PS02
> Status: **Approved-for-review draft** · Last updated: 2026-12-11

## Table of contents
1. Executive summary · 2. Product refinement · 3. Functional requirements · 4. Non-functional requirements ·
5. Technology stack · 6. System architecture · 7. Repository structure · 8. Data model and processing ·
9. AI and retrieval architecture · 10. Demonstration dataset · 11. UI and UX · 12. Security and risk ·
13. MVP scope · 14. Implementation roadmap · 15. Testing strategy · 16. Setup and execution · 17. Demo script ·
18. Known limitations · 19. Team guidelines · 20. Final technical decisions

---

## 1. Executive summary

**Problem.** Banks, insurers and governments run critical batch systems written in COBOL. The business rules
live in code that few people can read: logic is split across programs, shared through copybooks, and wired
together by data files and CALLs. A small change to a shared definition can silently break a program nobody
thought to check. COBOL makes this worse because it **truncates values silently** and compiles happily
with logic errors. "It compiles" says very little about "it still does the right thing".

**Solution.** CobaltAssist is an **evidence-backed change workbench for COBOL**. A developer can:
1. **Understand.** Get explanations grounded in the real code, where every citation is checked against the index.
2. **See the blast radius.** The tool computes impact deterministically from a code graph: which programs,
   paragraphs, fields and output files a change touches, plus hazards such as hard-coded table bounds or
   truncation risks.
3. **Change.** Get an AI-proposed edit built from that exact context, formatted to COBOL column rules, and
   compiled with GnuCOBOL, with a repair loop when compilation fails.
4. **Prove.** Run characterization tests that execute the original and modified job end-to-end on real inputs
   and boundary inputs derived from the code. Every output field is diffed using the copybook record layout.
   Each difference is classified as *expected*, *unexpected*, or *missing-expected* against a declared change
   intent.
5. **Approve.** Nothing is applied without developer approval. Approval produces a Change Evidence Report.

**Target users.** Maintenance developers and new joiners on COBOL estates; modernisation teams in banks,
insurers, PSUs and government IT; QA teams responsible for regression sign-off.

**Value proposition.** Faster understanding, a visible blast radius before anyone touches code, and changes
that ship with proof (compiler output plus behaviour diff), not just confidence.

---

## 2. Product refinement

### 2.1 Assessment of the original concept
| Original element | Assessment |
|---|---|
| "AI coding assistant for legacy languages" | Right problem, crowded framing (Copilot, watsonx Code Assistant for Z, AWS Transform). Chat-over-code alone does not stand out. |
| Six features (explain, generate, dependency map, hybrid RAG, characterization tests, HITL) | Good ingredients, but presented as a list rather than one workflow. The strongest pieces (impact analysis and characterization tests) were buried. |
| COBOL **and** FORTRAN | Splits a 12-hour effort. Depth on COBOL is worth far more than breadth. |
| Tree-sitter AST | Copybook expansion (COPY/REPLACING) is a preprocessing step that grammars don't perform. Fixed-format columns and grammar maturity add risk. |
| ChromaDB + embeddings ("hybrid RAG") | Overkill for a repo of hundreds of chunks. Generic embeddings work poorly on COBOL identifiers. It adds a service, and Groq has no embeddings endpoint. |
| WebSockets | Streaming only goes one way, so SSE is simpler. |
| Demo: payroll tax change | Good domain, but no moment where the tool catches something a human would miss. |

### 2.2 Recommended direction
Reposition from *assistant* to **workbench for safe change**, organised as one pipeline:
**Explain → Impact → Change → Validate → Prove → Approve.** Onboarding is the entry path into that pipeline,
not a separate product.

Guiding principle: **LLM for language, deterministic engines for facts.** The graph, impact analysis, compiler,
test runner and diff are deterministic and verifiable. The LLM explains, proposes edits, and turns a
natural-language change request into a structured intent. Every LLM output is checked by a deterministic
component before the user sees it as trustworthy.

### 2.3 Feature disposition
| Feature | Decision | Notes |
|---|---|---|
| A. Context-aware explanation | **Retained, strengthened** | Citations verified against the index. Unknown identifiers flagged. Deterministic data dictionary (PIC decoded, defined-in, read/written-by). |
| B. Code generation | **Modified** | Structured edits (anchored hunks), our column-rule formatter, a compile-repair loop with at most 2 attempts. |
| C. Cross-file dependency mapping | **Retained, made central** | Code graph covering copybooks, CALL with USING parameter mapping, PERFORM, data flow, and file flow through the job chain. |
| D. Structure-aware retrieval | **Modified** | Graph-guided context packs plus lexical search (MiniSearch). No vector DB. |
| E. Characterization testing | **Retained, made central** | Golden-master runs of the job chain, copybook-aware field diff, intent-based classification, boundary inputs derived from code. |
| F. Human-in-the-loop | **Retained** | Diff review, real compile log, approval gate, evidence report. |
| Hazard detection (hard-coded OCCURS bounds, truncation risk, dynamic CALL) | **Introduced** | Deterministic checks that make impact analysis actionable. |
| Change intent spec | **Introduced** | Turns "what should change" into a checkable contract. |
| Constant-table decoding (REDEFINES over VALUE FILLERs) | **Introduced** | Reads tax slabs and thresholds straight from copybooks, which drives boundary test generation. |
| Groq budget governor and response cache | **Introduced** | Required by free-tier limits. Makes the demo resilient. |
| FORTRAN | **Deferred (P2)** | Kept behind a `LanguageAdapter` interface. |
| Vector DB / embeddings | **Removed (P2 option)** | Could return later as a local embedding model if repos grow. |

### 2.4 Positioning vs alternatives
- **GitHub Copilot.** General-purpose; no copybook resolution, no compiler-in-the-loop, no behaviour proof.
- **IBM watsonx Code Assistant for Z.** Strong but tied to the IBM Z ecosystem and enterprise sales. We are
  lightweight, local-first, use a pluggable LLM, and are evidence-centric.
- **AWS Transform.** Migration-first (COBOL → Java). We are maintenance-first: change COBOL safely today,
  modernise tomorrow.
Our differentiator is **proof of behaviour preservation (or intended change)** attached to every change.

### 2.5 Business model (light touch; not built)
- **Community:** free local edition (indexing, explanation, impact).
- **Professional (per seat):** change workbench, characterization tests, evidence reports.
- **Enterprise:** air-gapped deployment with a local LLM, dialect packs (IBM Enterprise COBOL, Unisys ClearPath
  COBOL74/85), CI integration, SSO.
Initial market: Indian banks, PSUs and insurers, government payroll and treasury systems, and IT-services
modernisation practices.

---

## 3. Functional requirements

Notation: **FR-x** requirement, then *Input → Output*, behaviour, and acceptance criteria (AC).

### FR-1 Repository ingestion
- *Input:* path to a COBOL repo containing `cobalt.json` (manifest), programs (`*.cbl`), copybooks (`*.cpy`) and
  data files. Default: bundled `demo-repo/`.
- *Behaviour:* copy into a managed workspace (`.cobalt/workspaces/<id>/baseline`, read-only), expand
  copybooks with a source map, parse, build the symbol table and graph, and build the lexical index.
- *Output:* index summary (counts of programs, copybooks, paragraphs, data items and edges; unresolved items;
  hazards).
- *AC:* the demo repo indexes in < 3 s. Counts match the snapshot test. Unresolved COPY or CALL entries are
  listed, never silently dropped.

### FR-2 Copybook resolution
- Resolve `COPY name.` and `COPY name REPLACING ==a== BY ==b==` (pseudo-text and identifier forms) through
  manifest search paths. Support nested COPY up to depth 8 and detect cycles.
- Every expanded line keeps `origin {file, line}`.
- *AC:* a data item defined in a copybook reports the copybook file and line, not the program line. The
  REPLACING unit test passes. The expander output matches `cobc -E` for every demo program (P1 cross-check).

### FR-3 Structural analysis
- Fixed-format awareness (columns 1–6 sequence, 7 indicator, 8–72 code). Free format is P2.
- Divisions; FILE-CONTROL (SELECT/ASSIGN); FD with record layouts; WORKING-STORAGE / LINKAGE data items
  (levels 01–49, 66 if trivial, 77, 88; PIC; USAGE DISPLAY/COMP/COMP-3; VALUE; OCCURS [INDEXED BY];
  REDEFINES); PROCEDURE DIVISION USING; sections; paragraphs.
- Statements: MOVE, COMPUTE, ADD, SUBTRACT, MULTIPLY, DIVIDE (TO/GIVING/ROUNDED), IF/ELSE/END-IF,
  EVALUATE/WHEN, PERFORM (simple, THRU, VARYING…UNTIL, inline), CALL 'lit' USING (and dynamic CALL as a
  flagged item), OPEN/READ (INTO, AT END)/WRITE (FROM)/CLOSE, DISPLAY, GO TO, STOP RUN, GOBACK, EXIT.
  Anything else becomes `OTHER` with raw text, and its tokens are still recorded as reads.
- Each statement records `reads[]`, `writes[]`, `performs[]`, `calls[]` and `origin`.
- *AC:* the parser snapshot for the demo repo is stable. Every paragraph in every demo program is detected.
  Every MOVE/COMPUTE target in TAXCALC is recorded as a write.

### FR-4 Code graph and dependency map
- Nodes: Program, Copybook, Section, Paragraph, DataItem, FileDef, Dataset (physical file in the job chain).
- Edges: `INCLUDES` (program/copybook→copybook), `DEFINES`, `CHILD_OF`, `REDEFINES`, `PERFORMS`, `CALLS`
  (with `USING` positional mapping to callee LINKAGE), `READS_FIELD`, `WRITES_FIELD`, `DATAFLOW`
  (field→field from MOVE/COMPUTE/arithmetic), `READS_FILE`/`WRITES_FILE` (program→dataset via manifest job
  steps).
- UI: program-level graph (programs, copybooks, datasets) with drill-down to paragraph PERFORM flow (P1).
- *AC:* the graph for the demo repo contains `TAXCALC –INCLUDES→ TAXSLAB.cpy`, `FORM16 –INCLUDES→ TAXSLAB.cpy`,
  `PAYROLL –CALLS→ TAXCALC` with the USING mapping, and `PAYROLL –WRITES_FILE→ PAYSLIPS –READS_FILE→ PAYRPT`.

### FR-5 Impact analysis (deterministic)
- *Input:* a seed (data item, copybook, paragraph, or a set of changed line ranges taken from a diff).
- *Behaviour:* (a) structural reach: programs that include the copybook, and callers through CALL;
  (b) forward data-flow slice from seed fields through MOVE/COMPUTE, across CALL USING into the callee,
  out to output record fields and onward to downstream job steps; (c) hazards on the reached set.
- *Output:* `ImpactReport` with affected items grouped by kind, a **"why" path** for each (edge chain with
  file:line), and hazards with severity.
- Hazards (P0: first two):
  - `HARDCODED_TABLE_BOUND`: a loop or condition compares an index or subscript of an `OCCURS n` table with the
    literal `n` instead of a named count.
  - `TRUNCATION_RISK`: a MOVE or COMPUTE target has fewer integer digits than the source or expression bound.
  - `DYNAMIC_CALL` (P1), `REDEFINES_ALIAS` (P1).
- *AC:* seeding `TAXSLAB.cpy` reports TAXCALC, FORM16, PAYROLL (via CALL), PAYRPT (via dataset) and the
  `HARDCODED_TABLE_BOUND` hazard at the exact FORM16 line. No LLM is involved.

### FR-6 Search and retrieval
- Lexical search (MiniSearch) over paragraphs, data items and comments, with COBOL-aware tokenisation
  (`WS-TDS-MONTHLY` → `ws`, `tds`, `monthly`) and a small domain synonym map (tax↔tds, salary↔gross…).
- Graph expansion: top hits → definitions of referenced fields (with copybook origin), callers and callees,
  and PERFORM neighbours.
- *AC (as built in Gate 4):* "how is monthly TDS computed" → `TAXCALC:4000-COMPUTE-CESS-TDS` first. "slab tax" →
  `2100-TAX-ONE-SLAB` and `2000-COMPUTE-SLAB-TAX` first. Synonyms are weighted 0.35 relative to the words typed. A
  shared copybook field is listed once.

### FR-7 Explanation (AI, streamed)
- *Input:* a selected code range, a symbol, or a natural-language question.
- *Behaviour:* build a `ContextPack` (FR-6 plus graph) within the token budget, then stream a Markdown answer
  over SSE. The model must cite as `[[FILE:START-END]]`.
- *Post-check:* every citation must exist and fall within the provided context (else marked ⚠ unverified).
  Every UPPER-CASE COBOL identifier in the answer is looked up in the symbol table, and unknown ones are
  highlighted.
- *AC:* clicking a citation jumps the editor to the lines. A deliberately fake identifier in a test answer is
  flagged.

### FR-8 Data dictionary (deterministic)
- For any data item: decoded PIC (e.g. "signed numeric, 9 integer + 2 decimal digits, 11 bytes"), level path,
  origin file and line, 88-level conditions, decoded VALUE, REDEFINES, OCCURS, and every reader and writer
  with line links.
- Constant tables (REDEFINES over VALUE FILLERs) are decoded into rows (e.g. tax slab table).
- *AC:* the TAXSLAB table decodes to 7 rows with the correct lower limits and rates.

### FR-9 Change request → intent spec (AI, structured)
- *Input:* a natural-language change request (e.g. "Budget 2027: add a 35% slab for taxable income above ₹30 lakh").
- *Output:* `IntentSpec` (strict JSON schema): description, scope predicate over baseline output fields,
  expected-to-change fields per output dataset, and "everything else unchanged". The developer can edit it.
- *AC:* the schema is validated with zod. An invalid response triggers one re-ask, then falls back to manual
  entry.

### FR-10 Change proposal (AI, structured)
- *Input:* the change request, the intent spec, the impact report, and a context pack containing the affected
  code including hazards.
- *Output:* `Proposal`: rationale plus `edits[]` (file, anchor lines, `originalText`, `replacementLines`),
  with citations.
- *Behaviour:* anchor verification (originalText must match exactly, else the edit is rejected and the model
  re-asked once), then apply to a candidate sandbox, then the **COBOL formatter** (areas A/B, col 7,
  ≤ col 72, continuation) — the model is never trusted with columns.
- *AC:* the proposal renders as a multi-file Monaco diff. A rejected anchor is shown as such, not hidden.

### FR-11 Manual edit path
- The developer can edit any file in the editor (working copy). That edit set goes through the same
  validation pipeline as an AI proposal. Validation does not care who wrote the change.

### FR-12 Compile validation
- `cobc` builds every job-step executable for the candidate (`-x`, `-I copybooks`, manifest flags). Diagnostics
  are parsed (`file:line: error|warning: msg`) and mapped to source lines and highlighted in Monaco.
- On failure for an AI proposal: compile-repair loop (diagnostics + offending lines → model → new edits), at
  most 2 attempts, each shown in the UI.
- *AC:* the UI shows the real cobc stdout/stderr and exit code. There is no "success" state without exit code 0.

### FR-13 Characterization testing
- *Inputs:* (a) the manifest's sample datasets; (b) **boundary inputs** generated from decoded constant tables
  and IF/EVALUATE literals (for each threshold *t*: *t−1*, *t*, *t+1*, mapped back to an input record via the
  manifest's input-builder rule).
- *Behaviour:* run the full job chain for baseline and candidate in isolated temp dirs (DD_ env mapping,
  timeout, no network for child processes). Parse every output dataset with its record layout from the
  FD/copybook. Align records by key. Produce a field-level diff. Classify each record diff:
  - `expected`: the record matches scope and the field is in expectChange.
  - `unexpected`: any other changed field.
  - `missing-expected`: the record is in scope but an expectChange field did not change.
  Report-style outputs get a line diff.
- *Coverage (P1):* compile with `-ftrace`, run with tracing on, and report the paragraphs executed per run.
- *Output:* a summary (records compared, unchanged, expected, unexpected, missing) and a drill-down table.
- *AC:* the "naive" scenario patch yields ≥ 1 `missing-expected` in FORM16. The reference patch yields 0
  unexpected and 0 missing. Both checks run headless in `pnpm demo:verify`.

### FR-14 Review and approval
- Approve is enabled only when: compile succeeded, characterization ran, and the developer has acknowledged
  any unexpected or missing diffs. Approval applies the edits to the working copy and writes a **Change
  Evidence Report** (`.cobalt/evidence/<id>.md` + `.json`): request, intent, impact, diff, compile log,
  characterization summary, model and provider used, and timestamps.
- *AC:* the evidence report opens from the UI. A "Reset demo workspace" control restores the baseline.

### FR-15 AI status and budget
- The header shows provider, active model, a per-model tokens-per-minute gauge, the cache-hit indicator, and
  the queued/waiting countdown on a 429.

---

## 4. Non-functional requirements
- **Performance:** index the demo repo in < 3 s. Full job-chain characterization (baseline + candidate,
  ~60 records) in < 10 s. First streamed token in < 2 s when a model has budget.
- **Reliability:** deterministic core (parser, graph, impact, compile, tests) works with **no AI available**.
  The AI layer degrades gracefully: fallback models, cache, then a clear "AI unavailable" state; never fake output.
- **Truthfulness:** no hard-coded AI responses. Cached responses are real past responses, labelled with model
  and timestamp. Compiler output is always shown verbatim. Reference patches are test fixtures only and are
  never presented as AI output.
- **Security:** API keys server-side only (`.env`). The server binds to `127.0.0.1`. Workspace paths are
  confined. Candidate programs run with a timeout in temp dirs after a static denylist check.
- **Privacy:** a banner states that code is sent to the configured provider (Groq). The provider can be
  switched to a local OpenAI-compatible endpoint (e.g. Ollama) for no-egress use (P2-ready).
- **Maintainability:** TypeScript strict mode. The pure analysis core lives in its own package with unit tests.
  Shared types. No component over ~300 lines.
- **Scalability (stated, not built):** in-memory index fits repos of up to a few hundred programs. Beyond that:
  SQLite-persisted graph, incremental indexing, optional embeddings.
- **Reproducibility:** pinned Node and pnpm versions, lockfile, `pnpm demo:verify` as a single headless check,
  a Docker image with GnuCOBOL (P1).

---

## 5. Final technology stack

| Layer | Choice | Why | Alternatives rejected |
|---|---|---|---|
| Language | **TypeScript (strict)** everywhere | One language for UI, API and analyzer; shared types; the team knows it | Python (second toolchain; system Python is 3.9) |
| Monorepo | **pnpm workspaces** | Already installed; clean package boundaries for 3 parallel coders | Nx/Turbo (overhead) |
| Frontend | **React 18 + Vite + Tailwind CSS** | Fast DX, team familiarity | Next.js (SSR not needed) |
| Editor | **Monaco** (`@monaco-editor/react`, bundled locally) + custom column-aware COBOL tokenizer (see D21) | Diff editor, decorations for diagnostics and citations | CodeMirror (weaker diff view) |
| Graph UI | **React Flow (@xyflow/react) + dagre** layout | Interactive, quick to style, good highlighting | Cytoscape (heavier styling), D3 (time) |
| Icons and fonts | **lucide-react**; **@fontsource** packages (Atkinson Hyperlegible Next, Barlow Semi Condensed, JetBrains Mono), self-hosted (see D23) | One consistent icon set; legible faces that load offline with no CDN | Unicode glyphs (inconsistent, read as emoji); Google Fonts CDN (network at demo time) |
| Backend | **Node 22 + Express 5** | Familiar, minimal, enough for ~12 routes | Fastify/Hono (marginal gains); serverless (cobc needs a host) |
| Streaming | **Server-Sent Events** | One-way token stream and pipeline stage events; trivial on both ends | WebSockets (bidirectional not needed) |
| Validation of payloads | **zod** | Runtime checks of LLM JSON and API inputs | ajv (more verbose) |
| COBOL parsing | **Custom preprocessor + structural analyzer** (in `packages/core`) | Handles COPY/REPLACING with source maps and fixed format; fully under our control | Tree-sitter COBOL (no COPY expansion, grammar maturity, native build risk); ProLeap (JVM, setup time) |
| Code intelligence | **In-memory symbol table + typed graph** (JSON snapshot cache) | Small repos; zero services | Neo4j/graph DB (overkill); SQLite (P2 for scale) |
| Lexical search | **MiniSearch** | In-memory BM25-style search with prefix/fuzzy | Lunr (unmaintained); vector DB (see §9) |
| Compiler / runtime | **GnuCOBOL 3.2** (`brew install gnucobol`) | Real compile, run and trace; the backbone of validation | None for open-source COBOL |
| LLM access | **`openai` npm SDK against OpenAI-compatible endpoints**, behind our `LlmProvider` interface | Groq is OpenAI-compatible; the same client covers OpenRouter, Ollama, etc. | Vercel AI SDK (extra abstraction, churn risk); vendor SDK lock-in |
| LLM provider | **Groq (free tier)** — `openai/gpt-oss-120b` primary | See §9 | — |
| Tests | **Vitest** (+ Supertest for API) | Fast, TS-native | Jest |
| Formatting | **Prettier + `tsc --noEmit`** | Cheap consistency | Full ESLint config (time); add later |
| Packaging | Native dev on macOS; **Docker image (P1)** with Debian GnuCOBOL | Reproducible for teammates on other OSes | Docker Compose with several services (only one service exists) |
| Deployment | **Local laptop** for the demo | No cold starts, no public endpoint spending free-tier tokens | Render (spin-down, extra work) |

---

## 6. System architecture

### 6.1 Overview
```mermaid
flowchart LR
  subgraph Web["apps/web — React + Monaco + React Flow"]
    UI[Workspace UI<br/>Explorer · Editor · Panels · Graph]
  end
  subgraph Server["apps/server — Node + Express"]
    API[REST + SSE routes]
    WS[Workspace manager<br/>baseline · working · candidates]
    AI[AI layer<br/>LlmProvider · governor · cache · prompts]
    VAL[Validation<br/>cobc runner · diagnostics]
    CHAR[Characterization<br/>job runner · layout diff · classifier]
  end
  subgraph Core["packages/core — pure TS, no network"]
    PRE[Preprocessor<br/>COPY/REPLACING + source map]
    PAR[Structural parser]
    SYM[Symbol table + PIC decoder]
    GR[Code graph]
    IMP[Impact + hazards]
    RET[Retrieval<br/>MiniSearch + graph expansion<br/>ContextPack builder]
    FMT[COBOL formatter]
    LAY[Record layout + constant-table decoder]
  end
  COBC[(GnuCOBOL cobc<br/>+ compiled job steps)]
  LLM[(Groq API<br/>OpenAI-compatible)]
  FS[(.cobalt/ workspaces · cache · evidence)]
  UI <-->|HTTP + SSE| API
  API --> WS & AI & VAL & CHAR
  WS --> PRE --> PAR --> SYM --> GR --> IMP
  GR --> RET
  AI --> RET
  AI --> LLM
  AI --> FMT
  VAL --> COBC
  CHAR --> COBC
  CHAR --> LAY
  WS --> FS
  AI --> FS
```

### 6.2 Component responsibilities
- **packages/core:** all analysis logic. Pure functions over file contents. No network, no child processes.
  This is the heart of the technical claim and the most tested package.
- **apps/server:** owns the filesystem, child processes (`cobc`, compiled programs), the LLM calls and the
  HTTP surface. Thin orchestration over core.
- **apps/web:** presentation and interaction only. It never holds API keys and never calls the LLM directly.

### 6.3 Change pipeline (sequence)
```mermaid
sequenceDiagram
  actor Dev
  participant UI
  participant S as Server
  participant C as Core
  participant L as Groq
  participant G as GnuCOBOL
  Dev->>UI: Change request (NL)
  UI->>S: POST /api/change/intent
  S->>C: retrieve + impact(seed from request terms)
  S->>L: intent prompt (strict JSON)
  L-->>S: IntentSpec
  S-->>UI: IntentSpec + ImpactReport (editable)
  Dev->>UI: Confirm intent → Propose
  UI->>S: POST /api/change/propose
  S->>C: ContextPack(affected code + hazards)
  S->>L: proposal prompt (strict JSON)
  L-->>S: edits[]
  S->>C: verify anchors → apply → format
  S-->>UI: Proposal diff
  Dev->>UI: Validate
  UI->>S: POST /api/change/validate (SSE)
  S->>G: cobc build candidate
  alt compile errors (AI proposal)
    S->>L: repair prompt (≤2 attempts)
  end
  S->>G: run job chain baseline + candidate
  S->>C: parse outputs via layouts → field diff → classify vs intent
  S-->>UI: stage events + results
  Dev->>UI: Approve
  S->>S: apply to working copy + evidence report
```

### 6.4 Communication
- REST (JSON) for queries and commands. **SSE** for `/api/explain` (tokens) and `/api/change/validate`
  (stage events: `apply`, `format`, `compile`, `repair`, `run-baseline`, `run-candidate`, `diff`, `done`).
- Vite dev server proxies `/api` to Express on `127.0.0.1:8787`.

### 6.5 Validation architecture
- Each validation creates `.cobalt/runs/<runId>/{baseline,candidate}/` with copied sources, `build/` and `io/`.
- The baseline build is cached by content hash, so only the candidate rebuilds.
- Child processes: `execFile` (no shell), timeout of 10 s per step, environment cleared except `PATH`, `DD_*`
  and `COB_*`, cwd set to the run dir.
- Static denylist before running candidate code: `CALL "SYSTEM"`, `CALL "CBL_DELETE_FILE"`, `CALL "C$…"` and
  similar file/OS routines. A hit blocks execution with an explanation.

---

## 7. Repository structure
```
cobalt-assist/
├── plan.md                      # this document
├── CLAUDE.md                    # Claude Code project instructions
├── README.md                    # quick start (expanded in Phase 6)
├── .env.example                 # GROQ_API_KEY=, model list, budgets (no secrets)
├── .gitignore                   # node_modules, dist, .env, .cobalt/, build artefacts
├── package.json                 # root scripts: dev, test, demo:verify, typecheck
├── pnpm-workspace.yaml
├── packages/
│   └── core/                    # pure analysis engine (no I/O beyond what callers pass in)
│       ├── src/
│       │   ├── lang/LanguageAdapter.ts   # interface (COBOL now, FORTRAN later)
│       │   ├── cobol/
│       │   │   ├── source.ts             # fixed-format line model, indicators, areas
│       │   │   ├── preprocess.ts         # COPY/REPLACING expansion + source map
│       │   │   ├── tokenize.ts
│       │   │   ├── parse-data.ts         # DATA DIVISION → DataItem tree, PIC decode
│       │   │   ├── parse-procedure.ts    # paragraphs, statements, reads/writes
│       │   │   ├── layout.ts             # byte layout, record decode, constant tables
│       │   │   └── format.ts             # column-rule formatter
│       │   ├── graph/{build.ts,types.ts}
│       │   ├── impact/{impact.ts,hazards.ts}
│       │   ├── retrieval/{search.ts,context-pack.ts,tokens.ts}
│       │   ├── testing/{boundary.ts,diff.ts,classify.ts,predicate.ts}
│       │   └── index.ts
│       └── test/                # unit + snapshot tests against demo-repo
├── apps/
│   ├── server/
│   │   └── src/
│   │       ├── index.ts                  # Express app, binds 127.0.0.1
│   │       ├── config.ts                 # env parsing (zod)
│   │       ├── routes/{repo,files,graph,impact,explain,change,ai}.ts
│   │       ├── workspace/manager.ts      # baseline/working/candidate copies, reset
│   │       ├── cobc/{runner.ts,diagnostics.ts,denylist.ts}
│   │       ├── characterize/{job-runner.ts,harness.ts}
│   │       ├── ai/
│   │       │   ├── provider.ts           # LlmProvider interface
│   │       │   ├── openai-compatible.ts  # Groq/OpenRouter/Ollama via `openai` SDK
│   │       │   ├── governor.ts           # per-model TPM/RPM budget, fallback, 429 handling
│   │       │   ├── cache.ts              # content-addressed response cache
│   │       │   ├── prompts/{explain,intent,propose,repair}.ts
│   │       │   └── verify.ts             # citation + identifier verification
│   │       ├── evidence/report.ts
│   │       └── sse.ts
│   └── web/
│       ├── PRODUCT.md                     # product truth for the design work (D24)
│       ├── DESIGN.md                      # visual system derived from the shipped UI (D24)
│       ├── .impeccable/                   # design.json, direction contract (surfaces/); runtime dirs ignored
│       └── src/
│           ├── App.tsx                    # shell: panes, overlays below 1280px, wiring
│           ├── api/                       # typed client + SSE helper
│           ├── components/{Header,Explorer,Editor,ColumnRuler,GraphView,SidePanel,ExplainPanel,
│           │               ImpactPanel,DataDictionary,StatusBar,Shell,Markdown}.tsx
│           ├── components/{explain,impact,map}/   # Evidence, HazardRow, WhyPath, MapNode, MapLegend
│           ├── ui/                        # primitives: Button, IconButton, Tooltip, Tabs, Field, Splitter,
│           │                              #   EmptyState, ErrorNote, Feedback, Chart (chart header, status cell)
│           ├── theme/{palette,prefs}.ts   # light/dark tokens, theme + large-text preference (D24)
│           └── monaco/{cobol-language,themes,columns}.ts  # tokenizer (D21), editor themes, column zones
├── demo-repo/                   # the COBOL payroll system under analysis (see §10)
│   ├── cobalt.json              # manifest: paths, build, job chain, keys, input builder
│   ├── src/{PAYROLL,TAXCALC,FORM16,PAYRPT}.cbl
│   ├── copybooks/{EMPREC,PAYREC,TAXSLAB}.cpy
│   ├── data/EMPLOYEES.dat
│   └── scenarios/budget-2027/
│       ├── request.md           # the change request text used in the demo
│       ├── naive.patch          # "developer's draft": copybook-only edit (fixture)
│       └── reference.patch      # correct change — TEST FIXTURE ONLY, never shown as AI output
├── scripts/
│   ├── demo-verify.ts           # headless end-to-end check (no LLM)
│   └── check-env.ts             # verifies cobc, node, env vars
└── docs/
    └── demo-script.md           # copy of §17 with timings and talking points
```
`.cobalt/` (git-ignored) holds workspaces, runs, the AI cache and evidence reports.

---

## 8. Data model and processing

### 8.1 Core types (abridged, `packages/core/src/**/types.ts`)
```ts
type Origin = { file: string; line: number };               // physical source line (program or copybook)
interface ExpandedLine { text: string; origin: Origin; copyChain: string[] }

interface PicInfo { kind: 'numeric'|'alphanumeric'|'numeric-edited'|'alphabetic';
  intDigits: number; decDigits: number; signed: boolean; length: number /* bytes, DISPLAY */ }
interface DataItem { id: string /* PROGRAM::QUAL-NAME */; name: string; level: number;
  pic?: PicInfo; usage: 'DISPLAY'|'COMP'|'COMP-3'; value?: string; occurs?: { max: number; indexedBy?: string[] };
  redefines?: string; parent?: string; children: string[]; conditions: {name: string; values: string[]}[];
  origin: Origin; offset?: number; size?: number }
type StmtKind = 'MOVE'|'COMPUTE'|'ADD'|'SUBTRACT'|'MULTIPLY'|'DIVIDE'|'IF'|'EVALUATE'|'PERFORM'|'CALL'
  |'OPEN'|'READ'|'WRITE'|'CLOSE'|'DISPLAY'|'GOTO'|'STOP'|'GOBACK'|'OTHER';
interface Stmt { kind: StmtKind; text: string; reads: SymRef[]; writes: SymRef[]; literals: string[];
  performs?: {from: string; thru?: string; varying?: {index: SymRef; until: string}}; call?: {target: string; dynamic: boolean; using: SymRef[]};
  origin: Origin }
interface Paragraph { id: string; name: string; section?: string; range: [Origin, Origin]; stmts: Stmt[] }
interface Program { id: string; file: string; copies: {name: string; replacing?: [string,string][]; origin: Origin}[];
  fileDefs: {select: string; assign: string; record: string}[]; data: DataItem[]; linkage: string[];
  usingParams: string[]; paragraphs: Paragraph[] }
type NodeKind = 'program'|'copybook'|'paragraph'|'data'|'filedef'|'dataset';
type EdgeKind = 'INCLUDES'|'DEFINES'|'CHILD_OF'|'REDEFINES'|'PERFORMS'|'CALLS'|'READS_FIELD'|'WRITES_FIELD'
  |'DATAFLOW'|'READS_FILE'|'WRITES_FILE'|'CONTAINS'|'RECORD_OF'|'BOUND_TO';   // last three added in Gate 4
interface Edge { from: string; to: string; kind: EdgeKind; origin?: Origin; meta?: Record<string, unknown> }
interface Hazard { kind: 'HARDCODED_TABLE_BOUND'|'TRUNCATION_RISK'|'DYNAMIC_CALL'|'REDEFINES_ALIAS';
  severity: 'high'|'medium'|'low'; origin: Origin; message: string; related: string[] }
interface ImpactReport { seed: string[]; affected: Record<NodeKind, {id: string; why: Edge[]}[]>; hazards: Hazard[] }
interface ContextPack { task: string; items: {ref: string; label: string; text: string; tokens: number}[];
  totalTokens: number; dropped: string[] }
interface IntentSpec { description: string; scope: Predicate[]; expectChange: {dataset: string; fields: string[]}[] }
type Predicate = { dataset: string; field: string; op: '>'|'>='|'<'|'<='|'='|'!='; value: number|string };
interface FieldDiff { field: string; before: string; after: string }
interface RecordResult { dataset: string; key: string; status: 'unchanged'|'expected'|'unexpected'|'missing-expected'|'added'|'removed'; diffs: FieldDiff[] }
```

### 8.2 Processing pipeline
1. **Load** `cobalt.json` → program files, copybook paths, job steps.
2. **Preprocess:** read the fixed-format line model (strip cols 1–6 and 73–80, keep indicator), drop comments,
   join continuations, expand COPY (with REPLACING on tokens and pseudo-text), and record origin and copy chain
   per line.
3. **Parse data:** level-number stack → tree; PIC decoder (`9`, `V`, `S`, `X`, `A`, `Z`, `.`, `,`, repeats
   `9(7)`); compute DISPLAY byte offsets and sizes (OCCURS multiplies, REDEFINES shares the offset).
4. **Parse procedure:** tokenise (strings, figurative constants, periods), split paragraphs by Area-A names,
   split statements by verb keywords with END-* and scope terminators, and extract reads/writes/performs/calls.
5. **Symbols:** resolve references (qualification `OF/IN`, subscripts `X(I)`), program-local scope, LINKAGE
   mapped to CALL USING positions.
6. **Graph:** emit nodes and edges. DATAFLOW edges from MOVE src→dst, COMPUTE/arith operands→target,
   CALL arg↔param.
7. **Index:** MiniSearch documents per paragraph and data item, with split identifiers and comments.
8. **Snapshot:** cache the JSON keyed by a hash of all source files.

### 8.3 Impact algorithm
BFS from seed nodes over edge kinds by phase:
`INCLUDES⁻¹` (who includes the copybook) → `DEFINES` (fields in it) → `DATAFLOW*` forward (bounded, with
visited set) → `CALLS` USING mapping → fields that belong to FD records → `WRITES_FILE` dataset →
`READS_FILE` downstream programs. Each reached node stores its predecessor edge, which gives the "why" path.
Hazard detectors run over statements in affected paragraphs. `HARDCODED_TABLE_BOUND` matches
`PERFORM VARYING i … UNTIL i > <literal n>` or `IF i > n` where `i` indexes/subscripts a table with
`OCCURS n`.

### 8.4 Characterization data flow
`cobalt.json` declares per job step: executable sources, input/output datasets (DD names), the record copybook
or FD for each dataset, the key field, and an **input builder** (which input fields to set from a generated
value, e.g. `EMP-BASIC-MONTHLY = annual/12`). Boundary generator: decoded constant tables + IF/EVALUATE
literals → threshold values → synthetic input records appended to the sample data.

---

## 9. AI and retrieval architecture

### 9.1 Provider choice: Groq (free tier), provider-independent
Facts from Groq docs (fetched 2026-12-11; per-account limits must be confirmed at
console.groq.com/settings/limits):

| Model | Status | Context | Tools | Strict JSON schema | Prompt cache | Role in CobaltAssist |
|---|---|---|---|---|---|---|
| `openai/gpt-oss-120b` | Production | 131K | Yes (no parallel) | Yes | Yes (auto, 50% off, not counted to limits) | **Primary**: explain, intent, propose, repair |
| `qwen/qwen3.8-27b` | Preview | 131K | Yes (parallel) | Yes | No | **Fallback 1** (separate per-model budget) |
| `openai/gpt-oss-20b` | Production | 131K | Yes | Yes | Yes | **Fallback 2** / cheap tasks (identifier glosses) |
| `llama-3.3-70b-versatile`, `llama-3.1-8b-instant` | Shutdown date 2026-08-16 per deprecations page | — | — | — | — | **Do not use** |

**Verified on the team's account (Gate 5, `pnpm ai:check`):** all three models are available, each with **8,000 tokens/min
and 1,000 requests/day**. Groq admits a request against input tokens **plus `max_completion_tokens`** (a 143-token call
reduced the remaining budget by 411 with max 300), so the governor reserves input + max output, and every task shrinks its
context pack until that sum fits (`fitToBudget`).

Constraints that shape the design:
- **Free tier ≈ 30 RPM, ~8K TPM, ~200K TPD, ~1K RPD per model.** One call with real context uses most of a
  minute's budget.
- **Strict structured output cannot be combined with streaming or tools.** So explanations stream as
  Markdown, while intent, proposal and repair calls use non-streamed strict `json_schema`.
- Reasoning tokens count toward output, so we set `reasoning_effort: low` for explanations and `medium` for
  proposals and repairs, with `include_reasoning: false`.
- OpenAI-compatible base URL `https://api.groq.com/openai/v1`. Unsupported fields (`logprobs`, `n>1`,
  `messages[].name`) are never sent.

**Why not an agentic tool-use loop?** Under 8K TPM, a multi-turn tool loop would hit 429s within a minute and
behave unpredictably on stage. Instead, **our deterministic graph does the retrieval and the LLM is called
once per task with a tight context pack.** This is cheaper and auditable, and it is also the technically
stronger argument: the facts come from analysis, and the model only does language.

### 9.2 `LlmProvider` interface
```ts
interface LlmProvider {
  id: string;                                    // 'groq', 'openrouter', 'ollama', …
  streamText(req: ChatRequest): AsyncIterable<string>;
  completeJson<T>(req: ChatRequest, schema: JsonSchema, validate: (x: unknown) => T): Promise<T>;
}
```
Configured through env: `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODELS` (ordered fallback list), budgets. Switching to
OpenRouter or a local Ollama is a config change. An Anthropic adapter is a ~80-line addition if access appears.

### 9.3 Budget governor and fallback
- Per model: a sliding 60 s window of estimated tokens (chars/3.5 + 15% margin) and requests, synced from
  `x-ratelimit-remaining-tokens` and `-requests` headers.
- Before a call: pick the first model in `LLM_MODELS` with budget for `estimatedInput + maxOutput`.
  Otherwise wait for the earliest-freeing model; the UI shows "waiting 23 s for budget".
- On a 429: honour `retry-after`, mark the model cooling, and move to the next model.
- Default budgets: context pack ≤ **3,000 tokens** (shrunk automatically to fit), `max_completion_tokens` 1,200 (explain)
  and 3,000 (propose/repair: gpt-oss reasoning tokens count as output). All configurable via env.

### 9.4 Response cache
- Key = sha256(provider, model, prompt version, messages, schema). Stored in `.cobalt/ai-cache/`.
- A cache hit is labelled in the UI ("cached response · gpt-oss-120b · 14:05"). It is a genuine past response,
  never authored by hand.
- Use: rehearsals and demo resilience. A "bypass cache" toggle forces a live call.

### 9.5 Retrieval: structure-aware hybrid (lexical + graph)
1. Seeds: explicit selection (file range or symbol), or MiniSearch top-k for NL questions.
2. Graph expansion (bounded): referenced data-item definitions with copybook origin; decoded constant tables;
   PERFORM callees one level deep; CALL partner with USING mapping; impact hazards.
3. Packing: ranked by relevance (seed > direct refs > neighbours), trimmed to the token budget, with dropped
   items listed in the UI ("context trimmed: 3 items").
4. Each item is rendered with a stable ref label (`TAXCALC.cbl:120-148`) that the model must cite.

### 9.6 Hallucination controls
- The system prompt requires: answer only from the provided context; cite `[[FILE:START-END]]`; say "not in
  context" otherwise.
- **Citation verification:** each citation must match a context item's file and fall within its range. Failing
  citations are rendered ⚠.
- **Identifier verification:** COBOL-shaped tokens (`[A-Z0-9]+(-[A-Z0-9]+)+`) not in the symbol table are
  highlighted as unknown.
- **Edit verification:** anchors must match the source exactly. Replacements are formatted and compiled. The
  behaviour is proven by characterization against the declared intent.
- Deterministic data (PIC meaning, defined-in, who-writes) is always shown from analysis, never generated.

### 9.7 Prompts (versioned in `apps/server/src/ai/prompts/`)
- `explain.v1`: role, rules, context pack, question → Markdown with citations.
- `intent.v1`: change request + output dataset schemas (fields from layouts) + decoded tables →
  `IntentSpec` (strict schema).
- `propose.v1`: request + intent + impact (incl. hazards) + context pack → `{rationale, edits[], citations[]}`.
- `repair.v1`: previous edits + cobc diagnostics + offending lines → corrected edits.

---

## 10. Demonstration dataset (`demo-repo/`)

A small but realistic Indian payroll batch, fixed-format COBOL, GnuCOBOL-compatible, LINE SEQUENTIAL files.
Tax figures are **modelled on the new-regime slabs and are illustrative**. The "Budget 2027" change is
**hypothetical**.

### 10.1 Programs and copybooks
| File | Role | Key details |
|---|---|---|
| `copybooks/EMPREC.cpy` | Employee master record | EMP-ID, EMP-NAME, PAN, DEPT, MONTHLY BASIC/HRA/SPECIAL |
| `copybooks/PAYREC.cpy` | Payslip output record | EMP-ID, DEPT, GROSS-ANNUAL, TAXABLE-ANNUAL, TAX-ANNUAL, CESS, TDS-MONTHLY, NET-MONTHLY |
| `copybooks/TAXSLAB.cpy` | Tax constants | `TAX-SLAB-VALUES` (VALUE FILLERs) **REDEFINED** as `TAX-SLAB OCCURS 7 INDEXED BY SLAB-IX` (LOWER, RATE); `TAX-SLAB-COUNT VALUE 7`; STD-DEDUCTION 75000; REBATE-LIMIT 1200000; CESS-RATE 0.04 |
| `src/PAYROLL.cbl` | Monthly batch driver | Reads EMPLOYEES, computes gross, `CALL 'TAXCALC' USING …`, writes PAYSLIPS |
| `src/TAXCALC.cbl` | Tax subprogram | Slab loop **bounded by `TAX-SLAB-COUNT`** (good practice), rebate, cess, monthly TDS (ROUNDED) |
| `src/FORM16.cbl` | Year-end annual tax statement | Recomputes annual tax with its own slab loop, hard-coding the bound **`7` in two places** (`UNTIL SLAB-IX > 7`, `IF SLAB-IX < 7`): the trap. Output layout `F16-REC` is defined inline in the FD, not in a copybook |
| `src/PAYRPT.cbl` | Department summary report | Reads PAYSLIPS, totals per DEPT, writes DEPTRPT (print-style lines) |
| `data/EMPLOYEES.dat` | 20 sample employees | Spread across all slabs, including rebate edge and > ₹30L earners |

Job chain in `cobalt.json`: `PAYROLL(+TAXCALC)` EMPLOYEES→PAYSLIPS · `PAYRPT` PAYSLIPS→DEPTRPT ·
`FORM16` EMPLOYEES→FORM16OUT. Simplifications (documented): no HRA exemption, no marginal relief,
no surcharge.

### 10.2 Change scenario: "Budget 2027" (hypothetical)
*"Introduce a new 35% slab for taxable income above ₹30,00,000; slabs below are unchanged."*
- **Developer's draft (`naive.patch`)**: the obvious edit, made only in `TAXSLAB.cpy` (add FILLER pair,
  `OCCURS 8`, `TAX-SLAB-COUNT 8`). It **compiles cleanly**. PAYROLL output changes correctly for > ₹30L
  employees. **FORM16 does not change** because of the hard-coded `7`, so annual statements disagree with
  monthly TDS.
- CobaltAssist's **impact analysis flags the FORM16 hazard before any edit**. Characterization reports
  `missing-expected` for FORM16 records in scope.
- **Correct change** (what the AI proposal should produce, and what `reference.patch` encodes for tests):
  the copybook edit **plus** FORM16 changed to use `TAX-SLAB-COUNT`.
- Expected characterization result for the correct change: only in-scope records change, only in
  TAX-ANNUAL/CESS/TDS-MONTHLY/NET-MONTHLY and FORM16 tax fields. 0 unexpected, 0 missing.

### 10.3 Test inputs and expected outputs
- Sample: `EMPLOYEES.dat` (20 records). Boundary: generated from decoded slabs (thresholds ±1 rupee,
  rebate limit ±1, the new ₹30L threshold).
- Boundary inputs (Gate 3): `cobalt.json` → `boundaryInputs` takes thresholds from the decoded `TAX-SLAB` table and
  `TAX-REBATE-LIMIT`. Thresholds that differ only in formatting are merged, and the **union of baseline and candidate**
  thresholds is used, so a new slab such as ₹30L is tested too. Each threshold *t* gets three records at *t* − ₹1,200,
  *t* and *t* + ₹1,200 annual taxable income (monthly basic = floor((t + 75,000 ± 1,200)/12)). The "at" point is floored
  so it never lands just above *t*, where a sub-paisa tax change would round away and be misread as missing-expected.
  That gives 8 thresholds → 24 records (44 employees in total per run).
- Golden outputs: produced by **actually running** the baseline with cobc in Phase 1, reviewed by a human
  against hand calculations for 4 representative employees (recorded in `demo-repo/README.md`), then
  committed under `demo-repo/expected/`.

---

## 11. User interface and experience

### 11.1 Layout (single page; light and dark themes; Large text for recording)
Visual direction "Coach chart" (DESIGN.md): every deterministic result is issued as a prepared chart, like the
reservation chart on an Indian Railways coach: a header block (what, from what, analyser or model, time), then rows
in fixed columns with a status cell. Light is the default theme because the demo is a compressed screen recording.
```
┌ ▤ CobaltAssist  demo-payroll 4 PGM · 3 CPY · 22 PARA · 161 DATA · 610 EDGES   [CHART PREPARED 10:24]  cobc · AI  ☼☾▭ Aa ▥ ┐
├──────────────┬─────────────────────────────────────────────────┬───────────────────────────────────────┤
│ EXPLORER     │ tabs: TAXSLAB.cpy ×                             │ EXPLAIN | IMPACT | DATA DICTIONARY    │
│ search label │ column ruler: SEQ · 7 · A · AREA B 12–72 · ID   │ Impact chart header: Affected /       │
│ Programs     │ EDITOR (Monaco, read-only): hazard hatch,       │   Programs / Hazards                  │
│ Copybooks    │   impact bars, hover dictionary card            │ Hazards first, then affected groups   │
│ Datasets     ├─────────────────────────────────────────────────┤   with status cells and why-paths     │
│              │ DEPENDENCY MAP + legend: seed reversed, hazard  │                                       │
│              │   hatched, affected outlined, rest muted        │                                       │
├──────────────┴─────────────────────────────────────────────────┴───────────────────────────────────────┤
│ status bar: file · Ln, Col · column zone · read-only · provenance legend (analyser fact / model text)   │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```
Explorer, side panel and map are resizable (pointer or arrow keys, sizes saved) and collapsible. Below 1280px the
explorer and side panel become overlays that start closed; nothing overflows the page at 375px.

### 11.2 Panels
- **Explain:** labelled question box with suggestions; streamed answer; citation chips with icon, text and colour
  (confirmed / not confirmed / checking); a checks chart (citations confirmed, unknown identifiers, verdict), the
  live/CACHED label with model and timestamp, and a "context sent to the model" disclosure with token counts.
- **Impact:** seed picker (current symbol, copybook or selection); grouped affected list with "why" path
  breadcrumbs; hazards at the top in red with jump links; "highlight on map" toggle.
- **Change:** request textarea → intent card (editable predicate and fields) → Propose → diff view, rationale,
  citations, attempts log → Validate.
- **Tests:** stage timeline (live SSE): apply · format · compile (real log, expandable) · run baseline ·
  run candidate · diff. Summary chips: `unchanged 80 · expected 5 · unexpected 0 · missing 4`. Record table
  with expandable field diffs (before → after, coloured by classification). Approve button with gating reasons.
- **Data dictionary card:** on hover or symbol click. Decoded PIC, origin, 88-levels, readers and writers,
  decoded table rows.

### 11.3 Key interactions
- Click a citation → editor reveals the range. Click a map node → open the file. Click a hazard → jump to the line.
- "Load developer draft" (Change panel) loads `scenarios/*/naive.patch` into a staged candidate, labelled
  as a prepared developer edit.
- "Reset demo workspace" in the header menu.

---

## 12. Security and risk management
| Risk | Mitigation |
|---|---|
| API key exposure | `.env` only (git-ignored); `.env.example` without values; key read server-side; never logged or sent to the browser |
| Source code sent to a third party | Banner naming the provider; config to point at a local endpoint; only the demo repo is used in the demo |
| Executing AI-generated code | Static denylist; `execFile` without shell; timeout; cleared env; temp run dirs; server bound to localhost; Docker option (P1) |
| Path traversal via file APIs | All paths resolved against the workspace root and rejected if outside |
| Unsafe modifications | Never write to the baseline; candidates in sandboxes; approval gate; evidence report; reset |
| Free-tier 429 / daily exhaustion on stage | Governor and fallback chain across 3 models; cache; each developer uses their **own** Groq key during development; a fresh key/org reserved for demo day; deterministic features work without AI |
| LLM produces a wrong or uncompilable edit live | Repair loop (≤2), manual edit path, validation still proves correctness; presenter narrates honestly |
| GnuCOBOL version drift (3.2 brew vs Debian 3.1.x) | Pin and record `cobc --version` in the evidence report; test the dataset on both in P1 |
| Preview model withdrawn | Model list in env; fallback skips unavailable models (404 → disabled for session) |
| Parser gaps on unseen code | Unparsed statements kept as `OTHER` and shown; unresolved symbols listed; scope stated in Known limitations |

---

## 13. MVP scope and prioritisation

**P0 — mandatory for the demo**
- Ingestion; COPY/REPLACING with source map; fixed-format structural parser for the demo constructs;
  PIC decode; symbol table.
- Graph and program-level map with impact highlight.
- Deterministic impact analysis with "why" paths, plus the `HARDCODED_TABLE_BOUND` and `TRUNCATION_RISK`
  hazards.
- Constant-table decoding; data dictionary card.
- MiniSearch + graph context packs; streamed explanation with citation and identifier verification.
- Intent spec and change proposal via Groq (strict JSON), anchor verification, COBOL formatter.
- cobc compile with diagnostics mapped to the editor; repair loop (≤2).
- Characterization: job-chain runs, layout-aware field diff, intent classification, boundary inputs.
- Approval and evidence report (Markdown); reset workspace.
- Budget governor, fallback, cache, AI status header.
- Demo dataset, `naive.patch`, `reference.patch`; `pnpm demo:verify`.

**P1 — important if time allows (in this order)**
1. Paragraph coverage via `-ftrace`.
2. ~~`cobc -E` cross-check test for the preprocessor.~~ **Done in Gate 2** (`tests/cobc-preprocess.test.ts`): token streams match `cobc -E` for all demo programs.
3. Paragraph-level PERFORM flow view.
4. AI one-line purpose for data items.
5. Docker image with GnuCOBOL.
6. `DYNAMIC_CALL` / `REDEFINES_ALIAS` hazards.
7. Cross-program invariants (e.g. PAYROLL monthly TDS × 12 ≈ FORM16 annual tax).
8. Git commit on approve.

**P2 — future**
- FORTRAN adapter (gfortran).
- Dialect packs (IBM Enterprise COBOL, Unisys ClearPath COBOL74/85).
- JCL parsing instead of a manifest.
- COMP-3 and other binary layouts in diff.
- Free-format source.
- SQLite-persisted graph and incremental indexing.
- Local embeddings.
- Anthropic/Claude adapter.
- Multi-user.
- CI mode (`cobalt verify` in pipelines).
- EXEC SQL/CICS awareness.

---

## 14. Implementation roadmap: gated execution

The work is split into 10 phases grouped into **8 gates**. Each gate holds at most two closely related phases.
Gates run one at a time. Each one ends with tests that were actually run, a progress report, and **explicit approval**
before the next gate starts. Characterization (G3) deliberately comes before the procedure parser (G4), so the core
claim, "it compiles but is still wrong, and we can prove it", works without AI or UI as early as possible.

| Gate | Phases | Estimate | Milestone |
|---|---|---|---|
| **G1** | 1. Foundations and environment checks + 2. Demo COBOL dataset and golden outputs | ~2 h | **M1: the COBOL baseline runs** |
| **G2** | 3. Core I: source model, COPY/REPLACING + source map, data division, PIC, layouts, constant tables | ~1.5 h | — |
| **G3** | 4. Validation and characterization engine (server skeleton, cobc runner, diagnostics, denylist, job runner, layout diff, classifier, boundary inputs, evidence, `demo:verify`) | ~2 h | **M2: a working proof without AI** |
| **G4** | 5. Core II: procedure parser, symbols, graph, impact + hazards, search + context packs, formatter | ~2 h | **M3: impact analysis flags FORM16** |
| **G5** | 6. Server API (read-only routes) + Groq AI layer (provider, governor, cache, prompts, verification, explain/intent/propose/repair) | ~1.5–2 h | **M4: AI answers checked against the code** |
| **G6** | 7. UI I: shell, explorer, Monaco + COBOL, map, data dictionary, Impact and Explain panels | ~1.5–2 h | — |
| **G7** | 8. UI II: change request, intent card, diff, validation timeline, tests table, approval, AI status, reset | ~1.5–2 h | **M5: the full demo flow works in the UI** |
| **G8** | 9. Integration and rehearsal + 10. P1 extras (time-boxed) | ~1.5–2 h | **M6: ready for the demo** |

### 14.1 Acceptance criteria per gate
- **G1:** `pnpm check:env` passes. All demo programs compile with `cobc -x -Wall` without errors. Golden outputs come
  from real runs. Four employees match hand calculations. `naive.patch` changes PAYROLL outputs but not FORM16.
  `reference.patch` changes both. Spike findings are recorded in §20.
- **G2:** the TAXSLAB table decodes to 7 rows. Copybook items report their copybook origin line. Unit tests cover REPLACING,
  PIC decoding and layout offsets.
- **G3:** `pnpm demo:verify` passes. Naive gives ≥ 1 missing-expected in FORM16. Reference gives 0 unexpected and 0 missing.
  A forced syntax error is parsed to the correct line.
- **G4:** the index snapshot is stable. Seeding TAXSLAB reaches TAXCALC, FORM16, PAYROLL (via CALL) and PAYRPT (via dataset).
  The `HARDCODED_TABLE_BOUND` hazard is reported at the exact FORM16 line. Formatter column rules are tested.
- **G5:** fake-provider tests pass (429 fallback, bad citation flagged, malformed JSON rejected). One live explanation and
  one live proposal succeed via Groq.
- **G6:** demo steps 0:20–2:00 (§17) work against the live server.
- **G7:** the complete §17 script works in the browser.
- **G8:** §17 runs end-to-end twice in a row on a fresh clone. `pnpm test` and `demo:verify` pass. Docs are synced.

### 14.2 Dependencies
```
G1 → G2 → G3 → G4 → G5 → G6 → G7 → G8   (critical path)
```
G3 needs only G2's layouts. G5 needs G4's context packs and G3's validation for the repair loop. G6 needs G5's read-only routes.

### 14.3 Parallel team work (no overlapping code)
| During | Teammate task |
|---|---|
| G1 | Hand-calculate tax for 4 employees; each developer creates their own Groq key, plus a fresh key reserved for demo day |
| G2–G4 | Pitch deck, architecture slide, the "compiled but wrong" story |
| G5–G7 | Review each gate's output in the browser; speaker notes for each demo step |
| G8 | Timed rehearsals; one person plays a judge |
Option (not default): a teammate builds G6 against G5's API types while G7 proceeds. This adds merge risk in `apps/web`.

### 14.4 Cut order if behind schedule
1. Paragraph-level flow view, AI purpose summaries for data items, P1 extras.
2. Replace the dependency map with an impact list that has "why" paths.
3. Reduce the repair loop to 1 attempt.
**Never cut:** real compile output, characterization with classification, impact analysis finding the FORM16 hazard,
citation verification, the approval gate.

### 14.5 Gate protocol
Work happens on a branch per gate (`feat/g<N>-<topic>`) with small commits, pushed. A gate report covers: summary, files changed,
commands run, tests with actual output, open issues, next steps. On approval: merge to `main` (fast-forward when possible), push,
and start only the next gate. Stop and ask about missing credentials, blockers, architecture changes or scope changes.

---

## 15. Testing strategy
- **Unit (Vitest, `packages/core`):** preprocessing (COPY, REPLACING, nested, cycle), PIC decode table-driven
  tests, layout offsets with OCCURS/REDEFINES, constant-table decode, statement read/write extraction per
  verb, graph edge assertions, impact reach and hazard detection, formatter (no line > col 72, Area A rules),
  predicate evaluation, diff classifier.
- **Snapshot:** full index of `demo-repo` (counts plus a stable JSON of programs/paragraphs/edges). Reviewed
  when changed.
- **Compiler integration (server, needs cobc):** baseline builds; deliberate error file → diagnostics parsed;
  denylist blocks `CALL "SYSTEM"`.
- **Regression / characterization:** `pnpm demo:verify` (naive and reference scenarios) — the project's key
  invariant, run before every merge to `main`.
- **AI layer:** governor/fallback/cache/verify with a fake provider (no network). One opt-in live smoke test
  (`LIVE_AI=1`) that is never part of the default run (protects free-tier quota).
- **End-to-end (manual checklist):** the §17 script on a fresh clone. Results recorded in the phase report.
- Rule: never report a test as passing without running it. Paste actual output in phase reports.

---

## 16. Setup and execution
**Prerequisites:** macOS/Linux or Windows with a configured compiler toolchain; Node 22 LTS; pnpm 11.28.12; GnuCOBOL 3.2 (`brew install gnucobol`, or
`apt-get install gnucobol` on Debian/Ubuntu); a Groq account and API key (free tier) created by each developer
at console.groq.com — **do it yourself; never paste keys into chat or commits**.

```bash
git clone git@github.com:laharisrgupta06/cobalt-assist.git
cd cobalt-assist
pnpm install
cp .env.example .env        # then set GROQ_API_KEY in .env
pnpm check:env              # verifies cobc, node, env
pnpm test                   # unit + integration (no live AI)
pnpm demo:verify            # headless characterization check
pnpm dev:server             # terminal 1, API :8787
pnpm dev:web                # terminal 2, web :5173
pnpm ai:check               # key accepted? models available? real rate limits (tiny requests)
pnpm ai:live                # live explain → intent → propose → validate (uses real tokens; --fresh skips cache)
```
`.env.example`:
```
LLM_PROVIDER=groq
LLM_BASE_URL=https://api.groq.com/openai/v1
GROQ_API_KEY=
LLM_MODELS=openai/gpt-oss-120b,qwen/qwen3.8-27b,openai/gpt-oss-20b
LLM_TPM_BUDGET=8000
LLM_RPM_BUDGET=30
LLM_CONTEXT_TOKENS=3000
LLM_MAX_OUTPUT_EXPLAIN=1200
LLM_MAX_OUTPUT_PROPOSE=3000
LLM_CACHE=on
PORT=8787
COBC_PATH=cobc
```
External accounts: **Groq only.** No database, no cloud deploy.

---

## 17. Demo script (~5 minutes)
| Time | Action | What the audience sees |
|---|---|---|
| 0:00 | Hook: "COBOL runs India's payroll and banking. Changing it is scary because it compiles even when it's wrong." | Title, workspace loaded |
| 0:20 | Ingest `demo-repo` | Real counts: programs, copybooks, paragraphs, fields, edges; map renders |
| 0:45 | Ask: "How is monthly TDS computed?" | Streamed answer citing TAXCALC and TAXSLAB lines, all ✓ verified; open Data dictionary and select `TAX-SLAB` → data dictionary shows the decoded slab table from the copybook |
| 1:40 | Enter request: "Budget 2027: add a 35% slab above ₹30 lakh." Intent card generated | Scope `PAY-TAXABLE-ANN > 3000000`; expected fields listed |
| 2:00 | Impact tab | TAXSLAB → TAXCALC, FORM16, PAYROLL (CALL), PAYRPT (dataset). **Red hazard: FORM16 lines 55 and 73 hard-code the bound 7** |
| 2:30 | "Load developer draft" (copybook-only edit) → Validate | Compile ✓ (real cobc log). Tests: PAYROLL expected changes ✓, **FORM16: 4 missing-expected**. "It compiled. It was still wrong." |
| 3:20 | "Propose change" (live Groq) | Diff across TAXSLAB.cpy and FORM16.cbl, rationale citing the hazard |
| 3:50 | Validate | Compile ✓, tests: expected only, 0 unexpected, 0 missing |
| 4:20 | Approve | Evidence report (request, intent, impact, compile log, test summary, model used) |
| 4:40 | Close: architecture slide — "LLM for language, deterministic engines for facts"; roadmap (FORTRAN, Unisys dialects, air-gapped LLM) | — |

Contingency: if the live proposal fails or is rate-limited, show the governor's wait or fallback honestly, then
use the cached real response from rehearsal (labelled as cached). If the AI is wholly unavailable, every
deterministic step still runs, and the presenter makes the fix manually in the editor and validates it.

---

## 18. Known limitations
- COBOL subset: fixed format; DISPLAY numerics for layout/diff; no COMP-3 decoding in diffs; no EXEC SQL/CICS,
  REPORT WRITER, SORT/MERGE, nested programs, or complex REPLACE directives.
- Parser is structural, not a full COBOL-85 grammar; unparsed statements are surfaced as `OTHER`.
- Preprocessor: REPLACING is applied line by line (pseudo-text cannot match across line breaks); the `REPLACE`
  directive is not supported.
- Data division: level 66 RENAMES is skipped with a warning. `SIGN … SEPARATE` is not modelled. COMP/COMP-3 sizes are
  computed, but only DISPLAY numerics are decoded in record diffs.
- Job chain comes from `cobalt.json`, not JCL.
- Impact data flow is field-level and conservative (no path sensitivity); it may over-report.
- Control dependence is paragraph-level: a field read in a condition or subscript marks every write in that paragraph
  (and the paragraphs it performs) as affected. Across files, fields are matched by byte offset and size between the
  writer's and reader's record layouts.
- Hazard heuristics: `HARDCODED_TABLE_BOUND` fires when an index or subscript is compared with a literal within ±1 of the
  table's OCCURS. `TRUNCATION_RISK` compares integer digits for MOVE (medium) and an expression digit bound for
  COMPUTE (low; `+`/`-` → max, `*` → sum, `/` by n digits → minus n−1).
- Search synonyms are a small hand-written payroll/tax vocabulary.
- Characterization decodes both runs with the **baseline** record layouts, so a change to an output record layout shows up
  as field differences rather than a layout diff. Scope predicates are evaluated on baseline values. Records are joined
  across datasets by key value. `missing-expected` means none of a dataset's declared fields changed for an in-scope record.
- GnuCOBOL semantics may differ from IBM/Unisys compilers.
- Free-tier Groq limits restrict context size and live calls per minute. A proposal prompt carries ~2.8K tokens of
  context (35 excerpts in the live run); lower-priority excerpts are dropped and listed.
- Citations are required and verified for explanations. Proposal rationales may cite, but edits are verified
  by anchors, compilation and characterization, not by citations.
- Tax rules are simplified and illustrative; the Budget 2027 scenario is fictional.
- FORTRAN is not implemented.
- UI: use Change for editable candidate diffs. Code remains read-only. The data
  dictionary hover resolves a word to the current program's field first; in a copybook it picks the first including
  program. The production bundle includes all Monaco languages and workers (~7 MB TS worker), acceptable for a local
  demo. Live and cached Groq browser runs are recorded in G8-REPORT.md.
- UI redesign: laptop-first. There is no phone layout; below 1280px the side panes become overlays. The dependency map
  fits the whole graph, so at 1440×900 node names render at about 12px; smaller windows shrink them further (zoom
  controls stay available). The map does not re-fit after a window resize. React Flow 13 has no colour-mode prop, so
  the map reads palette values directly. Panel state survives tab switches but not a page reload.

---

## 19. Team development guidelines
- **Git:** `main` always demo-able. Short-lived branches `feat/<area>-<topic>`, `fix/…`, `docs/…`; merge to
  `main` at least every 2 h after `pnpm test && pnpm demo:verify` pass. No force-push to `main`.
- **Commits:** Conventional Commits (`feat(core): decode constant tables`). One logical change per commit.
- **Ownership:** A = `packages/core`, B = `demo-repo` + server validation/characterization, C = AI layer + web.
  Shared types change only via a PR touched by both owners.
- **Code standards:** TS strict; no `any` in core; pure functions in core; named exports; Prettier; files
  ≤ ~300 lines; errors are typed results in core and HTTP errors in the server.
- **Testing:** every core function has a unit test; never claim passing tests without running them.
- **Docs:** any deviation from this plan → update plan.md (and CLAUDE.md if it changes rules) in the same PR.
- **Phase reports:** summary, files changed, commands run, tests run with actual results, open issues, next steps.

---

## 20. Final technical decisions
| # | Decision | Rationale |
|---|---|---|
| D1 | Reposition as an evidence-backed change workbench | Stands out from chat-over-code tools; aligns all features into one pipeline |
| D2 | COBOL only; FORTRAN behind `LanguageAdapter` | Depth over breadth in 12 h |
| D3 | Custom preprocessor + structural parser instead of Tree-sitter | COPY/REPLACING and source maps are essential; lower build risk |
| D4 | No vector DB; MiniSearch + graph expansion | Small repos; exact symbols beat embeddings for COBOL; one less service |
| D5 | LLM called once per task with deterministic context, not an agent loop | Groq free-tier TPM; auditable; reproducible |
| D6 | Groq `gpt-oss-120b` → `qwen3.8-27b` → `gpt-oss-20b` via OpenAI-compatible `LlmProvider` | Best available production model; separate per-model budgets; provider-swappable |
| D7 | Strict JSON for intent/proposal/repair; SSE Markdown for explanations | Groq structured outputs can't stream; explanations benefit from streaming |
| D8 | Formatter owns COBOL columns | LLMs are unreliable at column rules |
| D9 | GnuCOBOL as compiler, runtime and trace source | Real evidence; no fabricated results |
| D10 | Characterization with intent-based classification and boundary inputs from decoded tables | Turns "tests" into proof of the intended change and nothing else |
| D11 | Demo trap is triggered by a human draft, not by hoping the LLM errs | Deterministic, honest, repeatable on stage |
| D12 | Local laptop demo; Docker as P1 | Reliability; free-tier tokens not exposed publicly |
| D13 | Single Express server + Vite SPA in a pnpm monorepo | Minimal moving parts, parallel workstreams |
| D14 | Validation does not care who wrote the change: patch, manual edit or AI all go through the same `validate()` pipeline | One trustworthy path, and the demo trap does not depend on the LLM |
| D15 | Baseline builds are cached by content hash in `.cobalt/cache/builds/` | A full validation of the demo takes ~1–2 s (cold) or ~60 ms (cached) |
| D16 | Cross-program flow through files is field-level: writer and reader record fields are matched by byte offset and size | "Why" paths stay precise (PAY-TDS-MON → PAY-TDS-MON) instead of marking every field of a read record as changed |
| D17 | The formatter leaves valid fixed-format source byte-identical and only rewrites what violates the column rules | It can run on every edit (AI or human) without producing noisy diffs |
| D18 | Prompts are fitted to the per-minute budget (input + max output) by shrinking the context pack; models are tried in order with cool-down on 429 | Verified on Groq: requests are admitted against max_completion_tokens, and a too-large request fails before any call |
| D19 | AI edits are re-aligned to the file's columns using the model's copy of the original line, then formatted | Live run: models copy lines without the sequence area; without re-alignment diffs were correct but mis-indented |
| D20 | Explanations stream with typographic hyphens normalised to ASCII; `explain.v2` requires `[[file:start-end]]` after every factual sentence | Live run of explain.v1 produced 0 citations and U+2011 hyphens that hid identifiers from verification |
| D21 | The COBOL highlighter is a hand-written line tokenizer (`setTokensProvider`), not Monarch | Monarch cannot see absolute columns, so the sequence area, column-7 indicators and columns 73+ could not be classified reliably; the tokenizer is unit-tested |
| D22 | The web app imports API types from `@cobalt/core` and `@cobalt/server` as type-only imports and reaches `/api` through the Vite proxy; POST streams are read with `fetch` | Shared definitions without bundling server code; the server allows no cross-origin requests; `EventSource` is GET-only |
| D23 | Icons from `lucide-react`; fonts self-hosted from `@fontsource` (Atkinson Hyperlegible Next for UI, Barlow Semi Condensed for labels, JetBrains Mono for code and figures) | Unicode glyphs rendered inconsistently and read as emoji; the old CSS named fonts that were never loaded; a CDN would need the network during the demo |
| D24 | The UI is themed by palette tokens (`theme/palette.ts` → CSS variables → Tailwind colours) with light (default) and dark themes and a Large text mode replacing projector mode; the "Coach chart" direction is recorded in `apps/web/DESIGN.md` and `.impeccable/design.json`, which Gate 7 panels follow | One source of colour for CSS, Monaco and the map; contrast is unit-tested (WCAG AA) in both themes; light records better in compressed video. PRODUCT.md and DESIGN.md live in `apps/web` (not the repo root) because the design tool treats the web app as its project |

### Phase 0 spike results (Gate 1, 2026-12-11, macOS arm64)
- **GnuCOBOL:** `cobc (GnuCOBOL) 3.2.0` from Homebrew (`gnucobol 3.2_1`).
- **File mapping:** `SELECT … ASSIGN TO "EMPIN"` resolves through the `DD_EMPIN` env var, and works with a cleared
  env (`env -i PATH=…`). The job runner uses this. No manifest-path fallback is needed.
- **Static CALL:** `cobc -x MAIN.cbl SUB.cbl` links the subprogram, and `CALL "SUB" USING …` works.
- **Paragraph trace:** compiling with `-ftrace` and running with `COB_SET_TRACE=Y COB_TRACE_FILE=<path>` writes lines like
  `Program-Id:  TAXCALC   Paragraph: 2100-TAX-ONE-SLAB   Line: 41` plus `Entry:`/`Exit:` lines. P1 coverage is feasible.
- **Diagnostics:** `cobc -fsyntax-only` prints `FILE.cbl:9: error: 'L-INX' is not defined`, followed by a source excerpt.
  Exit code 1.
- **Preprocessor:** `cobc -E -I copybooks` emits `#line N "file"` markers around copybook text, so the P1 cross-check
  of our expander is feasible.
- **Toolchain:** pnpm 11 blocks dependency build scripts by default, so `pnpm-workspace.yaml` sets
  `allowBuilds: { esbuild: true }`.
- **Groq limits (Gate 5):** 8,000 tokens/min and 1,000 requests/day for each of `openai/gpt-oss-120b`, `qwen/qwen3.8-27b`, `openai/gpt-oss-20b`; admission counts input + `max_completion_tokens`.
