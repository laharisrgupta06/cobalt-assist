# Frontend status · 24 December 2026

Branch `feat/web-ide` (Sushant). It includes `feat/ai-intelligence` at `bf5ded0` and Chethana's
`feat/workspace-execution` at `5ebf5e7` (revisions, save contract, projects; see
[workspace integration](WORKSPACE_INTEGRATION.md)), both merged locally with no conflicts. The UI uses only
the documented routes; no backend, core or shared validation code was changed by the frontend.

## What works now

Everything below was tested in the browser against the real backend: `cobc` 3.2.0 and Groq models. In the
tests, "live" means a fresh model call, not a cached one.

| Area                        | What the user can do                                                                                                                                                                                                                                                                                                                                                                                                                      | Tested live                                                                                                           |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| IDE shell                   | Explorer, search, tabs, editable working copies, bottom panel, assistant, shortcuts, context menu                                                                                                                                                                                                                                                                                                                                         | 21 Dec                                                                                                                |
| Inline edit (Ctrl+K)        | Select code → prompt → red/green preview → Apply locally (Alt+Enter, one undo step), Reject (Esc), Revise, Full diff                                                                                                                                                                                                                                                                                                                      | 22 Dec                                                                                                                |
| Proposal lifecycle          | **Validate** → verdict + separate compiler / regression / business-rule badges → **Ask AI to repair** (optionally "one number only", `repairMode: numeric_literal`) → **Accept validated change** (server accept with `runId`, after an explicit confirmation) → files re-read from the server                                                                                                                                            | Validate and Accept: yes. Repair: not run live (see below)                                                            |
| Validation outputs          | Bottom panel tabs filled from the returned `ValidationResult` / `Assessment`, verbatim: Compiler (both builds, commands, diagnostics, logs), Execution (job steps, exit codes, coverage), Tests (sample and boundary inputs, thresholds), Comparison (record-by-record differences with classification), Validation log (verdict, verification, assertions, coverage gaps, stages). Candidate `cobc` diagnostics also appear in Problems. | yes                                                                                                                   |
| Working copy                | Unsynced local edits are marked in Changes, the status bar and the assistant. Validation is blocked when the proposal's files have local edits. `/readiness` drives an "AI paused: server copy changed" indicator after accept. A confirmed **Reset server working copy** keeps browser edits.                                                                                                                                            | yes                                                                                                                   |
| Phase 3 stream              | `waiting_for_rate_limit` (countdown, Stop stays available); completed text replaces streamed tokens; `verification` badge; `timings`; `clarification`; `scopeExpansionRequired` with selectable `suggestedTargets` sent as `targets` in a fresh message; 422 `invalid_output` message that keeps the selection                                                                                                                            | Verification, timings, rate-limit wait and scope expansion: yes. Clarification and `invalid_output`: unit-tested only |
| Business policy and lineage | `/policy <change>` (sent as action `assertions`) → **Business impact review** tab                                                                                                                                                                                                                                                                                                                                                         | yes                                                                                                                   |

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

### Execution states, restored conversations and live AI checks (24 Dec)

No backend, core or shared validation code was changed. The server's execution restrictions are untouched.

- **Execution states.** The title bar and the **Execution and tests** view say what this server can run, why,
  and what still works: isolated execution, reviewed samples only, analysis-only import, compiler unavailable,
  Docker unavailable, or unknown.
  - "Isolated" and "Docker unavailable" need a server signal that does not exist yet, so they are unit-tested
    only. **Proposed field** on `GET /ai/v1/readiness`:
    `execution?: { mode: "isolated" | "reviewed" | "none"; docker?: "available" | "unavailable"; reason?: string }`.
    Without it the UI assumes the current reviewed-samples-only rule.
- **Refused is never success.** A refused run shows **Not validated**, the reason and the server's message, with
  no verdict or check badges. Tested live: an AI proposal got 403 `restricted`.
- **Reviewed sample change.** The Payroll sample can be loaded, validated and approved, labelled as a bundled
  sample and not AI output. Tested with real `cobc`: 3 of 3 builds on each side, jobs exit 0, coverage 22/22,
  89 outputs compared (80 unchanged, 5 expected, 0 unexpected, 4 missing expected), verdict **Needs review**.
  Approval stays locked until the findings are acknowledged. The original was restored afterwards.
- **Restored conversations.** Reopening a conversation loads its proposals by `proposalId` and shows each as
  waiting, accepted, rejected, replaced, stale or expired. Tested live: a restored proposal was reopened and
  rejected, and its card updated. Criteria, policy reviews and evidence show "not kept" until the server
  stores them.
