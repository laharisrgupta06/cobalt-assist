# CobaltAssist — Claude Code project instructions

## Identity
CobaltAssist (team DoomBots, CODE RED '26, Unisys PS02) is an **evidence-backed change workbench for COBOL**:
explain → impact → change → validate → prove → approve. `plan.md` is the source of truth for scope and
architecture. Read it before non-trivial work.

## Principle
**LLM for language, deterministic engines for facts.** Graph, impact, compiler, test runner and diffs are
deterministic. LLM output is always verified (citations, identifiers, anchors, compile, characterization)
before it is presented as trustworthy.

## Approved stack
TypeScript (strict) · pnpm workspaces · React 18 + Vite + Tailwind · Monaco · React Flow + dagre ·
Node 22 + Express 5 · SSE · zod · MiniSearch · GnuCOBOL 3.2 (`cobc`) · `openai` SDK against
OpenAI-compatible endpoints (Groq primary: `openai/gpt-oss-120b`, fallbacks `qwen/qwen3.8-27b`,
`openai/gpt-oss-20b`) · Vitest. Do not add services, databases, vector stores or new frameworks without
updating plan.md and getting team approval.

## Layout
- `packages/core`: pure analysis (preprocess, parse, layout, graph, impact, retrieval, formatter, diff/classify).
  No network, no child processes, no `fs` writes.
- `apps/server`: Express routes, workspace manager, cobc runner, characterization harness, AI layer, evidence.
- `apps/web`: UI only; talks to `/api`; never sees API keys.
- `demo-repo`: COBOL under analysis + `cobalt.json` + `scenarios/`.
- `scripts`: `check-env`, `demo-verify`.
- `.cobalt/` (git-ignored): workspaces, runs, ai-cache, evidence.

## Hard rules
1. Never fabricate compiler output, test results, graph edges or AI responses. Show real `cobc` output verbatim.
2. `demo-repo/scenarios/*/reference.patch` is a **test fixture only**. Never present it as AI output or load
   it in the UI as a proposal.
3. Cached AI responses must be labelled as cached (model + timestamp). Never hand-write cache entries.
4. Never hard-code or log secrets. Keys live in `.env` (git-ignored). Keep `.env.example` value-free and in sync.
5. Never write to a workspace `baseline/`. Candidate changes run in `.cobalt/runs/<id>/`.
6. Child processes: `execFile` (no shell), timeout, cleared env, denylist check before running candidate code.
7. Server binds to `127.0.0.1`. Resolve and confine all file paths to the workspace root.
8. Do not send anything but the bundled demo repo to external AI providers unless the user explicitly says so.
9. Don't claim tests pass without running them; include actual output in reports.
10. Before deviating from plan.md, explain the deviation and update plan.md in the same change.

## AI layer conventions
- All model calls go through `LlmProvider` + `governor` + `cache`. No direct SDK calls elsewhere.
- Free-tier budgets: context pack ≤ `LLM_CONTEXT_TOKENS` (default 3000), one call per task, no agent loops. Groq counts
  input + `max_completion_tokens` against tokens/min: always build prompts with `fitToBudget` (apps/server/src/ai/fit.ts).
- Structured outputs: strict `json_schema` (all fields required, `additionalProperties: false`), validated
  with zod; no streaming or tools in the same call. Explanations stream Markdown with `[[FILE:START-END]]`
  citations.
- gpt-oss: `include_reasoning: false`, `reasoning_effort` low (explain) / medium (propose, repair). Never send
  `logprobs`, `n>1` or `messages[].name`.
- Prompts are versioned files in `apps/server/src/ai/prompts/`; bump the version when changing them.
- The model never controls COBOL columns: AI edits go through `applyEdits` (anchor check, column re-alignment, `format.ts`).
- `pnpm ai:check` verifies the key, models and limits. `pnpm ai:live` runs the real end-to-end flow (spends tokens; use sparingly).

## COBOL conventions (demo-repo)
Fixed format: cols 1–6 blank, col 7 indicator, Area A 8–11 (divisions, sections, paragraphs, FD, 01/77),
Area B 12–72. Uppercase. LINE SEQUENTIAL files. DISPLAY numerics. Every program compiles with
`cobc -x -Wall -I demo-repo/copybooks` without errors. Golden outputs come only from real runs.

## Coding standards
TS strict, no `any` in core, pure functions in core, named exports, Prettier, files ≤ ~300 lines, typed
errors. New core logic ships with Vitest tests. UI components get typed props, and API types come from shared
definitions.

## Testing
- `pnpm test`: unit + integration (no network).
- `pnpm demo:verify`: must pass before merging to `main` (naive → missing-expected in FORM16; reference →
  0 unexpected / 0 missing).
- Live AI tests only with `LIVE_AI=1`, sparingly (free-tier quota).

## Git
Branches `feat/<area>-<topic>`, `fix/…`, `docs/…`; Conventional Commits; small logical commits; `main` always
demo-able; no force-push to `main`; never commit `.env`, `.cobalt/`, build outputs or credentials.

## Execution protocol (gated)
- Work follows the gates in plan.md §14. Run one gate at a time (at most two phases per gate). Never run the whole project at once.
- Each gate uses its own branch `feat/g<N>-<topic>`. Finish with the gate's acceptance tests actually run and a report.
  Then **wait for explicit user approval** before merging to `main` and starting the next gate.
- Stop and ask the user about missing credentials, external setup (accounts, installs beyond the gate's scope),
  blockers, architecture changes or scope changes.
- Do not skip phases or leave critical functionality incomplete to save time. If behind schedule, follow the cut order
  in plan.md §14.4 and tell the user.

## Documentation
Keep plan.md §13 (scope), §18 (limitations) and §20 (decisions) in sync with reality. Record Phase 0 spike
findings in §20. End every phase with a report: summary, files changed, commands run, tests and actual results,
open issues, next steps.
