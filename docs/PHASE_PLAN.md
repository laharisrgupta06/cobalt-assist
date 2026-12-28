# CobaltAssist phase plan

Two people, two agents, six phases. Each phase ends with working, tested code on `main`.

| Phase                   | Sushant                                              | Abhiram                                                   |
| ----------------------- | ---------------------------------------------------- | --------------------------------------------------------- |
| 0. Get ready            | Keys and baseline checks                             | Docker working, baseline checks                           |
| 1. Correct test results | Rule card before `/edit`                             | Several conditions in **Test your edits**, clearer labels |
| 2. Foundations          | OpenRouter, clear error messages                     | Compile imported projects, one-command Docker setup       |
| 3. Make it work         | `/fix`, `/generate`, `/refactor`, `/policy`, `/test` | Run imported programs, full testing, import screens       |
| 4. Finish               | Payroll edit, live check of all commands             | Welcome page                                              |
| 5. Together             | Merge, test everything, rehearse the demo            | Same                                                      |

## Rules for both agents

1. Read `AGENTS.md`, then this file. Do only your person's tasks in the current phase.
2. Start each phase from the latest `main`, on the branch named in that phase. You may start your next phase once your own pull request is merged. Only Phase 5 waits for both people.
3. Make one change per commit, under your own GitHub account. Push only when your person says so.
4. Before each pull request, run `pnpm typecheck`, `pnpm test`, `pnpm build:web`, `pnpm check:env`, `pnpm demo:verify`, `pnpm test:e2e` and the Docker tests. Report the real results, including failures.
5. Unreviewed and imported code runs only in Docker, never directly on a laptop.
6. Change a test only when this plan changes the behaviour it checks. Never weaken one to make it pass.
7. Never print, commit or paste an API key. Ask your person before sending live AI requests, and send only the sample COBOL.
8. Tick only your own boxes in this file.

### Docker tests

These need Docker running and the runner image. Set `COBALT_TEST_IMAGE` to the same image ID as `COBALT_RUNNER_IMAGE` in your `.env`. In PowerShell:

```powershell
$env:COBALT_TEST_IMAGE = "sha256:..."
pnpm exec vitest run --no-file-parallelism --testTimeout=90000 business docker.integration file-operations preflight program-test workspace-sync
```

Leave out `payroll.live.test.ts`: it sends code to the live AI.

### Who edits which files

This table replaces `docs/TASK_OWNERSHIP.md` for this plan.

| Sushant                                                                                       | Abhiram                                                                                                                             |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `apps/server/src/ai/**`, `routes/intelligence.ts`, `config.ts`                                | `apps/server/src/workspace/**`, `cobc/**`, `characterize/**`                                                                        |
| `packages/core/src/testing/**`, `impact/hazards.ts`                                           | `scripts/setup-runner.ts`                                                                                                           |
| `apps/web/src/chat/**`, `components/chat/**`, `ide/useProposals.ts`, `ide/usePolicyReview.ts` | `apps/web/src/ide/ownEdits.ts`, `ide/execution.ts`, `ide/useRunner.ts`, `components/Results.tsx`, and the rest of `components/ide/` |
| `scripts/check-env.ts`, `ai-check.ts`, `live-edits.ts`                                        | `tests/e2e/ide.spec.ts`, `run.spec.ts`, `app.ts`                                                                                    |
| `tests/e2e/ai.spec.ts`, `edits.spec.ts`, `edits.ts`, `commands.spec.ts`, `server.ts`          |                                                                                                                                     |

Both may make small changes to `IdeApp.tsx`, `api/v1.ts`, `docs/API_CONTRACTS.md`, `README.md` and `package.json`. If you need a change in the other person's file, ask them.

### Agreed connections

These let both people work without waiting. Change one only after telling the other.

| Connection                                                                                                                                                        | Provided by      | Used by            |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ------------------ |
| `proposal.expectation`: `"rule"` (a rule was confirmed), `"nothing"` (no result may change) or `"none"` (skipped). If it's missing, behave as today               | Sushant, Phase 1 | Abhiram's labels   |
| `services.checkEdit(changes, signal)` also exists for imported projects: returns nothing if it compiles, the first error as text, or `"unchecked"` without Docker | Abhiram, Phase 2 | Sushant's `/fix`   |
| `POST /execution/run` with `{ revision, program, confirmed: true }` returns `{ ok, exitCode, stdout, stderr, timedOut, durationMs }`                              | Abhiram, Phase 3 | The import screens |

## Phase 0: get ready

**Both**

