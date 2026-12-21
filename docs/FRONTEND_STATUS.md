# Frontend status · 21 December 2026

Branch `feat/web-ide` (Sushant). It includes `feat/ai-intelligence` at `bf5ded0` and Chethana's
`feat/workspace-execution` at `5ebf5e7` (revisions, save contract, projects; see
[workspace integration](WORKSPACE_INTEGRATION.md)), both merged locally with no conflicts. The UI uses only
the documented routes; no backend, core or shared validation code was changed by the frontend.

## What works now

Everything below was tested in the browser against the real backend: `cobc` 3.2.0 and Groq models. In the
tests, "live" means a fresh model call, not a cached one.

| Area                        | What the user can do                                                                                                                                                                                                                                                                                                                                                                                                                      | Tested live                                                                                                       |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| IDE shell                   | Explorer, search, tabs, editable working copies, bottom panel, assistant, shortcuts, context menu                                                                                                                                                                                                                                                                                                                                         | 21 Dec                                                                                                            |
| Inline edit (Ctrl+K)        | Select code → prompt → red/green preview → Apply locally (Alt+Enter, one undo step), Reject (Esc), Revise, Full diff                                                                                                                                                                                                                                                                                                                      | 22 Dec                                                                                                            |
| Proposal lifecycle          | **Validate** → verdict + separate compiler / regression / business-rule badges → **Ask AI to repair** (optionally "one number only", `repairMode: numeric_literal`) → **Accept validated change** (server accept with `runId`, after an explicit confirmation) → files re-read from the server                                                                                                                                            | Validate and Accept: yes. Repair: not run live (see below)                                                        |
| Validation outputs          | Bottom panel tabs filled from the returned `ValidationResult` / `Assessment`, verbatim: Compiler (both builds, commands, diagnostics, logs), Execution (job steps, exit codes, coverage), Tests (sample and boundary inputs, thresholds), Comparison (record-by-record differences with classification), Validation log (verdict, verification, assertions, coverage gaps, stages). Candidate `cobc` diagnostics also appear in Problems. | yes                                                                                                               |
| Working copy                | Unsynced local edits are marked in Changes, the status bar and the assistant. Validation is blocked when the proposal's files have local edits. `/readiness` drives an "AI paused: server copy changed" indicator after accept. A confirmed **Reset server working copy** keeps browser edits.                                                                                                                                            | yes                                                                                                               |
| Phase 3 stream              | `waiting_for_rate_limit` (countdown, Stop stays available); completed text replaces streamed tokens; `verification` badge; `timings`; `clarification`; `scopeExpansionRequired` with selectable `suggestedTargets` sent as `targets` in a fresh message; 422 `invalid_output` message that keeps the selection                                                                                                                            | Verification and timings: yes. The rest: unit-tested only; the server did not produce those events during testing |
| Business policy and lineage | `/policy <change>` (sent as action `assertions`) → **Business impact review** tab                                                                                                                                                                                                                                                                                                                                                         | yes                                                                                                               |

### What the business impact review shows

- **The AI's draft policy:** its scope, rules, examples and assumptions.
- **Each output field and where it came from:** "AI proposed", "Found by analysis" or "Named in request".
  - Each field has its source-backed path: operation, statement, `file:line` and quality (resolved or conservative), plus the condition where there is one.
  - Each field has its own Include/Exclude or Keep/Remove decision and a required reason. Nothing is preselected.
- **Protected fields** (they must not change).
- **Unresolved dependencies.** These are always shown.
- **Reach:** the programs, datasets and field counts from `POST /lineage`.
- **Lineage per field:** a React Flow graph of where the field's value comes from, where it goes, or both. Clicking a field or an edge opens its source.
- **Reviewed draft:** `POST /lineage/review` with decisions, then a diff of the expected changes and assumptions.
- **Confirm:** `POST /criteria` returns a criteria ID.
- **Implement with AI:** `/edit` with the `criteriaId` and the files you choose.

### End-to-end run on 21 Dec

This was one real session (3 live model calls):

1. `/policy Add a 35 percent marginal rate above 3000000 annual taxable income. Keep other rates unchanged.`
   - Sent twice, because hot reload cleared the first review. Both answers were live; the first came from gpt-oss-20b in 2.3 s over 2 attempts.
   - The policy came back with **no roots**, because no fields were named and no files were in scope. The review therefore found nothing to compare.
   - The UI now says so and offers **Trace from file**. This calls `/lineage` with `{file}` to get roots, then `/lineage/review`, with no AI.
2. Tracing from `copybooks/TAXSLAB.cpy`:
   - It reached 4 programs, 3 datasets, 86 fields and 184 dependencies from 48 roots.
   - The AI proposed 4 output fields. The analysis found 7 more, including **PAY-TDS-MON** and **PAY-NET-MON**, each through a 4-step path. One step is `COMPUTE PAY-NET-MON = WS-GROSS-MON - WS-TDS-MON` at PAYROLL.cbl:79.
