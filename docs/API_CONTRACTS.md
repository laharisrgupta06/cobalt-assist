# AI v1 integration
Base URL `/api/ai/v1`. JSON over local HTTP. See IMPLEMENTATION_STATUS for rollout. Old /api/explain, /api/change and /api/ai/status remain separate. Import types only from @cobalt/server. Never put API keys in the browser.

GET /status returns provider configuration, models, workspaceId, revision, capabilities and output catalogue. Substitute its current revision for R throughout. All remaining routes start with /workspaces/:workspaceId. Unknown workspace or resource gives 404, stale revision or busy conversation gives 409, unconfirmed provider gives 403, invalid input gives 400. For AI failures see "When the AI gives no answer". Example error
```json
{"error":"Refresh workspace","code":"stale"}
```
POST /conversations with {"revision":"R","title":"Review"} returns 201
```json
{"id":"C","workspaceId":"demo","revision":"R","title":"Review","createdAt":"2026-12-20T00:00:00.000Z","updatedAt":"2026-12-20T00:00:00.000Z","messages":[],"summary":"","proposals":[]}
```
GET /conversations lists sessions. GET or DELETE /conversations/:id reads or deletes (204). POST /conversations/:id/cancel interrupts generation. Retry by resending with bypassCache true. Only commit completed turns.

POST /conversations/:id/messages returns one assistant turn. Append /stream for fetch POST SSE (existing postSse). Show the configured provider and destination, get explicit permission before including provider. Omit provider for deterministic impact.
```json
{"revision":"R","provider":"groq","instruction":"/explain How is this calculated?","filePath":"src/FORM16.cbl","selection":{"startLine":52,"startColumn":1,"endLine":55,"endColumn":40}}
```
Monaco coordinates are 1-based, end column exclusive. Edits use complete touched lines. For multi-file changes confirm scope explicitly.
```json
{"revision":"R","provider":"groq","instruction":"/refactor Use shared bounds","scope":["src/FORM16.cbl","copybooks/TAXSLAB.cpy"]}
```
Commands /explain, /impact, /test (test design), /edit, /generate, /refactor, /policy, /fix. See "Commands that ask first". Use action plan, assertions, revise or repair for explicit routing. For generation include newFiles. For revise/repair include proposalId. For business edits include reviewed criteriaId. /fix without proposalId works on the saved code: see "Repairing saved code". 
SSE order is request_started, retrieving_context, context_ready, generating, token (text only), citation, proposal_ready, validation_required, completed. Intermediate events may be omitted. Terminal error or cancelled replaces completed. Only render navigation for valid citations from completed. Replace provisional text with completed.text because the server may normalize alternate citation brackets. Example frames
```text
event: token
data: {"text":"The loop"}

event: citation
data: {"text":"[[src/FORM16.cbl:55-55]]","file":"src/FORM16.cbl","start":55,"end":55,"valid":true,"revision":"R"}
```
POST /criteria with revision, confirmed true and criteria from the assertions turn after human review returns {"criteriaId":"K"}. POST /proposals/:id/validate with {"revision":"R"} runs the harness and approved rules. GET /proposals/:id returns draft and evidence. POST /proposals/:id/reject with same body rejects. Revision supersedes its parent. Validation never applies changes.

## Execution integration
Current adapter uses Services.repo.workspace, RepoAnalysis.files and graph.incoming/outgoing, WorkspaceManager and validate(ValidationRequest,deps). Proposed multi-workspace resolver must supply Services for a trusted workspace id and refresh analysis whenever immutable baseline or manifest changes. Never trust a client-supplied root. Supply isolated execution before enabling arbitrary imports. Example harness input excerpt
```json
{"source":"ai","label":"Review","changes":{"src/A.cbl":"       IDENTIFICATION DIVISION.\n"},"intent":{"description":"Preserve","scope":[],"expectChange":[]}}
```
Server attaches workspace. Return ValidationResult including compile.baseline/candidate, inputs (sample and boundaries), runs, coverage, characterization and verdict. Example decoded record inside characterization.datasets[].records
```json
{"key":"42","before":{"AMOUNT":"10"},"after":{"AMOUNT":"12"},"status":"changed","diffs":[{"field":"AMOUNT","before":"10","after":"12"}],"classification":"expected","inScope":true,"unexpectedFields":[]}
```
Use decimal strings, null for undecodable values, stable shared entity keys across mapped datasets. Never accept execution results from the browser.


