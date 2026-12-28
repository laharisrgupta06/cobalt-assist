# Frontend status · 25 December 2026

Branch `feat/web-ide` (Sushant). It includes `feat/ai-intelligence` at `bf5ded0` and Chethana's
`feat/workspace-execution` at `5ebf5e7` (revisions, save contract, projects; see
[workspace integration](WORKSPACE_INTEGRATION.md)), and is built on `integration/phase5c` at `d0d87da`. All merged
with no conflicts. The UI uses only
the documented routes; no backend, core or shared validation code was changed by the frontend.

## What works now

Everything below was tested in the browser against the real backend: `cobc` 3.2.0 and Groq models. In the
tests, "live" means a fresh model call, not a cached one.

| Area                        | What the user can do                                                                                                                                                                                                                                                                                                                                                                                                                      | Tested live                                                                                                           |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| IDE shell                   | Explorer, search, tabs, editable working copies, bottom panel, assistant, shortcuts, context menu                                                                                                                                                                                                                                                                                                                                         | 21 Dec                                                                                                                |
| Inline edit (Ctrl+K)        | Select code → prompt → red/green preview → Apply locally (Alt+Enter, one undo step), Reject (Esc), Revise, Full diff                                                                                                                                                                                                                                                                                                                      | 22 Dec                                                                                                                |
| Proposal lifecycle          | **Validate** → verdict + separate compiler / regression / business-rule badges → **Ask AI to repair** (optionally "one number only", `repairMode: numeric_literal`) → **Accept validated change** (server accept with `runId`, after an explicit confirmation) → files re-read from the server                                                                                                                                            | Yes, including both repair buttons (26 Dec, see below)                                                                |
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
  projects, and import of a ZIP or folder (`POST /api/projects`). A project opens in the same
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
  - "Isolated" and "Docker unavailable" come from the fields that `feat/workspace-execution` adds to
    `GET /ai/v1/readiness` (`mode`, `dockerAvailable`, `isolatedRunnerOperational`, `reason`, ...). That branch is
    not in `integration/phase5c`; both states were checked in a local trial merge (25 Dec, below). Without the
    fields the UI assumes the current reviewed-samples-only rule.
- **Refused is never success.** A refused run shows **Not validated**, the reason and the server's message, with
  no verdict or check badges. Tested live: an AI proposal got 403 `restricted`.
- **Reviewed sample change.** The Payroll sample can be loaded, validated and approved, labelled as a bundled
  sample and not AI output. Tested with real `cobc`: 3 of 3 builds on each side, jobs exit 0, coverage 22/22,
  89 outputs compared (80 unchanged, 5 expected, 0 unexpected, 4 missing expected), verdict **Needs review**.
  Approval stays locked until the findings are acknowledged. The original was restored afterwards.
- **Restored conversations.** Reopening a conversation loads its proposals by `proposalId` and shows each as
  waiting, accepted, rejected, replaced, stale or expired. Tested live: a restored proposal was reopened and
  rejected, and its card updated.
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

### Safeguards and recovery on Phase 5C (24 Dec, evening)

Tested in the browser against the real Phase 5C server with a **scripted provider** and a temporary data folder:
no AI credits were used, and the answers below are fixtures, not AI output. No backend file was changed.

| Check                     | Result                                                                                                                                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Discard confirmation      | Names the file and focuses **Keep edits**. Keep and Esc leave the edit; only **Discard edits** removes it                                                                                                                |
| Unsaved edits             | The assistant is disabled and offers **Save all**. The client also refuses AI, lineage, criteria, validate, accept and the legacy `change/*` requests (unit-tested per route)                                            |
| Save all                  | One new revision; the page reloads on it                                                                                                                                                                                 |
| Conflict between two tabs | The second save got 409, was not resubmitted, and the edits survived the reload as a notice with Download and Discard. **Bug fixed:** saving in one tab used to delete the other tab's stored edits on the same revision |
| Consent continuation      | The question waits, then continues after **Allow**. Cancelling during Revise leaves the proposal unchanged with no false error                                                                                           |
| Proposal recovery         | The proposal under review came back after a page reload and after a server restart, with "Nothing was applied; validate it again". One whose message had left the 16-message history was restored and rejected           |
| Revise after recovery     | From another conversation, the UI opens the proposal's own one and asks to send again; the revision then replaced it                                                                                                     |
| Repeated revision         | The server answered 422 `invalid_output`; shown with Retry, proposal unchanged                                                                                                                                           |
| Policy review recovery    | Decisions, reasons, the reviewed draft and the confirmation came back after a reload. A confirmed review is read-only                                                                                                    |
| Clarification             | Shown for a policy whose field the server could not place                                                                                                                                                                |
| Answer labels             | live, cached with its time, or test fixture; "from saved conversation" on restored ones. The live label was seen in the live run below                                                                                   |