- [ ] Pull `main` (it must include pull request #27) and run `pnpm install`.
- [ ] Start Docker Desktop, run `pnpm check:env` and follow any fix it prints.
- [ ] Run the checks in rule 4 and write down the results, so later failures can be told apart from old ones. `pnpm format:check` already fails on 59 older files; leave them.

**Abhiram**

- [ ] If the app says "Reviewed samples only", open `http://localhost:8787/api/projects/banking/ai/v1/readiness` and send Sushant the `reason`. Usual fix: run `docker build -t cobalt-runner:local runner`, put the image ID in `.env` as `COBALT_RUNNER_IMAGE`, and restart the server.

**Sushant**

- [ ] Create an OpenRouter key and add it to your own `.env` as `OPENROUTER_API_KEY`. Abhiram needs a separate key.

**Done when** readiness shows `"mode": "isolated"` on both laptops.

## Phase 1: correct test results

**Problem:** a correct `/edit` shows "regression: failed". `ai/assistant.ts` sets `preserve_behavior` when no rule was agreed, so every changed result counts as unexpected.

### Sushant: branch `phase1/rule-card`

- [x] **Draft the rule first.** When someone types `/edit`, the AI drafts what should change before writing any code. The chat shows a card that can be corrected:

  | On the card     | Example: savings minimum balance                                |
  | --------------- | --------------------------------------------------------------- |
  | Rule            | Reject savings withdrawals that leave less than 1,000           |
  | Which records   | Kind = S, transaction = W, status = ACCEPT, balance < 1,000     |
  | What may change | Status and balance, nothing else                                |
  | Checks          | Status becomes REJECT. Balance goes back to the opening balance |

- [x] **Three buttons.** **Confirm and write the change** saves the rule through the existing `/criteria` route and sends its `criteriaId` with the edit. **Nothing should change** is for renames and similar edits. **Skip** continues with no rule, and a run with changed results then can't pass.
- [x] **Several conditions and checks.** `ai/constrained.ts` allows one condition today. Allow up to four, all of which must match, and several checks.
- [x] **Text checks.** `packages/core/src/testing/assertions.ts` compares only numbers, so "status becomes REJECT" is refused. Add exact text comparison.
- [x] **Input fields.** Let rules read input records with the same key, such as `ACCT-BAL` (opening balance) and `TX-KIND` (transaction type). The output holds neither, so without this a deposit that leaves under 1,000 would match the rule.
- [x] Set `proposal.expectation`. `/refactor` is always `"nothing"` and shows no card.

What counts as expected must come from the confirmed rule, never from what the AI's code did.

### Abhiram: branch `phase1/test-your-edits`

- [ ] **Test your edits:** allow up to four conditions, all of which must match (`ide/ownEdits.ts`, `ExpectationFields.tsx`). Today it allows one.
- [ ] **Labels:** when `expectation` is `"none"`, show "results changed: check them" and "2 changed" in amber, instead of "regression: failed" and "2 unexpected". The verdict stays "Needs review" (`VerdictBadge.tsx`, `RunOutputs.tsx`, `Results.tsx`).

### Done when (prepared AI replies, real Docker runs)

- [x] The savings rule passes. Records 0003 and 0009 are expected, with status REJECT and balance 2,000.00. The other 8 don't change.
- [x] These all fail: code that uses 1,500, code that also covers current accounts, and code that rejects but still takes the money.
- [x] A rename that changes a result fails.
- [ ] The same three or four conditions work in **Test your edits**.

## Phase 2: foundations

### Sushant: branch `phase2/openrouter-and-errors`

- [ ] **OpenRouter.** `LLM_PROVIDER=openrouter` or `groq` picks the address, key and models (`config.ts`). Switching is one line and a restart.
- [ ] **Request settings** (`ai/openai-compatible.ts`). For OpenRouter send `max_tokens`, `reasoning`, and `provider: { require_parameters: true, data_collection: "deny" }`. No gpt-oss-120b host there lists today's `max_completion_tokens`.
- [ ] **No rules tied to names.** Some behaviour switches on only for "groq" and "openai/gpt-oss-120b" (`ai/assistant.ts`, `ai/llm.ts`). Make these settings of each model.
- [ ] **Temporary errors.** A single 5xx error switches a model off until the server restarts (`ai/governor.ts`). Pause it briefly instead. Only a model that doesn't exist stays off.
- [ ] **Clear messages.** "The AI model is unavailable" covers at least five different failures, and the reason is lost when a refused answer is followed by a limit error. Give each its own message and fix:

  | What happened                              | Message                                                             |
  | ------------------------------------------ | ------------------------------------------------------------------- |
  | Limit reached                              | "The free limit is used up. Try again in 40 seconds" (or tomorrow)  |
  | Request too big                            | "This is too much code for one request. Select a smaller part"      |
  | Key missing or rejected, or no credit left | Which one, and what to change                                       |
  | Service down or no internet                | "Couldn't reach OpenRouter. Check the connection and retry"         |
  | Our checks refused the answer              | "The AI answered, but the change was refused:" and the exact reason |
  | Something is missing from the request      | What to do next, such as "Open a file first"                        |

- [ ] **Show details** lists each model tried. Failed questions stay in the chat after a reload. One line goes to the server log, without keys or source code.
- [ ] Tests must blank `OPENROUTER_API_KEY` too, so they never send real requests (`tests/e2e/server.ts`). Update `check-env.ts`, `ai-check.ts`, `.env.example` and the README.
- [ ] **Choose the AI.** Run `scripts/live-edits.ts` on both models below. Keep the one with more correct edits; speed decides a tie. Record the results in `docs/`.

  | Model                             | For                                  | Against                                                                                                                    |
  | --------------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
  | `z-ai/glm-5.3:free` on OpenRouter | Free, built for coding               | One host. [50 requests a day](https://openrouter.ai/docs/api/reference/limits), or 1,000 after buying $10 of credit once   |
  | `openai/gpt-oss-120b` on Groq     | Free, very fast, already tested here | [8,000 tokens a minute, 100 requests a day](https://console.groq.com/docs/rate-limits), so edits can wait up to 55 seconds |

  If GLM-5.3 loses, keep gpt-oss-120b on Groq, or use it on OpenRouter for about $0.05 per 100 edits. Free services may store what they receive. If the free model has no host that refuses to store code, say so in the consent box.

### Abhiram: branch `phase2/compile-imports`

**Problem:** `workspace/projects.ts` refuses every project without a `scenario`, which means every import. The Docker runner itself is ready.

- [ ] **Compile any import.** New `cobc/standalone.ts` finds the main programs and the programs they `CALL` by name. `summary()` in `projects.ts` already works out both.
- [ ] **Map the names.** The runner accepts only `src/` and `copybooks/` paths (`runner/bridge.py`). Copy imported files to those names and turn messages back into the real file and line. Don't change the runner image, or every laptop needs a new one.
- [ ] **Open the route.** Allow imports in `POST /execution/compile` and set `checkEdit` for them, so AI edits are compiled automatically.
- [ ] **Check the imported code itself.** `cobc/denylist.ts` flags some calls only when an edit adds them. An import's original code is unreviewed too, so check all of it.
- [ ] **`pnpm setup:runner`** checks Docker, builds the image and changes only the `COBALT_RUNNER_IMAGE` line in `.env`. It prints no other values.

### Done when

- [ ] Every row of the message table has a test with a prepared failure.
- [ ] The AI choice is recorded, with correct edits, wrong edits and seconds per answer.
- [ ] `examples/tiny/HELLO.COB` compiles after import. A typo shows the compiler's error on the right line.
- [ ] An imported program with a copybook and a called program compiles.
- [ ] With Docker off, nothing imported compiles or runs.

## Phase 3: make it work

### Sushant: branch `phase3/commands`

- [ ] **`/fix`** always fails when typed, because the chat never says which change to fix. Only the **Ask AI to repair** button does. New behaviour:
  - An AI change failed its checks: repair it, using the typed text and the test results.
  - An AI change isn't validated yet: say "Validate this change first".
  - The saved code doesn't compile: get the error from `checkEdit` and send it to the AI with the typed text.
  - The code compiles and a problem was described: treat it as an edit.
  - The code compiles and there's no text: say "No compile errors found. Describe what's wrong".
  - There are unsaved edits: say "Save your edits first", because the server sees only saved code.
- [ ] **`/generate`** needs a name typed like `@copybooks/NAME.cpy`. Without one it fails, or can only edit the open file. Ask for the new file's name and suggest one.
- [ ] **`/refactor`** once added a rule from an edit that was never accepted. Leave unaccepted changes out of what the AI sees.
- [ ] **`/policy`** shows the Phase 1 rule card without writing code.
- [ ] **`/test`** writes test ideas as text. Say so, and link to **Test your edits**, which does run.
- [ ] **New `tests/e2e/commands.spec.ts`:** run all eight commands with nothing open, a file open, lines selected, a file named in the text, unsaved edits, and an imported project.

### Abhiram: branch `phase3/run-imports`

- [ ] **Run a program.** `POST /execution/run` runs one main program after a click and returns what it prints, its exit code and any error. `Sandbox.run` needs data files and treats empty output as an error, so this needs its own path. Keep the existing time, memory and no-network limits.
- [ ] **Full testing.** If an import's own `cobalt.json` is complete and passes `supported()` in `cobc/docker.ts`, use it. Today it's kept only as data (`workspace/import.ts`, `manager.ts`). Validate, Comparison, the rule card and Accept should then work as they do for Banking.
- [ ] **Import screens.** Add **Import file** beside ZIP and folder, and open the project after import (`ProjectsDialog.tsx`). Add Compile and **Run program** (`TestsView.tsx`), with the output in the bottom panel.
- [ ] Update the "analysis only" and "never compiled or run" texts and their tests: `imported-ai.test.ts`, `projects.test.ts`, `runner.test.ts`, `execution.test.ts` and `ide.spec.ts`. The new rule is "never without Docker". Ask Sushant to change the ones in the chat files.

### Done when

- [ ] No command ever answers "The server rejected the request as invalid". Each one works or says what to do next.
- [ ] Break a line of `WITHDRAW.cbl`, save and type `/fix`: the proposal compiles and the original results come back.
- [ ] `HELLO.COB` prints "Hello from a new project" in the app.
- [ ] An endless loop is stopped, and a crash shows its error and exit code.
- [ ] An imported copy of Banking gives the same 10 records as the sample.

## Phase 4: finish

### Sushant: branch `phase4/payroll-edit`

- [ ] **Refuse broken edits before they run** (`ai/candidate.ts`), only for problems the edit introduces:
  - A table with more rows than its data, such as 8 tax slabs with data for 7.
  - A program that still uses the old row count (`FORM16.cbl:55` and `:73`).
  - A section header that appears twice.
- [ ] **Second file.** When another file must change too, the chat says "FORM16.cbl also needs this change", with an **Ask again with FORM16.cbl** button. Nothing is added without that click.
- [ ] **Live check,** with the AI chosen in Phase 2: every command once, the 35% payroll slab three times, and the savings rule as a plain `/edit`.

### Abhiram: branch `phase4/welcome-page`

A first page in the style of VS Code, shown when the app opens without a project. It will be shown to companies, so keep it plain and professional: the app's own colours and fonts (`apps/web/DESIGN.md`), with no animations, gradients or slogans. New `components/ide/Welcome.tsx`.

- [ ] **Start:** Payroll sample, Banking sample, Import file, folder or ZIP.
- [ ] **Recent:** the last projects opened.
- [ ] **Get started:** three steps with real screenshots: see what a change touches, ask for a change, compare results before accepting. Each opens the real feature.
- [ ] **Setup:** whether the AI, Docker and the compiler are ready, with the fix if one isn't.
- [ ] **Addresses.** `?project=` links skip this page. Payroll moves from `/` to `/?project=payroll` without losing saved tabs (`useEditorTabs.ts`, `ProjectsDialog.tsx`, and `open` in `tests/e2e/app.ts`).

### Done when

- [ ] The live payroll change is right at least twice out of three: 89 compared, 9 changed, all expected. If not, the demo keeps the prepared sample.
- [ ] The live savings rule passes after its card is confirmed.
- [ ] Every welcome page button works with mouse and keyboard, in light and dark, at phone and laptop widths.

## Phase 5: together

- [ ] Both people's work is on `main`, and every check in rule 4 passes on both laptops.
- [ ] Update the README screenshots, `docs/E2E_VERIFICATION.md` and `docs/ISOLATED_EXECUTION.md`. Correct the old `/policy` advice.
- [ ] Rehearse the demo on each laptop with fresh data, starting from the welcome page.
- [ ] Choose which laptop presents, and keep the other ready as a backup.
- [ ] **Only if time is left:** warn when no test record sits near a rule's limit, and suggest records that would.

## If time runs short

Finish Phases 0 to 2 first. Then do `/fix`, **Run a program** and the welcome page. Until Phase 1 is merged, Banking's prepared sample already uses the correct rule and can show a pass.

## Known limits

- The rule card uses a second AI request, so 50 free requests a day means about 25 edits.
- The AI can get the rule or the code wrong. Read the card before confirming.
- Imports must be fixed-format, UTF-8 COBOL with up to 8 main programs. Programs that read files need a `cobalt.json`. Programs that wait for typing get no input.
- Left out: a screen for choosing input files, tests that `/test` can run by itself, a public website, and using both AI services at once.

## Start message for your agent

Change the name and phase, then paste it:

> Read AGENTS.md and docs/PHASE_PLAN.md. You are working for Abhiram. Do Phase 0, then Abhiram's tasks in Phase 1. Follow the rules, stay in Abhiram's files, and use the branch named in the phase. Make one change per commit and don't push until I say so. When everything under "Done when" that covers your tasks passes, show me the real test results.