## Sushant's client checklist
```ts
import type {
  AiStatus, CreateConversation, Conversation, MessageRequest, AiEvent,
  Answer, Citation, ProposalV1, Criteria, ConfirmCriteria, CriteriaReceipt,
  ProposalRequest, AcceptRequest, Assessment, ApiFailure
} from "@cobalt/server"
```
POST and GET conversation return Conversation. List returns Conversation[]. POST messages and completed return Answer. Text tokens are provisional. On error discard them. The transport is POST fetch with an AbortSignal. DELETE and cancel return 204. The provider id in the body is the user's explicit opt-in for that call. Display destination and models from status before consent. No credentials are sent to the browser. Model metadata includes cached, cachedAt on hits, model, provider and attempts. Configured means a provider was constructed. It does not guarantee reachability.

Use action from `question | explain | lookup | impact | debug | plan | generate | edit | refactor | test | repair | revise | assertions`. Commands take priority. Set action explicitly when the user's wording is ambiguous. Send selection with filePath. Confirm scope even when inferred by a conversation. Example generation
```json
{"revision":"R","provider":"groq","instruction":"/generate Create a standalone COBOL program named HELLO","newFiles":["src/HELLO.cbl"]}
```
For a plan or test design, send action plan or test with instruction. For a business change start with
```json
{"revision":"R","provider":"groq","action":"assertions","instruction":"Add a 35 percent marginal rate above 3000000. Keep other rates unchanged. Check the increase before cess against baseline taxable income."}
```
Review the returned criteria and edit as needed. A complete confirmation body for the bundled project follows. Examples document assumptions for human review. The executable oracle is rules.
```json
{
  "revision":"R","confirmed":true,
  "criteria":{
    "intent":{
      "kind":"business_rule_change","description":"Change only the top marginal rate",
      "scope":[{"dataset":"PAYSLIPS","field":"PAY-TAXABLE-ANN","op":">","value":"3000000"}],
      "expectChange":[
        {"dataset":"PAYSLIPS","fields":["PAY-TAX-ANN","PAY-CESS-ANN","PAY-TDS-MON","PAY-NET-MON"]},
        {"dataset":"FORM16OUT","fields":["F16-TAX-ON-INCOME","F16-CESS","F16-TOTAL-TAX"]},
        {"dataset":"DEPTRPT","fields":["*"]}
      ]
    },
    "rules":[{
      "id":"delta","description":"Annual tax increase before cess",
      "dataset":"PAYSLIPS","field":"PAY-TAX-ANN","mode":"difference","op":"=",
      "expression":["before:PAYSLIPS:PAY-TAXABLE-ANN","3000000","-","0","max","0.05","*"],
      "scale":2,"tolerance":"0","when":[]
    }],
    "assumptions":["Baseline taxable income remains valid"],
    "examples":["3100000 adds 5000","3000000 adds zero"]
  }
}
```
Use the returned criteriaId in the next message
```json
{"revision":"R","provider":"groq","instruction":"/edit Implement the reviewed slab change and fix hard-coded bounds","criteriaId":"K","scope":["copybooks/TAXSLAB.cpy","src/FORM16.cbl"]}
```
Inspect answer.proposal. Render originals, changes and unified diff, model summary, deterministic semantic array, impact, warnings and requiredValidation. The proposal ID is separate from the validation run ID. Use the TOP LEVEL Assessment.verdict. result.verdict only accounts for the original harness. Example assessment excerpt for a hypothetical wrong computation
```json
{"compiled":true,"executed":true,"regression":"passed","business":"failed","verdict":"needs-review","assertions":[{"id":"delta","key":"42","description":"Annual tax increase before cess","dataset":"PAYSLIPS","field":"PAY-TAX-ANN","input":{"PAY-TAXABLE-ANN":"3100000"},"baseline":"100","expected":"5100.00","actual":"6100.00","difference":"1000.00","status":"failed","explanation":"6100.00 = 5100.00 (tolerance 0)"}]}
```
POST the next message in the same conversation
```json
{"revision":"R","provider":"groq","instruction":"/fix Correct only the reported failures","proposalId":"P"}
```
For revision use action revise with proposalId and a plain instruction. Do not resubmit criteriaId. Show the new diff and revalidate. After review, POST /proposals/:id/accept with {"revision":"R","runId":"RUN","confirmed":true} returns ProposalV1 with status accepted. Only the disposable working copy changes. No write-back to an imported repository. Validate again after restarting the server. Reject returns ProposalV1. Stale or inactive proposals cannot be accepted.

