# End-to-end verification, 28 December 2026

Branch `test/e2e-verification`, on one Windows 11 laptop with Chrome, Docker Desktop 4.103, GnuCOBOL 3.2 and Node 26.15.1. Passing covers the inputs below. It does not prove that nothing can break, and another laptop still needs the checklist.

## Before a demo, on each laptop

1. Open Docker Desktop and wait until it says it is running.
2. Run `pnpm check:env`. The two Docker lines must be OK. Each failure prints its fix.
3. Start both servers. Open **banking** and wait for the green "Isolated execution".
4. Validate one edit.

## Why "Only reviewed sample patches can execute" appeared

The page also showed "Reviewed samples only" when Docker was just slow to wake or busy with other runs, and it never checked again. Now a slow or busy runner is shown as "Runner starting" or "Runner busy", and the page checks again by itself. The server warms the runner at startup. Without Docker or the image, AI code is still refused, as before.

The screenshot from the other laptop does not say which cause it was. There, the `reason` at `/api/projects/banking/ai/v1/readiness` does.

## A correct rule change says "Needs review"

An `/edit` that you sent with **Skip** has no rule, so its run expects that no result changes. The changes in the Comparison tab may be exactly what you asked for. Check each one, then use Apply locally and Save all.

To get a pass, confirm the rule on the card that `/edit` shows before any code is written. The run is then checked against it. `/policy` shows the same card but writes no code: press **Confirm this rule**, then **Write the change with AI** if you want the change. A COBOL field name is no longer needed. If you name one (for example `ACCT-BAL`), the card also offers **Review business impact**.

## Bugs found and fixed

| Bug                                                                                                                 | Fix checked by                                              |
| ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| A slow or busy runner was reported as "Reviewed samples only"                                                       | `runner-status.test.ts`, `execution.test.ts`, `run.spec.ts` |
| **Letters typed at normal speed were lost from the code.** 9 of 12 typed lines were damaged                         | `typing.spec.ts`, at three computer speeds                  |
| `/policy` failed with "Unknown source" when the request had a word such as "accounts", which also names a data file | `execution.test.ts`                                         |
| Every question to the AI failed while a data file was open                                                          | `ai.spec.ts`                                                |
| The macOS Docker socket path test failed on Windows                                                                 | the existing test                                           |

## Checks