3. I made the decisions:
   - Included PAY-CESS-ANN, PAY-TDS-MON, PAY-NET-MON and DEPTRPT.\*.
   - Excluded F16-TAXABLE-ANN, F16-REBATE-87A and PAY-TAXABLE-ANN.
   - Each decision had a reason.
4. Draft and confirmation:
   - The server built the draft, which showed 4 added expected changes and 7 assumptions.
   - Confirming returned a criteria ID.
5. Implementation:
   - `/edit Implement the reviewed slab change and fix hard-coded bounds`, scoped to TAXSLAB.cpy and FORM16.cbl.
   - The model was live (gpt-oss-120b, 2.9 s).
   - The proposal added the 3,000,000 slab at .35, changed OCCURS 7 to 8 and the count to 8, and also changed FORM16.cbl.
   - The server warned "wrapped a line longer than column 72".
6. Validate: **Passed**, with compiler, regression and business rules all verified.
   - 3 of 3 builds compiled on each side.
   - The jobs ran with exit 0, and paragraph coverage was 22/22.
   - 89 outputs were compared: 80 unchanged, 9 expected, 0 unexpected and 0 missing.
7. Accept:
   - The server wrote its working copy, and the editor re-read the files.
   - After that, `/readiness` reported `workspace: false`, and even creating a conversation returned `409 stale`. That is the blocker below.
   - I then reset the server copy from the UI.

### Added later on 21 Dec (no backend changes)

All tested in the browser against the real backend; one extra live model call (gpt-oss-120b, 6.6 s).

- **Dependency graph** (frontend plan §4.7):
  - Direct dependencies of the selection have a solid outline and edges; indirect ones (reached through another program, copybook or dataset, including another program's fields) are dashed. From TAXSLAB: FORM16 and TAXCALC are direct; PAYROLL, PAYRPT, PAYSLIPS, DEPTRPT and FORM16OUT are indirect.
  - Hazard badges per program (H/M/L counts from the analyser), filters by kind, "Only affected", and a large-text projector mode that keeps the zoom at 100% or more.
  - Click a node for a details card: the analyser's "why affected" path, the program's hazards with source links, Open source and "Show impact from here". Double-click opens the source.
  - Field tracer: search a data item, e.g. PAY-NET-MON. The map highlights its impact, and a lineage panel shows where its value comes from (48 fields) and goes (5), from `POST /lineage`.
- **Ctrl+P quick open** and the **Ctrl+/ shortcut sheet**. Ctrl+/ is free because COBOL has no comment toggle in the editor.
- **Compiler errors as squiggles.** After a validation, cobc's diagnostics are underlined in the editor, but only while the editor holds exactly the text that was compiled. Otherwise nothing is shown, so a squiggle never points at the wrong line. Tested with a proposal that renamed `WS-PORTION` in its declaration only: cobc reported `src/TAXCALC.cbl:51 error: 'WS-PORTION' is not defined`, and line 51 was underlined after Apply locally. One more keystroke removed it, as intended.
- **Export from the Validation log:** evidence as Markdown (built only from returned fields; missing data says "not provided"), the raw assessment as JSON, and the server's diff as a `.patch`. Downloads only; nothing is uploaded.

### Workspace save, projects and other-files preview (21 Dec, evening)

Built on Chethana's save contract. Tested in the browser against the real project server (no model call:
the new `payroll` workspace id asks for AI consent again, and that grant was left to you).

- **Save all / Ctrl+S.** "Save all (n)" appears in the title bar and the Changes view while files have
  unsaved edits; Ctrl+S (also inside Monaco) commits them as one new revision via `PUT /workspace/files` and
  reloads. Tested: a comment edit in TAXCALC saved as revision `24e0f126`, the server copy matched, the
  status bar showed "1 modified" and no unsaved files.
- **Stale save.** If another save lands first, the 409 is shown as "Save failed. Someone saved a newer
  revision first…" with **Download edits** (a JSON of the unsaved texts and their revision) and **Reload**.
  Nothing is resubmitted. Tested by saving a revision from outside the tab, then Ctrl+S.
- **Restore original** (Changes view, confirmed inline): `POST /workspace/reset` with the revision. Tested:
  TAXCALC came back byte-identical to `demo-repo`, `modified: false`.
- **Unsaved edits and the AI.** The server refuses AI and validation while edits are unsaved, so the UI
  says so first: the chat shows "N files have unsaved edits… save before asking" with a Save button and
  disables the composer; Ctrl+K shows the same reason; explain/tests shortcuts open the assistant instead
  of sending. The old "AI paused: server copy changed" state no longer occurs (saved code is re-indexed).