- **Automatic `/policy` scope.** Known files that are attached, `@`-mentioned, named in the text or copied by the
  selection are sent as `scope`. Tested live: naming TAXSLAB sent `copybooks/TAXSLAB.cpy`, and the review came back
  with roots and 5 possibly missing fields, with no manual scope.
- **Wider scope after a revision.** The form now starts a new edit that repeats the earlier instructions; before,
  it resent only the last one as a revision. Proposals also list requested files they leave unchanged.

#### Live AI run on Payroll (24 Dec, Groq, bundled demo source only)

| Check                                | Result                                                                                                           |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Explanation and follow-up            | Worked. The follow-up had a verified citation; the first answer did not (Advaith, item 5)                        |
| Selected-code edit                   | Worked, but moved `PIC` 5 columns right (Advaith, item 3)                                                        |
| Revise                               | Worked: `PIC` realigned, no `invalid_output`                                                                     |
| Reject                               | Worked, from the editor and from a restored conversation                                                         |
| `/policy` → review → draft → confirm | Worked, criteria ID returned                                                                                     |
| Multi-file proposal and Other files  | First attempt changed only FORM16. Regenerate changed TAXSLAB and FORM16, and Other files showed the second file |
| Scope expansion                      | Shown and resent correctly, but the change could not be completed (Advaith, item 6)                              |
| `waiting_for_rate_limit`             | Seen live (26 s)                                                                                                 |
| Clarification                        | **Not seen.** Two vague requests got invented values instead (Advaith, item 7)                                   |

Not run live: repair, `invalid_output`, and validating or accepting an AI proposal (refused by design).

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
- 24 Dec: all 441 tests pass (web: 167). The cobc-heavy `harness.test.ts` and `propose.test.ts` (9 tests) were
  run separately from the other 432 to avoid the timeouts above. Root and web `tsc` and Prettier pass.
- `pnpm --filter @cobalt/web build` succeeds.

## Outstanding requirements

### Needs Abhiram / Chethana (workspace and files)

0. **Isolated runner.** Abhiram is building a Docker runner. Until it is verified, AI proposals cannot be
   compiled, run or accepted, and the UI says so. When it lands, please report it through the `execution` field
   proposed above.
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

1. ~~Policy without roots~~ **Done in the UI:** `scope` is sent automatically when files are known.
2. **Conversation persistence.** Proposals are restored through `GET /proposals/:id`. `criteria`, `policyReview` and
   validation evidence still need to be stored on the turn.
3. **PIC alignment**, reproduced on 24 Dec (gpt-oss-120b, live):
   - File `src/TAXCALC.cbl`, selection line 12 column 12 to line 12 column 48, action `edit`.
   - Instruction: "Rename WS-PORTION to WS-SLAB-PORTION in this declaration only. Do not change any other line."

   ```text
   original:    |           05  WS-PORTION          PIC 9(9)V99.
   replacement: |           05  WS-SLAB-PORTION          PIC 9(9)V99.
   ```

   The model kept the 10 spaces of padding. Revising with "Keep PIC in the same column as the other fields."
   returned the correct alignment.

4. **`invalid_output` on revise** did not recur in 2 revisions on 24 Dec, so there is no failing payload to send.
   In the second one gpt-oss-20b failed with `json_validate_failed` (400), and the 120b fallback then answered.
5. **Bare source labels.** An `/explain` answer cited "S2" and "S4 lines 52-53" without brackets. They were not turned
   into citations, so the answer showed as unverified.
6. **Inserting a line always asks for a wider scope.** "Also add a comment line above it" returned
   `scopeExpansionRequired` for target 12-12, and again for the suggested 10-13, which surrounds the insertion point.
7. **Vague requests get invented values.**
   - `/edit Change the rate to the new value.` changed the first slab from .05 to .06. `edit` has no clarification field.
   - `/policy Make high earners pay more tax.` returned a threshold of 2,000,000 and a rule adding a flat 0.05,
     with an empty clarification.

### Frontend still to do

- **Not yet run live:** repair (including the numeric-literal mode), a clarification reply, `invalid_output`, and
  the isolated and Docker-unavailable states.
- **Deferred by agreement:** the size of `IdeApp.tsx` (about 380 lines) and unused hook cleanup.
- **Mocks:** none exist. Every screen uses the real backend, or says that a backend route is missing.
