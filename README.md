# CobaltAssist

**Change legacy COBOL safely, with proof.**

CobaltAssist is a change workbench for COBOL. It explains code with citations that are checked against the
source, shows what a change will affect before anyone edits it, compiles the edit with GnuCOBOL, runs the
whole batch job before and after the edit, and compares every output field. A developer approves the change
only after seeing that evidence.

> Built by Team DoomBots for CODE RED '26 (Track 01, Unisys, PS02).

![CobaltAssist workspace](docs/screenshots/01-workspace.png)

---

## Why it exists

Banks, insurers and governments still run their batch systems in COBOL. The business rules sit in code few
people can read. Logic is spread across programs, shared through copybooks and connected by data files and
`CALL`s. A small edit to a shared definition can break a program nobody thought to check.

COBOL also **truncates values silently** and compiles logic errors without complaint. So "it compiles" tells
you very little about whether it still does the right thing.

General AI coding assistants make this worse: they answer confidently and say nothing about what they don't
know. CobaltAssist follows one rule:

> **LLM for language, deterministic engines for facts.**

The code graph, impact analysis, compiler, test runner and diffs are deterministic. The model explains code,
drafts edits and turns a plain-English request into a structured intent. Every model output is checked by a
deterministic component before the UI presents it as trustworthy.

## The workflow

```
Explain  →  Impact  →  Change  →  Validate  →  Prove  →  Approve
```

| Step | What happens | Who does the work |
|---|---|---|
| **Explain** | Ask a question about the code. Every `[file:lines]` citation is checked against the index, and unknown identifiers are flagged. | LLM, verified by the analyser |
| **Impact** | Pick a copybook, field or dataset and see every program, paragraph, field and output file it reaches, with hazards such as hard-coded table bounds. | Analyser (code graph) |
| **Change** | Describe the change. The model writes a structured *intent* (scope and expected field changes), then proposes anchored edits. The tool, not the model, keeps COBOL columns in place. | LLM, formatted by the tool |
| **Validate** | The edit is compiled with real `cobc`. Failures go through a bounded repair loop of at most 2 attempts. | GnuCOBOL |
| **Prove** | The original and changed job run end to end on real and boundary inputs. Each output field is compared using the copybook layout, and each difference is classed as *expected*, *unexpected* or *missing-expected*. | Characterization harness |
| **Approve** | Nothing is applied without approval. Approving produces a Change Evidence Report. | Developer |

## A tour of the app

### Workspace and dependency map
The left rail lists programs, copybooks and datasets parsed from the repository. The dependency map shows
how they connect: includes, calls, reads and writes.

![Dependency map](docs/screenshots/05-map.png)

### Explain, with checked citations
Answers cite exact line ranges. The **Checks** card shows how many citations were confirmed and whether the
answer used any identifier that doesn't exist. Cached answers are labelled with the model and timestamp.

![Explain panel with verified citations](docs/screenshots/04-explain.png)

### Impact analysis
Select `TAXSLAB.cpy` and the impact chart lists every affected program, with high-severity hazards first.
Here it finds that `FORM16` compares the slab index with the literal `7` on two lines: adding a slab to the
copybook would silently break it.

![Impact chart for TAXSLAB](docs/screenshots/02-impact.png)

### Data dictionary
Every field's level, PIC, size, path, `OCCURS` and readers/writers, decoded from source. Constant tables
built with `REDEFINES` over `VALUE` fillers are decoded too, so the tax slabs can be read without running
anything.

![Data dictionary decoding the tax slab table](docs/screenshots/03-dictionary.png)

### Change: from request to checkable intent
"Budget 2027: add a 35% slab above ₹30 lakh" becomes a declared intent: which records are in scope, and
which fields in which datasets are expected to change. Everything else must stay the same, and the
characterization run checks exactly that.

![Change mode with a generated intent](docs/screenshots/06-change-intent.png)

## The demo scenario

`demo-repo/` is a small Indian payroll system: `PAYROLL` reads employees and calls `TAXCALC`, `PAYRPT`
builds a department report, and `FORM16` produces annual tax statements. All of them share the `TAXSLAB`
copybook.

The scenario in `demo-repo/scenarios/budget-2027` adds a seventh slab. It shows why proof matters:

1. A copybook-only edit **compiles cleanly**.
2. Characterization finds **missing-expected changes in FORM16**, because FORM16 hard-codes the slab count.
3. A proposal that also fixes FORM16 compiles and shows **0 unexpected / 0 missing** differences.