- **Projects.** The project name in the title bar opens a picker: Payroll and Banking samples, imported
  projects, and import of a ZIP or folder (`POST /api/projects`, analysis only). A project opens in the same
  tab via `?project=`. Editor tabs are now stored per project (they leaked from Payroll into Banking before
  the fix). Tested: Banking opens with its own files, graph and hazard badge (BANKINT L1).
- **Validation refusals in plain words.** The project server compiles only the bundled reviewed sample
  patches; for an AI proposal it answers 403 `restricted`. The run now says "Not run: … Nothing was
  compiled" with the server's message, instead of a bare error. (Unit-tested; not reached live, see above.)
- **"Other files (n)"** under the proposal bar: each other file with +/− counts, a "new file" tag and a
  preview of its first changed lines, with Open and Full diff. Rendered in unit tests with a hand-built
  proposal; a live multi-file proposal was not produced in this session.
- **Code size.** Save logic, sidebar wiring, editor actions and overlays moved out of `IdeApp.tsx` (468
  lines after the merge, now 343; the rest is prop wiring). `PolicyReviewView.tsx` is 218 lines, with the
  decision and implement steps in `PolicyDecision.tsx`.

## Checks

- `tsc --noEmit` passes at the root and in `apps/web`. Prettier passes.
- `vitest run`:
  - 392 of 395 tests passed.
  - The 3 failures are the known cobc-heavy server tests that hit the 5 s timeout under parallel load (`harness.test.ts`, `propose.test.ts`). Those two files pass alone, 9 of 9.
  - Web: 129 of 129 pass, 9 of them new in `test/lifecycle.test.ts`.
- After the later additions: `vitest run` 402 of 404 (the 2 failures are the same `propose.test.ts` timeouts; that file passes alone, 2 of 2). Web: 138 of 138, 9 more in `test/graph.test.ts`.
- After the workspace integration: `vitest run` 418 of 421 (the 3 failures are the same cobc timeouts in
  `harness.test.ts` and `propose.test.ts`; those files pass alone, 9 of 9). Web: 147 of 147, 9 more in
  `test/workspace.test.ts`. Root and web `tsc` pass; Prettier passes.
- `pnpm --filter @cobalt/web build` succeeds.

## Outstanding requirements

### Needs Abhiram / Chethana (workspace and files)

0. **Execution is restricted (new, the main blocker for the demo flow).** The project server validates only
   the bundled reviewed sample patches; every AI proposal gets 403 `restricted`, so it can't be compiled,
   run or accepted. The UI explains this honestly. Is an isolated runner planned before the demo, or should
   the demo use the reviewed patches only? (Never presented as AI output in the UI.)
1. ~~Synchronise the working copy~~ **Done** in `feat/workspace-execution`: saves and accepts create indexed
   revisions, and the UI is wired to them.
2. **File service:** save is done; create, rename and delete remain. Generating new files (`newFiles`)
   still needs create.
3. **Workspace import:** folder/ZIP import, a project list and the banking sample are done (picker in the
   IDE). Still missing: indexing progress, and AI for imported projects (analysis only today).
4. **Test generation and running per program or paragraph** (`B4` in the frontend plan). The Tests tab currently shows the validation run's real inputs only.
5. **Compile without a proposal**, for Problems while editing.
6. **Export** of the code and the evidence.

### Needs Advaith (AI v1)

1. **Policy without roots.** A `/policy` request with no named fields and no `scope` returns `policyReview.roots: []`, so the lineage review is empty.
   - Should `assertions` infer scope, or must the client always send `scope`?
   - The UI works around it with "Trace from file".
2. **Policy reviews and proposals are lost on refresh.** `policyReview`, `criteria` and `proposal` are not part of the stored `Turn`. A conversation reopened from history shows the text but can't reopen its policy review or validate its proposal.
3. **Revise reliability**, from 22 Dec. A revised proposal was often rejected as `invalid_output`, because its anchors were written against the already-revised text. Please confirm whether Phase 3 fixed this.
4. **Formatter output.** One AI edit came back wrapped past column 72 (the server warned). Earlier proposals put a comment marker outside column 7. A rename (`WS-PORTION` → `WS-SLAB-PORTION`) kept the old padding, so `PIC` moved right instead of staying aligned with the lines around it.

### Frontend still to do

- **Not yet run live:**
  - repair, including the numeric-literal mode
  - scope-expansion and clarification replies
  - `waiting_for_rate_limit`

  The server didn't produce these during testing; they are unit-tested only.

- **Not yet run live after the workspace merge:** a model call on the new project server (needs your AI
  consent for the `payroll` workspace), a multi-file proposal, and the policy review flow after its split.
- **Code size:** `IdeApp.tsx` is 343 lines, mostly prop wiring.
- **Mocks:** none exist. Every screen uses the real backend, or says that a backend route is missing.
