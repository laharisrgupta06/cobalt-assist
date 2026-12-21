# Frontend plan: CobaltAssist IDE

Owner: Sushant (frontend and developer experience). Branch: `feat/web-ide`. Status: **draft for team review, 20 Dec**.

**Source of truth:** the team brief of 20 Dec (IDE redesign, sections 1–8, technical instructions and
timeline). `plan.md` describes the earlier Budget 2027 workbench demo and does not govern this work.

Other inputs: the PS-02 problem statement, the Round 2 deck, `AGENTS.md`, and the docs merged to `main`
in PR #6 (`docs/API_CONTRACTS.md`, `ARCHITECTURE.md`, `TASK_OWNERSHIP.md`), plus the current `apps/web`
code.

## 1. Why we are changing

PS-02 asks for a "Copilot / Claude Code for legacy languages": inline editing with diff review,
conversational exploration, generation, refactoring, test generation and a modern developer environment.
Developer experience is 25% of the score and the brief asks for "similarity to premier modern AI coding
assistants". Today's UI is a guided workbench built around one scenario (Budget 2027). We keep every
deterministic capability and rebuild the shell as an IDE where those capabilities are the differentiator.

| Criterion (weight)            | What the frontend must make visible                                           |
| ----------------------------- | ----------------------------------------------------------------------------- |
| Developer experience (25%)    | IDE layout, editable tabs, Ctrl+K inline edit, chat, shortcuts, fast feedback |
| Technical accuracy (25%)      | Real `cobc` diagnostics, behaviour comparison, "verified" vs "AI" labelling   |
| Context awareness (20%)       | Selection/file context chips, citations, impact graph, data dictionary        |
| Innovation and AI (15%)       | Proposal → validate → evidence pipeline inside the chat and the editor        |
| Extensibility/usability (15%) | Open any project, language-neutral UI (COBOL is one language adapter)         |

## 2. What we keep, rework or replace

| Today (`apps/web/src`)                                 | Plan                                                          |
| ------------------------------------------------------ | ------------------------------------------------------------- |
| `monaco/*` (COBOL language, themes, column guides)     | **Keep**, extend: editable models, diff, inline widgets       |
| `GraphView`, `map/*`                                   | **Keep** rendering; add filters, focus mode, risk legend      |
| `DataDictionary`, `impact/*`, `ImpactPanel`            | **Keep**, move into activity-bar views                        |
| `Markdown`, `explain/Evidence` (citation checks)       | **Keep** inside chat message blocks                           |
| `Results`, `Timeline`, `CandidateDiff`                 | **Rework** into the Validation view and bottom-panel tabs     |
| `ui/*` (Button, Tabs, Splitter, Tooltip, focus hooks)  | **Keep**                                                      |
| `App`, `Header`, `Shell`, `SidePanel`, `Explorer`      | **Replace** with the IDE shell below                          |
| `Editor` (read-only)                                   | **Replace** with editable working-copy editor                 |
| `ExplainPanel`, `Change`, `IntentCard`                 | **Replace** with Chat + proposal review (intent stays a card) |
| Payroll defaults (`TAXCALC`, `TAXSLAB`, scenario text) | **Remove** from the shell; live only in the sample project    |

## 3. Layout

```
┌─ title bar: CobaltAssist · project ▾ · revision · AI provider ● · cobc ● · ⌘P ───────────────────┐
│A│ SIDEBAR          │ tabs: FORM16.cbl ● │ TAXSLAB.cpy │ Δ diff │ Graph │          │ AI ASSISTANT  │
│c│ (view of the     │────────────────────────────────────────────────────────│ conversation  │
│t│  active activity)│ Monaco editor (fixed-format ruler, diagnostics,          │ ▸ blocks       │
│i│                  │  inline Ctrl+K widget, inline diff)                      │ context chips │
│v│                  │                                                          │ /commands      │
│i│                  ├─ bottom panel: Problems │ Compiler │ Run │ Tests │ Compare │ Validation ─┤
│t│                  │                                                          │               │
│y│                  │                                                          │               │
└─┴──────────────────┴─ status bar: branch/revision · Ln/Col · area A/B · cols 1-72 · modified n ─┘
```

Activity bar: Explorer · Search · Dependency graph · Data dictionary · Tests · Change history · Settings.
All four regions resize (existing `Splitter`) and collapse; sizes persist (`usePersistentState`). Below
1280 px the sidebar and assistant become overlays, as today. Dark theme first; light kept.

## 4. Features and acceptance

