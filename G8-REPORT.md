# Gate 8 rehearsal report

12 December 2026 · `feat/g8-integration` · G7 base `75ad3a9`

## What the demo proves

Every indexed paragraph executed in both versions. The draft compiled and still failed to update four FORM16 statements. The corrected proposal changed both TAXSLAB and FORM16, produced only expected changes and passed review. The browser verified that approval applied exactly the reviewed files and reset restored both baseline files.

## Rehearsal environment

A fresh local clone of the G7 branch received the uncommitted G8 files. The clone had its own dependencies, working copy, build cache and AI cache. The API loaded the existing private environment separately. No credentials were copied into the clone. The test used Windows, Node 22.18.0, pnpm 11.28.12, GnuCOBOL 3.2.0 and headless Chrome at 1440 × 900. The README describes the commands to reproduce it.

## Recorded results

`pnpm check:env` reported `Environment OK (0 failed, 2 warnings)` in the clone. The standalone check saw neither a local .env nor an exported key. The isolated API received the key at startup and completed real Groq calls.

```text
pnpm test
Test Files  23 passed (23)
Tests  268 passed (268)

pnpm demo:verify
naive.patch      files=copybooks/TAXSLAB.cpy
  compile: ok · verdict: needs-review
  compared 89 · unchanged 80 · expected 5 · unexpected 0 · missing-expected 4
reference.patch  files=copybooks/TAXSLAB.cpy,src/FORM16.cbl
  compile: ok · verdict: pass
  compared 89 · unchanged 80 · expected 9 · unexpected 0 · missing-expected 0
demo:verify PASSED
```

`pnpm typecheck` and `pnpm build:web` exited 0 after enabling a local pnpm shim for nested package scripts. The build warned about large chunks and module directives.

`node scripts/rehearse.mjs` ran the §17 browser interactions twice in succession. The timings measure automated actions and service latency. They exclude spoken narration and the closing slide.

| Run | Groq explanation and proposal | Verified citations | Elapsed | Approved evidence ID                |
| --- | ----------------------------- | -----------------: | ------: | ----------------------------------- |
| 1   | Live                          |                  2 |  12.1 s | `2026-12-12T06-03-13-063Z-761f1857` |
| 2   | Cached                        |                  2 |   3.2 s | `2026-12-12T06-03-19-160Z-76481ce2` |

Both runs used the same genuine `qwen/qwen3.8-27b` proposal. Each exposed both hazards, locked approval for the draft, compared 89 outputs, approved the clean fix, opened evidence and reset. The captured reports are local to the rehearsal clone under `.cobalt/evidence/`. A separate negative check inserted invalid source at FORM16 line 2. Chrome showed `src/FORM16.cbl:2 syntax error, unexpected Identifier, expecting FUNCTION-ID or PROGRAM-ID`, disabled approval and focused the diff editor from the diagnostic.

A final repeat after the status bar and rehearsal assertions changed passed twice with cached responses (3.2 s and 3.1 s). The checks required all seven dictionary rows, both changed files and 22 of 22 paragraphs visited.

## Changes and limits

- `demo-repo/cobalt.json`, server characterization, evidence and harness tests enable and check paragraph coverage from real `-ftrace` runs. Coverage depends on GnuCOBOL emitting identifiable paragraph events. It is omitted when either trace is unavailable. It does not measure branch coverage.
- The web impact chart groups high hazards, collapses lower risks, aligns locations and shows all four affected programs. Change and Tests connect candidate diagnostics to Monaco and display coverage. The status bar distinguishes review from read-only browsing.
- `scripts/rehearse.mjs` automates the scenario against a disposable instance. README, plan and redesign notes reflect the current workflow.
- P1 work was limited to paragraph coverage. The preprocessor cross-check already existed. Other optional features remain deferred. A human timed presentation and independent design review remain outside these automated checks.

No commit, push or merge was made for G8. Review the working tree before publishing it.