| Check                                                              | Result                                                                                                                                                                                    |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`, `pnpm build:web`, `pnpm check:env`               | Pass                                                                                                                                                                                      |
| `pnpm demo:verify`                                                 | Pass: 89 compared, 9 expected, 0 unexpected, 0 missing                                                                                                                                    |
| `scripts/banking-tests.ts`                                         | Pass: 8 unchanged, 2 expected                                                                                                                                                             |
| Vitest, web, core and `tests/`                                     | 426 passed                                                                                                                                                                                |
| Vitest, server                                                     | 192 passed, 16 skipped                                                                                                                                                                    |
| The 7 server files with Docker tests, with `COBALT_TEST_IMAGE` set | 43 passed, 8 skipped                                                                                                                                                                      |
| Browser tests, `pnpm test:e2e`                                     | 74 tests, three rounds: 74, 74 and 73 passed. The one failure ran out of its 60 seconds on a page slowed 6 times. It lost no letters, and passed 3 of 3 repeats under load with more time |
| `pnpm format:check`                                                | **Fails on 59 files**, the same number as before this work                                                                                                                                |

The 8 tests skipped in every run send payroll code to Groq and need `COBALT_LIVE_PAYROLL`. The other 8 of the 16 need the runner image and passed in the Docker run.

## What the browser tests cover

They use the real server, real Docker and the built page, with prepared AI replies. They use a temporary folder and never your `.cobalt` workspaces.

| Area      | Covered                                                                                                                    |
| --------- | -------------------------------------------------------------------------------------------------------------------------- |
| Projects  | Switching, ZIP and folder import, imports only analysed, a broken ZIP                                                      |
| Exploring | Tree, tabs, quick open, search, definition, data dictionary                                                                |
| Analysis  | Graph, field trace, impact and hazards, Problems                                                                           |
| Editing   | Fast typing, save, compare, undo, discard, restore, new, rename, delete, drafts after a reload, a revision saved elsewhere |
| Assistant | Consent, all eight commands, history, stop, rate limit, provider failure, invalid answer                                   |
| Proposals | Diff, revise, reject, apply, validate, accept only after a pass                                                            |
| Running   | Compile, own edits, one program, result tabs, evidence download, compile error, endless loop                               |
| Runner    | Slow start, busy, Docker stopped, wrong image, no image                                                                    |
| Interface | Shortcuts, themes, narrow window, no console errors                                                                        |

The slow start is simulated in the page's readiness reply. The server's side of it is covered by `runner-status.test.ts`.

## Easy, medium and hard edits

Results were compared with values worked out by hand. "Prepared" is a prepared reply, so it tests the app. "Live" is Groq's own answer on 28 December, so it tests the AI.

| Edit                                            | Prepared | Live                                                     |
| ----------------------------------------------- | -------- | -------------------------------------------------------- |
| E1 Rewrite `NOT >` as `<=`                      | Correct  | Correct                                                  |
| E2 Add a comment                                | Correct  | Correct                                                  |
| E3 Savings interest from 2% to 3%               | Correct  | Correct                                                  |
| M1 Savings minimum balance, the reported prompt | Correct  | **2 of 3 correct**                                       |
| M2 Reject deposits over 100.00                  | Correct  | Correct                                                  |
| M3 Rebate limit from 12 to 13 lakh              | Correct  | Correct                                                  |
| H1 35% slab above 30 lakh, in two files         | Correct  | **Wrong**: raised the slab count without adding the slab |
| H2 5.00 fee on savings withdrawals              | Correct  | **Did not compile**: a second `LINKAGE SECTION`          |
| H3 Minimum balance in a new copybook            | Correct  | **Wrong**: also applied to current accounts              |

The wrong M1 answer said REJECT but still took the money (balance 999.00, not 2,000.00). The app marked none of the four wrong answers as passed. Three showed "Needs review", the same label as a correct rule change, so **the Comparison tab must be read every time**.

Three deliberately wrong versions, run under an agreed policy, were all refused.

The reported prompt was also run in the real app at `localhost:5173`. It ran in Docker and changed only 0003 and 0009, both to REJECT with 2,000.00 kept.

The live run used 13 requests. An earlier attempt, stopped because the script misread the replies, used up to 5 more, and the check in the app at least 1.

## Choosing the AI (Phase 2, 28 December)

**Groq's `openai/gpt-oss-120b` stays the AI for the demo.** The same 11 edits (E1 to H3, M1 three times) went to both services without a rule card.

|                          | `gpt-oss-120b` on Groq                 | `z-ai/glm-5.3:free` on OpenRouter                                    |
| ------------------------ | -------------------------------------- | -------------------------------------------------------------------- |
| Correct                  | 8 of 11                                | 0 of 11, and 0 of 2 when tried again later                           |
| Refused by our checks    | 2 (H2, one M1: misquoted source lines) | 0                                                                    |
| Did not compile          | 1 (H3)                                 | 0                                                                    |
| No answer                | 0                                      | All: its only host was full, although our own daily limit was unused |
| Seconds per correct edit | 3 to 59, usually about 50              | None                                                                 |

This says nothing about the quality of GLM-5.3, only that its free host could not be relied on. Groq answers in 2 to 4 seconds. The rest is waiting for its limit of 8,000 tokens a minute.

### Demo step 4, live

The demo prompt, with the drafted rule confirmed as it came:

| Round                                                                          | Result                                                                                                                                                                                      |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First five                                                                     | 0 of 5. No usable rule: it mixed accepted and rejected records, or was refused for having no examples                                                                                       |
| Five after the first fix                                                       | **3 of 5 passed**, in 64, 113 and 118 seconds. One draft was refused, and one rule left out the 1000.00 limit, so its run said "Needs review"                                               |
| Four rule drafts after the second fix                                          | 4 of 4 correct                                                                                                                                                                              |
| One run with that version                                                      | 0 of 1. The draft was refused twice for looking for the withdrawal code in the wrong field. Stopped to fix that                                                                             |
| Five with the code of pull request 32                                          | **1 of 5 passed**, in 64 seconds. Then Groq's daily limit ran out: one edit came from the smaller `gpt-oss-20b`, which also rejected a current account, and three got no answer             |
| Five more with the same code and a fresh daily limit                           | **3 of 5 passed**, in 63, 63 and 73 seconds. One rule tested the balance before the withdrawal, so its run said "Needs review". One edit misquoted a source line and was refused            |
| Five that waited by the reported limit and checked the rule against the sample | **3 of 5 passed**, in 21, 50 and 80 seconds. One edit also rejected a current account, so its run said "Needs review". Once the AI asked how to fill in our form instead of drafting a rule |
| Five that also thought longer about the code                                   | **4 of 5 passed**, in 54, 56, 59 and 99 seconds. All five rules were right. One edit had an extra `END-IF`, so it did not compile and never ran                                             |

**The target of 4 in 5 is met by the last version,** after earlier versions reached 3 in 5 at best. Five runs are a small sample, so expect the step to fail now and then. No wrong result was marked as passed in any round.

Changes before the round with 21, 50 and 80 seconds:

- A rule that no sample record meets is sent back to the AI with the reason. If that does not help, the card warns about it.
- The server waits by the limit that Groq reports, which refills all the time, and no longer counts cached text. Before, it held back each request in full for a minute. That caused most of the waiting, and left no time for a second try after a misquoted line.

Changes before the last round:

- The AI thinks longer about code for a confirmed rule, and is told to test each of the rule's conditions.
- A question about our own form is sent back to the AI instead of to the developer.

For the demo:

- Do not use the AI much on the day before or the same day. The limit covers a whole day and comes back slowly.
- Read the card before confirming: account kind S, transaction W, balance below 1000.00.
- If a run fails or needs review, show that the app caught it, then use **Ask AI to repair**.
- If that fails too, or the limit is used up, use Banking's prepared sample change, and say that it was prepared.

This took 80 requests for the comparison and the first rounds (52 to Groq, 28 to OpenRouter), and about 47 more to Groq for the last five rows and a check of the limit.

## Open problems

- The live AI got all three hard edits wrong. Demonstrate easy and medium edits, and check the records.
- A correct rule change and a wrong one get the same "Needs review" label unless a policy is agreed first.
- 59 files do not match Prettier.

## Running it again

```
pnpm test:e2e
node --import tsx scripts/live-edits.ts --scripted
node --import tsx scripts/live-edits.ts --send --max 40
```

The last one sends the sample COBOL to the AI provider and uses real requests.