## Abhiram's integration checklist
WorkspacePort is a proposed TypeScript boundary. The current router binds the existing Services instance at mount time and allows injecting the harness function. Pass a fresh instance for each immutable revision. Maintain a stable path list, source strings, manifest, relative origins, graph, output layout catalogue, and clean working copy. Rebuild analysis and rotate revision on change. Use one local writer per workspace. Preserve execution isolation and return actual CompileResult diagnostics, job steps and decoded comparisons. Empty evidence and unknown build coverage should stay visible. Extend the manifest and execution adapter for new targets. Dynamic import, fixture authoring, isolated execution and final repository export remain external work.


## Phase 2 additions for Sushant

GET /api/ai/v1/readiness is local and makes zero inference requests. It returns workspace (baseline matches the indexed revision and working copy is clean), compiler (version or unavailability message), compilerAvailable, configured and models (current governor status including cooldown and disabled reason). A configured model may still reject a request. Keep browsing and impact enabled during provider failure.

Turn and SSE completed may carry the following optional field
```json
{"verification":{"source":"verified","interpretation":true}}
```
Source is verified only for a successfully checked citation set without identifier warnings. Otherwise it is unverified. Interpretation flags model-authored material. Use valid citations individually for navigation. Hide badges for missing fields. Tokens are provisional. Display the final normalized answer on completed. Label returned meta.cached, meta.model and meta.cachedAt. Never infer a live call from missing metadata.

Assessment adds the following object
```json
{"verification":{"compiler":"verified","regression":"verified","business":"failed"}}
```
Each status may be verified, failed or inconclusive. Business may additionally be not_requested. Use separate badges and show coverage and the outer verdict. Retain the original fields for legacy consumers. Successful compilation says nothing about untested inputs.

An invalid structured result can now give HTTP 422 with code invalid_output or the same code in a terminal SSE error. Keep the original selection and offer a revision or a retry. Do not render raw provider output as an executable proposal. Existing 400, 403, 404, 409 and 503 responses remain possible.

## Phase 3 additions for Sushant

Existing selection and proposal payloads remain supported. For an explicit paragraph or multi-file edit, send optional `targets: [{file, start, end}]` with up to 12 non-overlapping inclusive 1-based line ranges of at most 200 lines each. Send them separately from selection and newFiles. Revisions and repairs inherit their parent's scope. A response with `scopeExpansionRequired`, `reason` and `suggestedTargets` contains suggestions from retrieved references only. Let the developer choose new ranges in a fresh message. A `clarification` asks for more policy detail. Neither response grants approval. Review all output fields, examples and conditions before confirming criteria.

Handle the additional SSE event `waiting_for_rate_limit` with model and estimated waitMs. Keep cancellation available. Render completed text in place of streamed text so snippet IDs resolve to validated navigable ranges. Source verification attests to references only. Optional `timings` reports milliseconds and attempts with model, mode, schema when applicable and estimated token budget. Use meta.cached for replay. See AI_PHASE3_REPORT.md for overlapping timing fields and limitations.

## Phase 4 lineage and review

POST /lineage under the workspace prefix accepts a revision and a query or an existing proposalId. All operations use the session baseline. Unknown IDs produce unresolved diagnostics. Omitted direction defaults to forward. Use unprefixed qualified IDs from nodes. Query by file with inclusive start/end, whole copybook file, paragraph (PROGRAM:PARAGRAPH), or ids. For a proposal send `{"revision":"R","proposalId":"P"}` to see estimated baseline impact and repairContext.