**4.1 Welcome / open project** (Abhiram backend). Open folder path, Import ZIP, Sample: payroll, Sample:
banking, recent projects, AI provider status, `cobc` status. Indexing shows the stages the server streams
(discover, copybooks, parse, graph, datasets, prepare) with counts only when the server sends them. Opens
the IDE when done. _Done when:_ opening the payroll sample from the welcome screen lands in the IDE with
no payroll text anywhere in the shell.

**4.2 Explorer and working copies.** Folder tree grouped by kind, modified dot (●) per file, new/rename/
delete, open in tabs, dirty state, save (Ctrl+S), revert file, "compare with original". The imported
baseline is never editable. _Done when:_ a manual edit survives tab switches and reload, and shows as
modified with a diff against the baseline.

**4.3 Editor.** Editable Monaco with COBOL highlighting, ruler at 7/8/12/72, area indicator in the status
bar, compiler diagnostics as squiggles and in Problems, F12 go-to-definition (data items, paragraphs,
copybooks via the existing symbol index), hover data cards, context menu with every AI action.

**4.4 Inline AI edit (Ctrl+K).** Select code → Ctrl+K → input widget anchored under the selection →
`POST …/messages/stream` with `/edit`, `filePath`, `selection` → streamed status → inline red/green diff
(Monaco diff decorations, "open full diff" button) → **Accept (Alt+Enter)** into the working copy,
**Reject (Esc)**, **Revise** (follow-up instruction, `revise` + `proposalId`), **Validate**, **Other files
(n)** when the proposal touches more files. Accepted edits are one undo step (Ctrl+Z) and can be reverted
per proposal from Change history.

**4.5 AI assistant.** One persistent conversation per project with history and "New chat". Composer with
`/explain /edit /refactor /generate /impact /test /fix`, `@file` references, "attach selection" chip and
current-file chip. Streaming Markdown with syntax-highlighted COBOL blocks and clickable citations (only
`valid: true` citations from `completed` are clickable, per contract). Distinct blocks: explanation,
change plan, proposal (files + diff preview + actions), validation result, error, follow-up suggestions.
Stop, retry (`bypassCache`), cached label with model and time.

**4.6 Provider consent.** Before the first request that includes `provider`, a dialog names the provider,
model and destination host and asks for permission; stored per project; revocable in Settings.
Deterministic impact never sends `provider`.

**4.7 Graph and impact.** Select a program, copybook or field → highlight direct (solid) vs indirect
(dashed) dependencies, hazards as High / Medium / Info badges, "why affected" path, filter by kind, hide
unrelated nodes, click to jump to source. Large-text/projector mode (bigger nodes and labels).

**4.8 Tests** (Abhiram generation/run, Advaith business rules). Generate for a program or paragraph →
table: case, category, inputs, expected, actual, status. Edit permitted inputs and expectations, run one
or all (where supported), view run output, jump to source, "Ask AI to fix" for a failed case, export.

**4.9 Validation and approval.** Summary: files modified, programs affected, compile (baseline/candidate),
regression and boundary results, business-rule checks, unexpected, missing-expected, paragraph coverage,
semantic change table (Property · Before · After) when the server supplies it, approval status. Full
evidence drill-down (records and fields, compiler logs). Approve / Reject / Revise / Export code and
evidence. **Nothing is shown that the server did not return**; absent data shows "not provided".

**4.10 Shortcuts** (also in the context menu and a ⌘/Ctrl+/ cheat sheet): Ctrl+K inline edit, Ctrl+L
focus chat, Ctrl+Shift+E explain selection, Ctrl+Shift+I impact, Ctrl+Shift+T generate tests, F12
definition, Alt+Enter accept, Esc reject/dismiss, Ctrl+S save, Ctrl+P quick open. On macOS the brief's
Ctrl shortcuts also accept Cmd except where the browser owns the key (Cmd+L, Cmd+K in some browsers are
captured inside the editor only).

## 5. Frontend architecture

- `src/api/v1.ts`: typed client for AI v1 (`/api/ai/v1`), types imported from `@cobalt/server` only.
  `src/api/workspace.ts`: workspace, files, compile, tests, export. `src/api/legacy.ts`: today's routes,
  used until replaced. SSE through the existing `postSse` with `AbortController` for Stop.
- `src/api/mock/`: development-only fakes with the same types, enabled only by `VITE_COBALT_MOCK=1`.
  Fixtures are hand-made and labelled "MOCK" in the UI. The production build fails if mocks are bundled
  (a Vite plugin check), so they cannot reach the demo. Mock responses never use `reference.patch`.
- State: small hooks/contexts per domain (workspace + revision, buffers, conversations, proposals,
  validation runs, layout). No new state library unless needed.
- Revision: every v1 call sends the current revision; on `409 stale` the UI offers "Refresh workspace"
  without losing unsaved buffers.