*It compiled. It was still wrong.* That second step is what CobaltAssist is built to catch.

## Architecture

```
apps/web  (React + Vite + Monaco + React Flow)
   │  /api  (REST + Server-Sent Events)
apps/server  (Express 5, Node 22)
   ├── workspace manager      baseline is read-only; candidates run in .cobalt/runs/<id>/
   ├── cobc runner            execFile, timeout, cleared env, denylist
   ├── characterization       runs the job, compares fields by copybook layout
   ├── AI layer               provider → governor (rate budget) → cache → zod-validated output
   └── evidence               Change Evidence Report
packages/core  (pure TypeScript, no I/O)
   preprocess · parse · layout · graph · impact · retrieval · formatter · diff/classify
demo-repo  (COBOL under analysis + cobalt.json + scenarios)
```

- **No vector database.** Retrieval uses the code graph plus lexical search (MiniSearch), which works better
  on COBOL identifiers than generic embeddings.
- **Free-tier friendly.** A governor enforces token and request budgets, prompts are fitted to a 3,000-token
  context, there is one model call per task and no agent loops.
- **Structured outputs** use strict JSON schemas validated with zod.

| Layer | Stack |
|---|---|
| Frontend | React 18, Vite, Tailwind, Monaco (custom COBOL language and column ruler), React Flow + dagre |
| Backend | Node 22, Express 5, SSE, zod |
| Analysis | TypeScript (strict), MiniSearch |
| Compiler | GnuCOBOL 3.2 (`cobc`) |
| LLM | OpenAI-compatible endpoint: Groq `openai/gpt-oss-120b`, with `qwen/qwen3.8-27b` and `openai/gpt-oss-20b` as fallbacks |
| Tests | Vitest |

## Getting started

**Prerequisites:** Node 22, pnpm 11, GnuCOBOL 3.2 (`brew install gnucobol` or `apt-get install gnucobol`),
and a free Groq API key from [console.groq.com](https://console.groq.com).

```bash
git clone https://github.com/laharisrgupta06/cobalt-assist.git
cd cobalt-assist
pnpm install
cp .env.example .env     # then set GROQ_API_KEY
pnpm check:env           # checks cobc, node and env
```

Run the app in two terminals:

```bash
pnpm dev:server          # API on http://127.0.0.1:8787
pnpm dev:web             # UI on http://localhost:5173
```

Without `cobc`, the code-reading features (explain, impact, dictionary, map) still work; compiling and
characterization need it.

### Useful scripts

| Command | What it does |
|---|---|
| `pnpm test` | Unit and integration tests (no network) |
| `pnpm typecheck` | TypeScript checks for all packages |
| `pnpm demo:verify` | Headless check of the Budget 2027 scenario |
| `pnpm ai:check` | Checks the API key, models and rate limits with tiny requests |
| `pnpm ai:live` | Runs explain → intent → propose → validate against the live model (uses tokens) |

## Repository layout

```
apps/
  server/        Express API, workspace manager, cobc runner, characterization, AI layer, evidence
  web/           React UI
packages/
  core/          Pure analysis: preprocess, parse, layout, graph, impact, retrieval, formatter, diff
demo-repo/       COBOL programs, copybooks, data, expected outputs, scenarios
scripts/         check-env, golden, demo-verify, ai-check, ai-live
docs/            Screenshots
plan.md          Full design: requirements, architecture, decisions and known limitations
```

## Safety and honesty rules

- Compiler output and test results are always real and shown as they came out.
- Cached AI responses are labelled with model and timestamp.
- API keys stay in `.env` on the server; the browser never sees them.
- The server binds to `127.0.0.1`, file paths are confined to the workspace, and candidate code runs in an
  isolated run directory with a timeout and a cleared environment.
- Only the bundled demo repository is sent to the AI provider.

## Known limitations

CobaltAssist targets fixed-format COBOL with `LINE SEQUENTIAL` files and `DISPLAY` numerics, like the demo
repository. `COMP-3` fields are not decoded in diffs, `EXEC SQL`/CICS are not supported, the job chain comes
from `cobalt.json` rather than JCL, and FORTRAN is not implemented yet. See
[plan.md §18](plan.md) for the full list and the roadmap (FORTRAN, Unisys dialects, air-gapped LLM).

## Maintainer

[@sushanthimself](https://github.com/sushanthimself)