~~~json
{"revision":"R","query":{"ids":["PAYROLL::PAY-REC.PAY-NET-MON"],"direction":"reverse"}}
~~~

A shortened response illustrates the shape. Edge IDs are local to an analysis. Render node labels from name, keep IDs qualified and compute the React Flow positions on the client. Reverse traversal retains original source-to-target orientation. Follow via from a reached ID back to its root or use output.path in traversal order.

~~~json
{"analysisComplete":false,"roots":["PAYROLL::PAY-REC.PAY-NET-MON"],
 "nodes":[{"id":"PAYROLL::PAY-REC.PAY-NET-MON","name":"PAY-NET-MON","program":"PAYROLL","origin":{"file":"copybooks/PAYREC.cpy","line":14}}],
 "edges":[{"id":"e42","source":"PAYROLL::WS-TAX-RESULT.WS-TDS-MON","target":"PAYROLL::PAY-REC.PAY-NET-MON","operation":"COMPUTE","program":"PAYROLL","quality":"resolved","origin":{"file":"src/PAYROLL.cbl","line":79},"statement":"COMPUTE PAY-NET-MON = WS-GROSS-MON - WS-TDS-MON"}]}
~~~

Assertion answers can include policyReview. To reproduce a review send POST /lineage/review with the returned criteria and query.ids set to policyReview.roots. For example, a minimal valid review request is

~~~json
{"revision":"R","query":{"ids":["PAYROLL::WS-TAX-RESULT.WS-TDS-MON"]},"criteria":{"intent":{"kind":"business_rule_change","description":"Increase withholding","scope":[{"dataset":"PAYSLIPS","field":"PAY-TAXABLE-ANN","op":">","value":"0"}],"expectChange":[{"dataset":"PAYSLIPS","fields":["PAY-TDS-MON"]}]},"rules":[{"id":"check","description":"Increase by one","dataset":"PAYSLIPS","field":"PAY-TDS-MON","expression":["1"],"op":"=","scale":2,"tolerance":"0","mode":"difference","when":[]}],"examples":["Increase withholding by one"],"assumptions":[]}}
~~~

For the second request include a decisions array covering all suggestions. An entry looks like `{"key":"PAYSLIPS.PAY-NET-MON","accept":true,"reason":"Net pay subtracts withholding"}`. Proposed fields may also be rejected. A shortened response is

~~~json
{"status":"review_required","analysisComplete":false,"proposedFields":["PAYSLIPS.PAY-TDS-MON"],"potentiallyMissingFields":["PAYSLIPS.PAY-NET-MON","DEPTRPT.*"]}
~~~

Show mentionedFields as literal mentions only. Distinguish proposedFields, discovered, potentiallyMissingFields, protectedByDefault and independent rules. Present dependencyEvidence with navigation by origin, condition, operation and quality. Never preselect acceptance. Render unresolvedDependencies even when outputs is empty. Show the returned draftCriteria diff. Only a separate POST /criteria with confirmed true and the reviewed draft creates an approval ID. Keep old approvals immutable. Threshold changes require separate explicit review. Existing clients can continue submitting their own confirmed criteria. No lineage output authorizes changes.

For a repair of a failed business check, optionally add `"repairMode":"numeric_literal"` to the message. Offer it only when the proposal has `numberRepair: true`: the server found at least one number in a VALUE clause that the candidate added or changed. Approved targets are not needed. This restricts a repair to a single enumerated numeric VALUE in an existing replacement. Other edits stay pinned. Continue to show the full diff and require a fresh validation and explicit approval.

## The rule comes before the edit (28 Dec)

An edit can ask what should change before any code is written. Add `"expectation":"ask"` to a message. The server uses it only for an edit without `criteriaId` or `proposalId`, on a project with decoded output records. Otherwise it is ignored, and the edit is written as before.

~~~json
{"revision":"R","provider":"groq","instruction":"/edit Reject savings withdrawals that leave less than 1000.00","filePath":"src/WITHDRAW.cbl","expectation":"ask"}
~~~

The answer has `ruleDraft` and no proposal. The draft is saved with the conversation.