- **`/policy` scope.** Phase 5C looks for a policy's field only inside a non-empty `scope`. With only a program attached,
  "using SLAB-RATE" was answered with a clarification, because the field is declared in TAXSLAB. The UI now also
  sends the files that declare the named fields, or else the attached program's copybooks.
- **Limits.** A review traced with "Trace from file" has no `reviewId`, so the server does not save its decisions.
  Fixture answers are recognised by provider id (`fake`, `mock`, ...), because the server sends no explicit flag.

#### Live AI check of the Phase 5C fixes (24 Dec, Groq, bundled Payroll source only)

Run on `bdc4e05` with five live model calls, none cached. Nothing was applied; the test conversations and their
proposals were deleted afterwards. One run per check, so a pass is not a guarantee.

| Check                       | Result                                                                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PIC` alignment on a rename | **Fixed.** `WS-PORTION` to `WS-SLAB-PORTION` changed one line and `PIC` kept its column (gpt-oss-120b)                                           |
| Vague `/policy`             | **Fixed.** "Make high earners pay more tax" returned a clarification with no model call                                                          |
| Insert a comment line       | **Not fixed.** Asked for a wider scope both as a revision and as a fresh edit (gpt-oss-120b)                                                     |
| Vague `/edit`               | **Not fixed.** "Change the rate to the new value" proposed `VALUE <NEW-RATE>`, which is not valid COBOL, with no clarification (gpt-oss-20b)     |
| Source labels               | **Not fixed.** The explanation wrote "Evidence: S4 lines 41-50" without brackets, so it had no citations and was marked unverified (gpt-oss-20b) |

### Isolated Docker runner (25 Dec)

The runner is still only on `feat/workspace-execution`. It was tested in a **local trial merge** of `760a69d` into
this branch (no conflicts, not pushed), with a locally built `cobalt-runner` image. No backend, core or shared
validation code was changed.

Everything below appears only when `/readiness` reports `aiGeneratedExecution` or `standaloneCompilation`. On the
current `feat/web-ide` server the UI still says **Reviewed samples only**.

- **Test your edits** (Execution and tests). Runs unsaved edits against the saved code through
  `POST /execution/validate`, after a review checkbox for each run. The person says what should change: nothing, or
  chosen outputs, optionally only for records that match a condition. A run never saves or approves anything, and it
  is marked outdated when the edits change.
  - The server compares with the saved revision, so edits have to be tested **before** saving. This is the only
    execution route the UI allows while there are unsaved edits.
  - "Nothing" is sent as a scope that matches every record with an empty `expectChange`, because the server rejects
    an empty scope.
- **Test one program (26 Dec).** "What should be tested?" offers the whole project or one program, which runs only
  the jobs that program needs: PAYRPT also runs PAYROLL, and TAXCALC is tested through PAYROLL. The server works the
  jobs out from `cobalt.json`. Every verdict of such a run says "(PAYRPT only)", and the results and exported evidence
  list what was left out. It is a preview of your own edits: accepting an AI change always needs the full run. The
  choice is not offered on Banking, because all its programs run in one job.
- **Compile saved code.** `POST /execution/compile`, with the compiler's verbatim output, Problems and editor markers.
- **Where it ran.** Results and exported evidence say "ran in Docker" or "ran without Docker" when the server
  sends `executionMode`, and nothing otherwise.
- **Plain reasons.** Runner codes are explained (for example, start Docker, then **Check again**). Unknown codes are
  shown as the server sent them. A runner that never started ("Not run") is separate from one that failed ("No result").
- **Saved code does not compile.** The server then stops with `compile-failed` before compiling the change, so the UI
  says that the saved code is at fault, for proposals too.

| Browser check (Payroll, real Docker runs)       | Result                                                                 |
| ----------------------------------------------- | ---------------------------------------------------------------------- |
| Add 1 to every tax amount, "nothing" expected   | **Needs review**: 83 outputs compared, 42 unexpected                   |
| Same edit, affected outputs chosen              | **Passed**                                                             |
| Add 5 only above 10 lakh, matching condition    | **Passed**: 27 expected, 0 unexpected, 0 missing                       |
| Misspelt data name                              | **Compilation failed**, marked on line 23 and listed in Problems       |
| Compile saved code, good and broken             | 3 of 3 programs, then the real `cobc` error                            |
| AI proposal (scripted model, not a live one)    | Broken edit blocked from accepting; its repair passed and was accepted |
| Docker unreachable (server on a missing socket) | **Docker unavailable** with the reason; the runner tools are hidden    |

#### Release candidate (25 Dec)

`integration/release-candidate` is `integration/phase5c` plus `feat/workspace-execution` at `760a69d`, with no conflicts.

- **Checks:** typecheck, build, `check:env` and `demo:verify` pass, and so do 492 tests (2 skipped). With Docker on, the
  runner's own suites pass (20 tests), including the banking CRLF case that failed before. A fresh clone installs and builds.
- **Rehearsal:** 45 of 45 API steps on Payroll and banking, with a scripted model, real Docker runs and server
  restarts: citations, recovery, 409 and 403 refusals, approval, export and reset. An edit made after approval is
  deliberately left out of the export.
- **Banking in the browser:** opens, compiles, and a scripted proposal survives a reload. A rule change sent as `/edit`
  is flagged and cannot be accepted, because `/edit` expects unchanged output. Use `/policy` for rule changes.
- **One live AI change** (Groq `gpt-oss-120b`, one call, Payroll, temporary copy): proposed, validated in Docker (83 of 83
  outputs unchanged, 22 of 22 paragraphs run) and accepted as a new revision, original untouched. **The edit was not
  what was asked:** asked to swap the factors of a multiplication, the model added a `MOVE` that the next line
  overwrites. It passed because it changes no output. A pass proves the output is unchanged, not that the request was
  met, so the diff still needs a person's review.

#### Live `/policy` rule change through Docker (25 Dec)

Release candidate, Payroll, temporary copy, Groq. Rule: raise the top slab (above 2400000) from 30% to 32%. Four live
calls: three to draft the policy and one for the code.

| Attempt                                            | Model        | Drafted rule                                                                    |
| -------------------------------------------------- | ------------ | ------------------------------------------------------------------------------- |
| "Raise the top slab SLAB-RATE from 30% to 32% ..." | gpt-oss-120b | **Wrong:** tax rises by exactly 0.02, not 2% of the excess; example also wrong  |
| "... marginal SLAB-RATE ... Check PAY-TAX-ANN"     | gpt-oss-20b  | **Wrong:** compared 2400000 with the tax, not the taxable income; example wrong |
| The wording below, after a minute's wait           | gpt-oss-120b | **Right**                                                                       |

> /policy For PAY-TAXABLE-ANN above 2400000, change the marginal tax rate on the excess from 0.30 to 0.32. PAY-TAX-ANN
> rises by the rate difference times the excess.

- **Review:** that wording does not name `SLAB-RATE`, so the analysis first found one extra field. **Trace from file** on
  `copybooks/TAXSLAB.cpy` (no AI) found ten. Seven were included and three excluded; each needs a typed reason.
- **Code:** with only `TAXSLAB.cpy` allowed, the AI changed `.30` to `.32` on the right line and nothing else.
- **Validation in Docker:** compiler, regression and business rules verified; 83 outputs, 66 unchanged, 17 expected,
  0 unexpected, 0 missing. All 8 payslip tax increases were recalculated separately and match exactly. Accepted as a
  new revision, original untouched.
- **Limits seen:** the wrong rules would have blocked a correct change, and only the reviewer could notice. Requests
  close together can fall back to the smaller model.

**Rules in plain words (added after this run):** the review and the chat card now say what the server will check, for
example "PAY-TAX-ANN must go up by 2% (0.32 − 0.30) of the part of the original PAY-TAXABLE-ANN above 2400000", with a
worked example, and warn when a change is a fixed amount below 1. The text comes from the rule itself
(`apps/web/src/ide/ruleText.ts`), not from the AI's description, which is shown separately with the exact rule one click
away. Checked in the browser on the three saved policies above, without a new AI call: both wrong ones are now visible.
It explains the rule; it does not decide whether the rule is what was asked for.

A live repair through Docker was tested on the banking project by Abhiram, through the API and on commit `760a69d` of
`feat/workspace-execution` (`docs/LIVE_BANKING_VERIFICATION.md`). That run also found two limits to avoid in a demo:

- A question containing "business rules" is routed to rule drafting. Start it with `/explain` to get an explanation.
- Automatic policy drafting failed on the banking minimum balance rule, and it can express only one numeric condition.

Not tested: a live repair started from the new UI, and setup of the release candidate on a second computer. The new UI
has no button for `GET /export`.

### Live AI on the demo laptop (26 Dec)

`main` at `9354b4e`, with the isolated runner enabled in `.env`. Nothing was accepted, so both projects are unchanged.

- **Payroll:** the explanation was correct, the `/policy` wording above gave the right rule on the first try, and the
  one-line change passed in Docker (17 expected, 66 unchanged, 0 unexpected).
- **Banking:** the explanation was correct, and a behaviour-preserving `/edit` of `WITHDRAW` passed in Docker (10 of 10
  unchanged). `/policy` for the minimum balance asked for an exact field name and called no model.
- **Citations:** explanations often name sources in plain text, so the app marks them as unverified.

Fixed after this run:

- The dependency graph was blank on 3 of 4 reloads of banking; its boxes now always have a size (0 of 4 blank).
- Code in chat answers was dark on dark until a file had been opened.
- The message box was squashed when the page loaded with the AI panel hidden.

**Repair, live from the UI (`FORM16`, off-by-one loop test, 8 of 83 outputs changed):**

- **Ask AI to repair** ran, but all three live repairs kept the wrong comparison. Every run blocked the change.
- **Revise** with one sentence naming the mistake passed in Docker (83 of 83 unchanged). Nothing was accepted.
- After two repairs the server refuses a third, so the bar now hides the repair buttons and points to Revise.

### AI reliability (26 Dec, `fix/ai-reliability`)

What changed, all in `apps/server/src/ai/`:

- **Refused changes.** Two copying mistakes in the model's answer are corrected: line numbers copied from the prompt, and
  a wrong end line when the quoted lines are exact. The start line is never moved, and other text is still refused.
- **Second model.** When an answer is refused, the next model is told why. This adds no call.
- **Repairs.** The prompt shows the changed lines and says that measured failures outrank the wording of the request. A
  repair that only changes spacing is refused. The limit of two repairs and all validation checks are unchanged.
- **Source labels.** "(S1, S2)", "S4 lines 41-50" and "[[S8-S11]]" are now read as sources. Every source is still
  checked. A label that was never supplied adds a warning.
- **Repair one number only.** It worked only for changes made to approved line ranges, which the UI rarely sends, so the
  button would usually have failed. It now works for any changed number in a `VALUE` clause, and is shown only then
  (`numberRepair` on the proposal).

Live results (Groq, Docker, temporary copy of the samples):

| Check                                   | Before      | After                                                                 |
| --------------------------------------- | ----------- | --------------------------------------------------------------------- |
| The same 8 change requests              | 7 of 8      | 7 of 8. The one refused before now passes; another gave wrong totals. |
| `FORM16` repair that kept the mistake   | 0 of 3      | 3 of 3                                                                |
| Repairs of 4 planted or replayed faults | not run     | 4 of 4 (3 Payroll, 1 Banking)                                         |
| Repair one number only                  | never tried | 2 of 2 (0.36 to 0.35 through the API, 0.33 to 0.32 in the UI)         |
| Explanations citing only real sources   | 3 of 4      | 6 of 6 (5 Payroll, 1 Banking)                                         |

- The wrong change compiled but left `EMP-SPL-MON` out of the monthly total. Validation caught it: 21 of 83 results
  changed.
- Asked again outside those 8, the AI wrote `ADD A TO B TO C GIVING D`, which does not compile. One repair fixed it.
- These are small samples, and the AI still makes mistakes. Validation decides, and a person reads the diff.
- A question sent through the API without `filePath` can still get an answer that misses the program's own logic. The UI
  attaches the program that a question names.

### File operations (26 Dec, `feat/file-operations`)

What the user can do:

- **Create, rename and delete** COBOL programs and copybooks from the Explorer: the "New file" button, the "..." button on
  a file, or a right-click. Imported projects have this too, because nothing is compiled or run.
- Rename and Delete list the programs that use the file. `COPY` and `CALL` lines are not rewritten.
- Files named in `cobalt.json` cannot be renamed or deleted, and the menu says why. Everything is blocked while there
  are unsaved edits, while a proposal is open or while the AI is answering.
- **Restore original** undoes all of it. A file that was added later cannot be brought back, and the dialog says so.
- **The AI can create a file.** Name it in the request, for example `@copybooks/BANKRATE.cpy`. The message box shows
  "The AI may create ..." before anything is sent.

Bugs found while trying it in the browser, all fixed:

- "Apply locally" stayed grey for a proposal with a new file, because the server sends an empty original for it.
- The AI put a constant in the `LINKAGE SECTION`. It compiled without a warning and crashed. Its repair then dropped the
  new copybook but kept using it. Both are now refused before a run, and the prompt (`assistant.v15`) says where such data belongs.
- After undo, discard or restore, the tab of the removed file stayed open, empty or with an error.
- After a page reload, an unsaved new file showed an error instead of its text.
- "Unknown identifier WORKING-STORAGE" was shown for a normal COBOL section name.

Live results (Groq, Docker, temporary copy of the samples):

| Check                                                            | Result                                                                                                                                       |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Banking: move the 1.02 factor into a new copybook                | Crashed in the first run, before the fix. The next one passed in Docker, was accepted and saved                                              |
| Payroll: move `WS-COUNTERS` into a new copybook                  | 3 of 3 correct. One passed in Docker (83 of 83 records unchanged), was accepted and saved. The others were applied locally, undone and saved |
| The same 8 change requests with the new prompt, 20 seconds apart | 5 of 8. All 3 failures came from the backup model `gpt-oss-20b`                                                                              |
| Those 3 again, a minute apart                                    | 2 of 3, both from `gpt-oss-120b`. For the third, Groq returned an error for that model, and the backup left out a full stop                  |

- Validation stopped every wrong change: one crashed, one changed 41 records and the others did not compile.
- Repeated on the merged code later that day, a minute apart: 7 of 8, all by `gpt-oss-120b`. The failed one changed an `IF` to
  `EVALUATE` but kept its `END-IF`, so it did not compile.
- One request uses most of the free limit per minute of the main model. At that time the next one then went to the weaker
  backup model. Since 27 December the server waits for the main model instead (see the section on the compile check below).

### AI on imported projects (26 Dec, `feat/ai-imported-projects`)

Since 28 Dec imported code can be compiled and run in Docker: see "Running imported projects" below.

Server changes (for Abhiram to know): `workspace/projects.ts` gives imports the AI provider, and `ai/assistant.ts`,
`ai/sessions.ts`, `ai/drafts.ts`, `ai/grounding.ts` and `ai/anchors.ts` changed. The rule that imported code is never
compiled, validated or accepted is unchanged, and tested.

- **Asking and suggesting** work as on the samples, after **Allow for this project**. The box says that this is your
  own code and where it goes. Allowing one project never allows another. Data files are never sent, and answers are
  not cached.
- **Every suggestion says "Not validated: imported code is never run here."** It can be revised, rejected or applied
  to your local copy. There is no Validate, repair or accept button.
- **`/policy` is not offered**, because it needs a run. Typing it gets a plain explanation, and nothing is sent. `/fix`
  is offered since 29 December: see below.
- **Tagged sources.** Many real COBOL files number or tag their lines in columns 1-6 and 73-80. The AI now sees only
  the code columns. A changed line loses its tags, and the suggestion says so.
- **Limits.** Only fixed-format sources are analysed. The AI has no test results to learn from on these projects, so
  compile and test a suggestion yourself.

### `/generate`, `/policy` and `/test` (29 Dec)

No command answers "The server rejected the request as invalid" any more. Each one works, or says what to type next.
`tests/e2e/commands.spec.ts` runs all eight with nothing open, a file open, lines selected, a file named in the text,
unsaved edits and an imported project.

- **`/generate`** without a file name asks what the new file should be called and suggests a free name in the right
  folder. No AI request is spent on that. With a file open it also offers to add the code there, as an `/edit`.
- **`/policy`** shows the same rule card as `/edit`, but only settles the rule. **Write the change with AI** appears after
  **Confirm this rule**. No COBOL field name is needed. If one is named, the **Business impact review** is offered too.
- **`/test`** says that its ideas are words and that nothing was run, and opens **Test your edits**. For an import it opens
  **Compile and run**.
- **A command without a description** (`/edit`, `/generate`, `/policy`), or without a file (`/explain`, `/impact`, `/test`,
  `/refactor`), says what is missing. No AI request is spent.
- **Whole lines in Windows files.** Selecting whole lines (Ctrl+A, or dragging beside the line numbers) in a file with
  Windows line ends made every AI request fail with "Invalid selection". A fresh copy of the project on Windows has such
  files. The end of the selection is now counted without the line end.

### Typed `/fix` (29 Dec)

Typing `/fix` used to fail always, because the chat never said which change to repair. Now:

- **A change is under review:** `/fix` repairs it, with what you typed and the test results. If it is not validated yet,
  the chat says so. A change from another conversation is repaired there.
- **The saved code does not compile:** the AI gets the compiler's errors and the lines that changed since the code last
  compiled. Its repair is compiled before you see it. **Validate** then compares it with your last saved code that did
  compile, and says so, because broken code has no results to compare with.
- **The code compiles:** a described problem is handled as a change, with its rule card. With nothing typed, the chat asks
  what is wrong.
- **Imports** can use it too. They have no test results, so the compiler's answer is all that a repair gets.
- **Unsaved edits:** the message box still asks you to save first.

### Compile check before review (27 Dec, PR #20 by Abhiram)

Server changes: an AI edit to a bundled sample is compiled in Docker before it is shown. A compiler error goes back to the
main model once, then to the backups. If no try compiles, the last one is shown with "Does not compile" and the compiler's
message. Code changes wait up to a minute for the main model. Imported projects are not compiled.

| Check                                                    | Result                                                                                                      |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| The same 8 change requests, live, a minute apart         | 8 of 8, all by `gpt-oss-120b`. One answer was refused first and one hit the rate limit; both then succeeded |
| Broken answer, then a good one (scripted, real compiler) | Only the good edit is shown, with "2 attempts"                                                              |
| Four broken answers (scripted, real compiler)            | The last one is shown with the warning in the editor and in the chat                                        |
| Second edit straight after the first (scripted)          | Countdown for the main model, and Stop works                                                                |

- Seven of the eight live edits kept all 83 outputs the same, as asked. The eighth changed the standard deduction, so 79
  outputs changed and it was marked "needs review".
- Pressing Stop no longer shows the browser's own text "signal is aborted without reason".

### Rule changes and AI repairs (27 Dec, `fix/rule-change-warning`)

An ordinary `/edit` is tested as "no result should change", so a correct rule change is reported as "Needs review". Found
live on the banking sample, with the rule "reject a savings withdrawal that leaves less than 1000":

- The first edit was right. Only records 0003 and 0009 changed (999.00 and 999.99 left), and both were listed as unexpected.
- **Ask AI to repair** then removed the rule. That version passes, because all 10 results are the old ones again.

The validation row now says both things: after the first test, that the differences may be the requested rule and how to keep
them; after a repair that changes no result, that the rule may be gone. The verdicts and the accept rule are unchanged.
Checked in the browser with the same two answers replayed by a scripted provider and real Docker runs.

- **Still open (server, for Abhiram):** the repair prompt (`ai/prompts/assistant.ts`) puts test results above the request.
  It should not do that when the test had no expected changes.
- **Test your edits** takes one condition, and this rule needs two (savings account, balance below 1000), so it cannot pass
  there either.

### Running imported projects (28 Dec, `phase3/run-imports`)

The rule is now: imported code is never compiled or run without Docker. The routes are in
[API contracts](API_CONTRACTS.md).

- **Import file** is beside **Import ZIP** and **Import folder**, in the project window and on the welcome page. It takes
  several files at once, such as a program with its copybooks. The project opens after every import.
- **Compile** and **Run program** are in the **Execution and tests** view. What the program printed, its errors and its
  exit code are in the **Execution** tab. An error opens its file at the right line, also in a copybook.
- **Labels.** The title bar says "Compile and run" while Docker works. Without it, it says "Analysis only" and why.
- **AI suggestions** say whether they were compiled, and that their results were not compared. There is still no
  Validate, repair or accept button.
- **Limits.** A program gets no data files and no typed input, and stops after 10 seconds. Programs that use system calls,
  or calls and file names that are only known at run time, are refused with their line.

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
- On Phase 5C (24 Dec, evening): all 468 tests pass (459, plus the 9 cobc-heavy ones run separately). Web: 190,
  23 of them new. Root and web `tsc` pass, and Prettier passes on the changed files.
- 25 Dec: all 484 tests pass in one run with a 30 s timeout and 4 workers. Web: 206, 16 of them new in
  `test/runner.test.ts`; the same 206 pass in the trial merge. Root and web `tsc`, Prettier (changed files) and the
  web build pass. In the trial merge with Docker on, the runner's own Docker suites also passed (20 tests).
- 26 Dec, control-by-control check of the IDE in the browser (both samples, dark and light, 390 to 1440 px wide). Fixed:
  - **Map:** double-click opens the file (it zoomed instead), line labels show on hover, the details card stays off the
    clicked box, the zoom buttons no longer cover boxes.
  - **Impact of a program** now covers all of its lines. A program id alone reaches only itself in the analyser, so the
    IDE sends the file and its lines with it (`wholeProgram` in `impactView.ts`).
  - **Field lineage** draws its boxes, stays inside its panel and is still there after opening a source.
  - **Panels** can no longer be dragged until the editor disappears (`fitPanels`); the active tab scrolls into view;
    the impact list and dictionary fit a narrow sidebar; the title bar fits a phone.
  - **Others:** `cobalt.json` opens without worker errors, the project picker says what the server can run, and Ctrl+S
    straight after typing saves that letter too.
- 26 Dec, 8 live AI changes on Payroll, each compiled and run in the Docker runner: 7 were right (6 left all 83 results
  unchanged; the tax-deduction change altered 79 of them, as intended). One returned no change: the server refused
  the answer because its anchor did not match (`invalid_output`).
- 26 Dec: 508 tests pass, 2 skipped. Types, Prettier and the web build pass.
- 26 Dec, AI explanations. A question that names a program or copybook without attaching it now attaches that file
  (questions only, never change requests), so "How does TAXCALC work?" no longer explains another program. Explanations
  use the whole `LLM_MAX_OUTPUT_EXPLAIN` (1200) instead of a fixed 750 tokens (`ai/assistant.ts`). "What does it read
  and write?" is now sent as `/explain`, because the server read "write" as a request for new code. Checked with 4 live
  questions on Payroll: right program and complete every time. 3 of 4 had verified sources; the other used bare
  labels, "(S1)", since fixed (see "AI reliability" above).
- 26 Dec: 513 tests pass, 2 skipped, after that change.
- 26 Dec, AI reliability: 528 tests pass, 2 skipped. Types, Prettier, the web build and `demo:verify` pass.
- 26 Dec, file operations: 562 tests pass, none skipped (with `COBALT_TEST_IMAGE`). Types, Prettier, the web build and
  `demo:verify` pass.
- 26 Dec, testing one program: 590 tests pass, none skipped (with `COBALT_TEST_IMAGE`). Types, Prettier, the web build
  and `demo:verify` pass. Checked in the browser with real Docker runs on a temporary copy: PAYRPT alone passed and
  named the FORM16 edit it did not test; doubling the cess in TAXCALC gave 23 unexpected changes of 41; the whole
  project and Banking still run everything.
- 26 Dec, AI on imported projects: 602 tests pass, none skipped (with `COBALT_TEST_IMAGE`). Types, Prettier, the web build and `demo:verify` pass. Checked live in the
  browser with two imported copies of the Banking sample: the Allow box appears per project and Cancel sends
  nothing; one question was answered correctly with verified sources; two changes were right. With tags in columns
  1-6 and 73-80 the first try was refused, because the model dropped the tags from its quote. It now sees only the
  code columns, and the same request worked.
- `pnpm --filter @cobalt/web build` succeeds.

## Outstanding requirements

### Needs Abhiram / Chethana (workspace and files)

0. **Isolated runner.** It is on `feat/workspace-execution`, not in `integration/phase5c`. Until it is merged and
   verified, AI proposals cannot be compiled, run or accepted, and the UI says so. The UI is ready for it and was
   tested against it in a local trial merge (25 Dec), which had no conflicts. Left: team review and the merge.
1. ~~Synchronise the working copy~~ **Done** in `feat/workspace-execution`: saves and accepts create indexed
   revisions, and the UI is wired to them.
2. ~~File service~~ **Done** in `feat/file-operations`: create, rename and delete, and new files from the AI.
3. **Workspace import:** folder/ZIP import, a project list and the banking sample are done (picker in the
   IDE). ~~AI for imported projects~~ is **done** in `feat/ai-imported-projects`: it explains and suggests.
   ~~Compiling and running imports~~ is **done** in `phase3/run-imports`. Still missing: indexing progress, and
   data files and comparison for imports.
4. **Test generation, and running one paragraph** (`B4` in the frontend plan). The Tests tab currently shows the
   validation run's real inputs only. ~~Running one program~~ is **done** in `feat/test-one-program`.
5. ~~Compile without a proposal~~ **Done** in `feat/workspace-execution` for the saved revision, and wired in the UI.
6. **Export** of the code and the evidence.

### Needs Advaith (AI v1)

1. ~~Policy without roots~~ **Done in the UI:** `scope` is sent automatically when files are known.
2. ~~Conversation persistence~~ **Done** in Phase 5C: proposals, criteria and policy reviews are stored, and the UI
   restores them.
3. **Two AI fixes still needed** (live check, 24 Dec evening). `PIC` alignment and vague policies are fixed.
   - **Inserting a line:** `targetPrompt` in `ai/constrained.ts` says "Do not add terminators, enclosing statements or
     comments", which is the likely reason the model asks for a wider scope instead.
   - **Vague edits:** the edit output has no clarification field, only `scopeExpansionRequired`. Placeholders such as
     `<NEW-RATE>` could also be refused.
   - ~~**Bare labels**~~ **Done** in `ai/snippets.ts`.
4. **Optional:** an explicit fixture flag in `meta`, and a `reviewId` for reviews from `POST /lineage/review` without one.

### Frontend still to do

- **Deferred by agreement:** the size of `IdeApp.tsx` (about 450 lines) and unused hook cleanup.
- **Mocks:** none exist. Every screen uses the real backend, or says that a backend route is missing.
