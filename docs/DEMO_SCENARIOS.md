# AI rehearsal

Use the [PowerShell setup](AI_HANDOVER.md) first. Run from the root with GnuCOBOL available. These commands exercise the backend without using model credits.

## Three-minute numerical proof

```powershell
pnpm.cmd demo:verify
pnpm.cmd test apps/server/test/business.test.ts --reporter=verbose
pnpm.cmd test apps/server/test/intelligence.test.ts --reporter=verbose
```

1. Point out the naive demo change. It compiles but leaves four missing Form 16 changes. The reference fixture compares 89 outputs with nine expected changes, zero unexpected and zero missing. It serves only as a deterministic test fixture.
2. Open business.test.ts. Show the postfix rule near the top, then the two real compiler cases. Both pass regression classification. The numerical rule rejects 36 percent. Both Vitest cases should be green because one explicitly expects the rejection.
3. Show the HTTP numerical repair test in the same file. A scripted provider proposes the incorrect rate. Acceptance returns 409. The second draft receives the failed assertion and keeps the same criteria. The real harness checks it again.
4. Show the arithmetic refactor and the regression repair in intelligence.test.ts. Show the STOCK example for independent repository analysis. It uses in-memory non-payroll source, with no compilation claim for STOCK.
5. If the provider is unavailable show the offline impact test. If the compiler is unavailable, explain the skipped tests and only claim the isolated arithmetic results.

## Interactive v1 requests

In a separate terminal start `pnpm.cmd dev:server` after setup. In PowerShell use

```powershell
$api = 'http://127.0.0.1:8787/api/ai/v1'
$status = Invoke-RestMethod "$api/status"
$status | Select-Object provider,destination,configured,models,revision
$ws = "$api/workspaces/$($status.workspaceId)"
function Send-CobaltRequest($url, $payload) {
  Invoke-RestMethod -Method Post -Uri $url -ContentType 'application/json' -Body ($payload | ConvertTo-Json -Depth 30)
}
$rev = @{revision=$status.revision}
$chat = Send-CobaltRequest "$ws/conversations" $rev
$msg = "$ws/conversations/$($chat.id)/messages"
Send-CobaltRequest $msg ($rev + @{instruction='/impact TAX-SLAB-COUNT'})
```

The next requests send selected demo source and conversation context to the provider and can spend quota. Run only after choosing the displayed destination. Check citations and warnings, then review the diff before validation.

```powershell
$ai = $rev + @{provider=$status.provider}
Send-CobaltRequest $msg ($ai + @{instruction='/explain How is annual income tax calculated?'})
Send-CobaltRequest $msg ($ai + @{instruction='Where else is that same calculation implemented?'})
$selection = @{startLine=55;startColumn=1;endLine=55;endColumn=40}
$answer = Send-CobaltRequest $msg ($ai + @{instruction='/refactor Use TAX-SLAB-COUNT in the loop and preserve behaviour';filePath='src/FORM16.cbl';selection=$selection})
$answer.proposal.diff
```

After reviewing the candidate run

```powershell
$id = $answer.proposal.id
$proof = Send-CobaltRequest "$ws/proposals/$id/validate" $rev
$proof | Select-Object compiled,executed,regression,business,coverage,verdict
```

For the business change use a new conversation. Follow the full /criteria JSON and message sequence in [API contracts](API_CONTRACTS.md). Test responses are deterministic. Live model proposals vary and must be reviewed. These v1 actions are available through the API while the web UI still runs the original flow.


## Phase 2 headless rehearsal

After the Windows setup in AI_HANDOVER, run these from the repository root
```powershell
pnpm.cmd eval:offline
pnpm.cmd demo:ai
pnpm.cmd eval:report
```

The first command runs the full offline suite. The second replays six payroll workflows. Explain that the model responses are scripted and the compiler and execution results are real. Point out the monthly calculation, follow-up, selected loop and arithmetic edits. Compare the incorrect and corrected annual tax in evaluations/results/demo-offline-evidence.json. Then show the distinct loop regression changing from failed to passed. The temporary workspace is reset and checked before cleanup. Inspect restored in demo-offline.json. The third command regenerates docs/AI_EVALUATION_REPORT.md using the latest offline and live files.

Only for a separately authorized future live session choose ONE of the following. Each command starts a new run and can consume quota. Do not run both against a shared 12-request budget.
```powershell
$env:EVAL_BUDGET='12'
pnpm.cmd eval:live
# Alternative live rehearsal
# pnpm.cmd demo:ai --live
```
The default maximum is 12. Requests are sequential, with up to two attempts per workflow. A smaller budget can skip later tasks. The command exits nonzero on unresolved or incomplete workflows, preserving partial evidence. Runs replace the corresponding latest JSON. Save a comparison copy first. If the provider fails during judging, announce the switch and use the offline command. The first measured live session has exhausted its allocation.