| Field | Meaning |
| --- | --- |
| `expects` | `rule`: results change as `criteria` says. `nothing`: no result should change. `unclear`: the AI asked something, or drafted nothing that can be checked; `note` says which |
| `criteria` | Only with `rule`. Let the developer correct it, then send it to POST /criteria |
| `request` | The edit to send once the rule is settled: `instruction`, `filePath`, `selection`, `scope`, `newFiles`, `targets` |

Then send `request` as a new message with one of these:

| Send | When | `proposal.expectation` |
| --- | --- | --- |
| `criteriaId` | The rule was confirmed | `rule` |
| `"expectation":"nothing"` | No result may change, as in a rename | `nothing` |
| `"expectation":"none"` | The developer skipped the rule. A run that changes results cannot pass | `none` |

`/refactor` always gives `nothing`. A revision or repair keeps its parent's value. When the field is missing, the request did not say, so show the proposal as before.

**Rules in criteria.** `scope` and `when` may name fields of keyed input files, listed in `inputs` of GET /status, and read their original values from the record with the same key. An expression may read them as `before:DATASET:FIELD`. A key that occurs twice in an input file names no record, so a check that needs it cannot pass. Mode `text` compares exactly with one text or one original field, using `=` or `!=`. `expectChange` and the checked field are still outputs only.

## When the AI gives no answer (28 Dec)

These codes replace `unavailable`. They come as an error response, or as the `error` event of a stream. `error` says what to do next, in words to show as they are. Give each code its own title. No message contains keys, prompts or the service's raw error.

| Code | Status | Meaning |
| --- | --- | --- |
| `not_configured`, `bad_key`, `no_credit` | 503 | The key is missing or rejected, or its spending limit is reached |
| `rate_limit` | 503 | The limit is used up for longer than the server waits. `error` says when it ends |
| `host_busy` | 503 | The model's host has no room for free requests right now. The account's own limit is not used up |
| `too_large` | 413 | The request does not fit, however long you wait |
| `invalid_output` | 422 | The server's checks refused the answer. `error` starts with the exact reason, also when a limit stopped the second try |
| `unreadable` | 502 | The model answered, but the service could not read its answer and sent none (Groq: `output_parse_failed`, `json_validate_failed`) |
| `unreachable`, `service_down` | 503 | No connection, or the service failed. The model rests briefly and is not switched off |
| `timeout` | 504 | No answer in time |
| `no_model`, `no_host`, `not_accepted` | 503 | The account cannot use the model, no host fits its privacy settings, or the service refused the request |
| `needs_input` | 400 | The request is fine but something is missing, such as an open file |

## File operations (26 Dec)

`POST /workspace/files/operation` creates, renames or deletes one COBOL program or copybook. It is available on every project, imports included, because it compiles and runs nothing. Each call makes one new revision. The protected original never changes, so POST /workspace/reset undoes everything.

~~~json
{"revision":"R","operation":{"type":"create","path":"copybooks/BANKRATE.cpy","text":"       01  BANK-RATE PIC 9V99 VALUE 1.02.\n"}}
{"revision":"R","operation":{"type":"rename","from":"copybooks/BANKRATE.cpy","to":"copybooks/RATES.cpy"}}
{"revision":"R","operation":{"type":"delete","path":"copybooks/RATES.cpy"}}
~~~

The answer has the same shape as PUT /workspace/files: workspaceId, revision and diagnostics. Reload after it, as after a save.

- 409 `stale`: the project changed since the page loaded. Nothing was done. Reload before trying again.
- 400 `invalid`: the path is unsafe, outside the source folders, or already taken; the file is named in cobalt.json; two programs would share a PROGRAM-ID; or it is the last program. Show the message as it is.
- Renaming never rewrites COPY or CALL lines. Before you confirm, list the programs that use the file, from the graph.
- An approval that covered a renamed or deleted file is dropped.

Related fields, all optional for existing clients:

