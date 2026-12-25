# Live banking verification and execution review

25 December 2026 · Abhiram · `feat/workspace-execution` · [Tested commit 760a69d](https://github.com/laharisrgupta06/cobalt-assist/commit/760a69d115a6fa4fa9648cd771cf502143da6e24)

**Result — accepted after one repair.** A live Groq model generated a change to the bundled banking program. GnuCOBOL rejected the first draft. The repaired draft compiled and ran in Docker, passed both balance assertions and produced only the two expected record changes. Approval updated the server-managed working copy and left the repository source and protected baseline intact.

**Open issue — automatic policy generation failed.** The operator supplied reviewed criteria for this run. The edit, repair, validation and approval used the project-scoped AI v1 API. This rehearsal did not cover the complete browser workflow or cross-branch integration.

## What the run tested

Reject a savings withdrawal if it would leave less than ₹1,000.00. Allow exactly ₹1,000.00 when the existing amount and balance checks pass. Preserve current-account behaviour.

1. The live `/explain` response from `openai/gpt-oss-20b` correctly identified the existing positive-amount and sufficient-funds checks in [WITHDRAW.cbl](../examples/banking-system/src/WITHDRAW.cbl). The original program had no savings minimum.
2. The operator confirmed the [banking scenario](../examples/banking-system/scenarios/minimum-balance/intent.json) and the balance assertion used by the [workspace test](../apps/server/test/workspace-sync.test.ts). The scope selected previously accepted savings records whose resulting balance was below ₹1,000.00. Each affected fixture had an opening balance of ₹2,000.00.
3. Groq `openai/gpt-oss-120b` generated an uncached edit that differed from the prepared sample. The lineage response included `ACCT-BAL`. Docker compilation reported an unexpected `END-IF` at candidate line 19 in paragraph `100-WITHDRAW`. The candidate never ran. Business and regression checks were inconclusive.
4. The operator requested `/fix` with the compiler diagnostic. The same model returned an uncached repair removing the extra terminator. The reviewed diff retained the rejection status and skipped subtraction when a savings withdrawal would breach the minimum.
5. GnuCOBOL 3.2.0 compiled the repaired candidate without diagnostics. The baseline and candidate ran separately in Docker on macOS. The outer verdict was `pass`, with business and regression both `passed`.

## Measured results

Of 10 record comparisons, 8 were unchanged and 2 changed as expected. There were zero unexpected or missing changes.

| Record key | Original closing balance | Expected after rejection |   Actual | Difference |
| ---------- | -----------------------: | -----------------------: | -------: | ---------: |
| `0003`     |                   999.00 |                 2,000.00 | 2,000.00 |       0.00 |
| `0009`     |                   999.99 |                 2,000.00 | 2,000.00 |       0.00 |

Both `retain` assertions used zero tolerance on `STATEMENTS.OUT-BAL`, mapped to [RESULTS.cpy](../examples/banking-system/copybooks/RESULTS.cpy#L5). The ₹2,000.00 expectation is specific to these fixtures. The independent numeric assertions checked the retained balance. The scenario comparison also tracked status changes.

The operator approved the repaired proposal with its passing run ID. The working file matched the proposal, the revision changed and both the protected baseline and the repository file matched the original. The post-run Docker query returned no containers labelled `cobalt.disposable=true`.

### Local evidence references

These IDs identify the operator's local run records. The table summarizes terminal output. Raw conversations, credentials, workspace contents and generated source are excluded.

| Stage                 | Proposal ID                            | Validation run ID                   |
| --------------------- | -------------------------------------- | ----------------------------------- |
| Compile failure       | `55e521e6-8722-4e72-b908-4e13869f45b0` | `2026-12-25T10-25-13-922Z-8e3dc7b0` |
| Repaired and accepted | `11064e35-7fc9-411a-b9ea-37152c31b5c3` | `2026-12-25T10-26-56-466Z-301e80d0` |

The banking revision advanced from `b4123e06-0f41-4013-a9fb-4bf319229d14` to `fba4445c-66eb-4460-abfe-521c7a6c8caf`.

## Execution security review

The [runner](../apps/server/src/cobc/docker.ts), [bridge](../runner/bridge.py), [image](../runner/Dockerfile) and [project routes](../apps/server/src/workspace/projects.ts) were reviewed for a controlled local demonstration with a trusted operator and reviewed sample projects.

| Control               | Evidence and limits                                                                                                                                                                                                                                       |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Isolation             | Separate containers, network disabled, UID/GID 65534, all capabilities dropped, no new privileges and read-only root. The probe checks routes, interface state, seccomp and effective limits. No host directory or Docker socket is mounted into the job. |
| Resources             | Per container, one CPU, 512 MiB memory, 64 processes and 96 MiB temporary workspace. Compiler calls are capped at 60 seconds and job steps at 30 seconds. Output transfer is limited to 2 MiB across datasets and traces.                                 |
| Execution and cleanup | Backend-controlled arguments, pinned local image ID and restricted environment. The bridge rejects symlink outputs. Cleanup runs on exit. Integration tests exercise distinct filesystems, blocked writes, diagnostics, a runtime timeout and removal.    |
| Fallback and approval | Failed isolation checks restrict native execution to exact reviewed samples on clean bundled baselines. Imports remain analysis-only. Approval requires the current revision, explicit confirmation and a matching passing run.                           |

Supporting evidence includes **35 targeted tests passed on macOS** (5 workspace, 13 business, 6 runner, 2 Docker integration and 9 Python) and the successful [Linux CI run](https://github.com/laharisrgupta06/cobalt-assist/actions/runs/51566521349). The live Groq exercise above was separate from the automated tests.

Keep the service local and use a dedicated disposable host without sensitive data. Containers share a kernel. These checks do not establish containment of arbitrary hostile code or guarantee the integrity of program-generated outputs. Keep reviewed-only fallback available. See the [isolation runbook](ISOLATED_EXECUTION.md) for setup and repeatable checks.

## Open issue for the AI team

A question containing “business rules” routed to `assertions`. Both GPT-OSS 120B and 20B returned HTTP 400 with `json_validate_failed` for the strict `policy` schema. The smaller provider checks passed and explicit `/explain` succeeded. The exact cause of the provider failure remains unconfirmed.

Advaith should review [intent routing](../apps/server/src/ai/sessions.ts) and [policy compilation](../apps/server/src/ai/constrained.ts). The compact policy compiler builds one numerical condition, while this scenario combines account kind, prior acceptance and balance. Retest both explanation routing and automatic generation of all three conditions before claiming automated policy coverage. Preserve the numerical checks and execution restrictions.