- New dependencies, only if needed: `react-resizable-panels` (layout) and `cmdk` (command palette).
  Everything else reuses what is installed.

## 6. API requirements (to agree before building)

Covered by `docs/API_CONTRACTS.md` on `main` (merged in PR #6): status, conversations CRUD, streaming
turns with commands and actions, selection and scope, cancel, retry, criteria (assertions → review →
`/criteria`), proposal validate/get/accept/reject, `ProposalV1` (originals, changes, diff, `semantic`,
`impact`, warnings), `Assessment` (top-level verdict, `business`, `regression`, `assertions[]`).
Types come from `@cobalt/server`. Still needed:

**From Advaith (AI v1)**

1. **Blocker: working copy vs revision.** `guard()` in `apps/server/src/ai/sessions.ts` returns
   `409 stale` whenever `working/` differs from `baseline/`. So after one accepted proposal, or any
   manual edit saved to the working copy, every further AI request fails until the workspace is reset.
   The brief needs: accept an edit, keep chatting, edit by hand, propose again. Proposal: the revision
   becomes a snapshot of the working copy, and AI context reads the working copy, with the original kept
   for "compare with original" and validation baseline. Needs agreement with Abhiram (snapshots).
2. Follow-up suggestions: is there a field in `Answer` for suggested next actions, or should the UI
   derive them (e.g. after a proposal: Validate, Revise, Reject)?
3. One example of a full `Answer` for an explanation turn and an edit turn (field names for text,
   citations, proposal, meta), to build mocks that match exactly.

**Answered by the merged contract:** accept is `POST /proposals/:id/accept` with `runId` and
`confirmed` (server writes `working/` only); the semantic table is `ProposalV1.semantic`; business
rules are `Assessment.assertions` with the top-level `verdict`; conversations persist under
`COBALT_HOME` and survive restarts when the revision matches.

**From Abhiram (workspace, compile, tests)**

1. Workspaces: `GET /workspaces` (recent + samples), `POST /workspaces` `{sample}|{path}`,
   `POST /workspaces/import` (ZIP), indexing progress as SSE `{stage, done?, total?, message}`.
2. Working-copy files: tree with `modified` flag, `PUT` content (with revision), create, rename, delete,
   revert to baseline, list of modified files.
3. Compile only: `POST /workspaces/:id/compile` → diagnostics `{file, line, column, severity, message}[]`
   plus the raw `cobc` log, for the Problems and Compiler tabs.
4. Tests: generate for `{file, paragraph?}` → suite with cases (`id, name, category, inputs, expected,
editableFields`); run all or some (SSE per case: `actual, status, output`); export.
5. Export: working copy (ZIP or patch) and evidence (Markdown and JSON).
6. Banking sample project: who builds it, and by when (the welcome screen lists it).

## 7. Schedule

Exactly as in the brief. The "Needs" column lists what each day depends on from the backend.

| Date      | Frontend work (from the brief)                                                                                                 | Needs                   |
| --------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------- |
| 20 Dec    | Understand the current implementation; read the problem statement and PPT; plan the new interface; coordinate API requirements | Team review of §6       |
| 21 Dec    | IDE layout; file explorer; multiple tabs; editable working-copy editor; chat interface                                         | Mocks only              |
| 22 Dec    | Inline AI editing; selection context; change proposals; diff reviews; keyboard shortcuts                                       | Working-copy rule (A1)  |
| 23 Dec    | Workspace opening screen; test generation interface; validation results; compiler output                                       | Workspace/tests (B1–B4) |
| 24 Dec    | Dependency graph improvements; semantic change summaries; backend integration                                                  | Backends merged         |
| 25–26 Dec | Resolve integration problems; improve UI consistency; test all frontend workflows; fix bugs and usability issues               | All                     |
| 27 Dec    | Understand the frontend architecture; rehearse the demonstration; prepare answers to technical questions                       |                         |

All mock responses are disconnected before the final demonstration (brief, technical instructions).

## 8. Risks and open questions

- Working copy ownership (see §6, Advaith item 1): the server writes `working/` on accept, but there is
  no file API for manual edits, and any working-copy change makes AI requests fail with `409 stale`.
  Until this is resolved, manual edits stay as unsaved editor buffers and are sent only as a candidate
  for validation; they are not saved to the server.
- No banking sample exists in the repo yet; the welcome screen shows it only once it does.
- Two approval flows exist (legacy `/change/approve` and v1 proposals). The UI will use v1 only and keep
  the legacy route until it is removed; they must never be mixed (`TASK_OWNERSHIP.md`).
- Browser shortcut conflicts (Ctrl+L, Ctrl+K, Ctrl+Shift+I open DevTools in some browsers): handled
  inside the editor and chat with `preventDefault`; context menu and buttons always work.