| Route | Field | Meaning |
| --- | --- | --- |
| GET /workspace | `added`, `removed` | Paths that differ from the original by existing or not existing |
| PUT /workspace/files | `created` (at most 40) | Paths in `changes` that are new. A new path not listed here is refused |
| GET /repo | `folders`, `required` | Folders that may hold programs and copybooks, and the files that cobalt.json needs. Hide file actions when `folders` is missing |
| GET /files/content with side=baseline | `created: true` with empty content | The file was added later, so it has no original |

**Files that the AI creates.** Send the path in `newFiles`. The proposal repeats it in `newFiles`, with an empty string in `originals`, so use `newFiles` to tell a new file from a changed one. Validate and accept allow a new path only when the proposal declared it. POST /execution/validate never takes new files. A new copybook can pass when a tested program copies it. A new program that cobalt.json does not name cannot pass, because nothing runs it.

**Refused before any run.** Two mistakes that the analyser can prove now make the answer invalid, and the next model is told why (`ai/candidate.ts`). The first is new data with a VALUE in the LINKAGE SECTION, where it gets no storage. The compiler accepts that silently, and the program then crashes. The second is a repair or revision that still uses a name whose declaration it left out.

## AI on imported projects (26 Dec)

GET /status and GET /readiness now report `configured: true` on an imported project when the server has a provider. Explain, question, edit, generate, refactor, revise and test design work as on a bundled project, with these differences.

- **Consent is per project.** As everywhere, a message without the configured `provider` gets 403 `consent` before anything is sent. Ask again for every imported project, and say that this is the user's own code. Only COBOL programs and copybooks can be sent, never data files. Answers are never cached.
- **Nothing is compared.** An import has no reference results. POST /execution/validate, /proposals/:id/validate and the older /explain and /change routes answer 403. Accept needs a passing comparison, so it answers 409 `unvalidated`. Offer only a local edit, whatever `requiredValidation` lists. Since 28 Dec suggestions are compiled: see the next section.
- **No policies.** The server uses an empty job description for an import, so `catalogue` is empty. Action `assertions` answers 409 `no_outputs` before any model call. A plain question that mentions business rules is answered as a question.

**Tags outside the code columns.** On any project, when a file is in fixed format, text in columns 1-6 and a single word in columns 73-80 are left out of what the model sees and of the lines it changes. The proposal then has a warning. The quoted code must still match exactly, `originalText` in the proposal is the real line, and all other lines keep their tags. The column check covers the lines an edit writes, so older overlong lines no longer block an edit elsewhere in the file.

## Compile and run an imported project (28 Dec)

Imported code is never compiled or run without the isolated runner, not even when GnuCOBOL is installed on the server. The programs are worked out from the sources (`cobc/standalone.ts`). A cobalt.json in the import is not used for this.

**GET /readiness** on an import has these fields:

| Field | Meaning |
| --- | --- |
| `mode` | `standalone` when the runner works, otherwise `analysis` with a `reason` |
| `standaloneCompilation`, `programRun` | Whether compile and run are allowed now. Use these to enable the buttons |
| `programs` | The main programs: no other program calls them, and they take no parameters |

**POST /execution/compile** with `{ revision }` works as on a sample. It builds up to 8 main programs, each with the programs that it calls. Every other program gets a syntax check in one result, whose `syntaxOnly` lists the files. Files and lines in `diagnostics`, `stdout` and `stderr` are the project's own.

**POST /execution/run** with `{ revision, program, confirmed: true }` runs one main program once, for up to 10 seconds. It gets no data files and no typed input, and nothing that it writes is kept.

| Field | Meaning |
| --- | --- |
| `program`, `ok` | The file, and whether it ended with exit code 0 |
| `refused` | `file`, `line` and `message` of everything that the safety check does not allow. Nothing was compiled or run |
| `build` | The compile result, only when it does not compile. Nothing was run |
| `exitCode`, `stdout`, `stderr`, `durationMs` | What happened. 128 and above is a crash. `stderr` names the file and line |
| `timedOut`, `truncated` | It was stopped at the time limit, or because it printed too much. What it printed before that is included |

Errors are 400 (`confirmation`, or `invalid` when `program` is not in `programs`), 403 on a sample or without a runner image, 409 for an old revision and 503 when Docker does not answer.

**The safety check** (`checkRun` in `cobc/denylist.ts`) covers all the code that would run, not only edits. A program may call the project's own programs and a short list of harmless library routines. System calls, calls and file names that are only known at run time, file names with a path, and changes to environment settings are refused. The container stays the real boundary: it has no network, none of your files and no application settings.

**Suggested edits.** `proposal.compiled` is `ok`, `failed`, `failed-before` (the saved code already has an error, so the edit is not blamed for it) or `unchecked` (no runner). The first error is in `warnings`. The field is missing on samples. An edit that adds a system call is refused, with or without Docker.

**Not supported yet:** a `COPY` that names a folder or library, and copybook names with other characters than letters, digits, - and _. Both give an error with the file and line.

## Testing one program (26 Dec)

POST /execution/validate takes an optional `program`: the source path of a program, such as `src/PAYRPT.cbl`. It then builds, runs and compares only the job steps which that program needs. Those are the steps that run it, directly or as a called program, plus every earlier step that shares an output dataset with them. cobalt.json does not say which step writes a dataset, so no such step is left out. Without `program` nothing changes.

| Route | Field | Meaning |
| --- | --- | --- |
| GET /repo | `tests` | Programs that can be tested alone: `file`, `name`, `steps`, `skipped`, `outputs`, and `sources` (the files the test builds). Empty when every program needs the whole job, as on banking. Missing on older servers: then offer no choice |
| POST /execution/validate result | `only` | `file`, `name`, `steps`, `skipped`, and `untested` (changed files that this run never built). Absent when nothing was left out |

- Show `only` next to every verdict. A pass says nothing about the skipped steps or the untested files.
- The intent may name only datasets in `outputs`.
- 400 `invalid`: no job step runs the program, or its test uses none of the edited files. 400 `intent`: the intent names another dataset.
- It needs the isolated runner. There is no fallback to the native compiler, not even for the reviewed sample (403 `restricted`).
- It is a preview only. AI proposals are always validated in full: that route refuses a `program` field, and a run ID from here cannot be used to accept or approve anything.

## Repairing saved code (29 December)

POST /conversations/:id/messages with `/fix` and no `proposalId` compiles the saved code in the isolated runner first.

| Saved code | Answer |
| --- | --- |
| Does not compile | Action `repair`. The model gets every compiler error, and the lines that changed since the code last compiled. `scope` is chosen by the server: the files with errors and the files that changed. The proposal has `fixesSaved: true` |
| Compiles, and a problem was described | Handled as `/edit` with the same text, including `expectation: "ask"`. The first entry of `warnings` says so |
| Compiles, and nothing was described | 400 `needs_input` that asks what is wrong |
| Cannot be compiled (no runner) | As if it compiled. The text says why it was not checked |

- **Validating a `fixesSaved` proposal.** The saved code has no results, so the run compares with the last saved code that compiles. `result.comparedWith` is `earlier` for that, or `original` for the project as it was opened. It is missing on every other run.
- **`compileError`** on a proposal is the compiler's first error in it.
- **Imports.** With a `proposalId`, `/fix` uses `compileError` in place of test results. If the change compiled, a described problem is handled as `revise`.

## Commands that ask first (29 December)

These answers use no AI request, except the rule.

- **Too little text.** `/edit`, `/generate` and `/policy` without a description, and `/explain`, `/impact`, `/test` and `/refactor` without a file, answer 400 `needs_input`. `error` says what to type.
- **`/generate` without `newFiles` or `scope`** returns `newFile`: `{ suggested, request }`. Send `request` again with `newFiles: [name]`. The same words without the command do this only when no `filePath` is sent.
- **`/policy`** is action `assertions`. With `expectation: "ask"` it returns the `ruleDraft` of an `/edit`, with `policy: true`. Confirm it with POST /criteria, and send `ruleDraft.request` with that `criteriaId` only if the change should be written. `request.scope` also lists files that were only read, so send the files that may change. If the instruction names a field, `criteria` and `policyReview` come too. Without `expectation`, `assertions` works as before.
- **`proposalId` on a user message** in a saved conversation is the change that a `revise` or `repair` was about. A `repair` without one was about the saved code.
