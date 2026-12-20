# AI v1 integration
Base URL `/api/ai/v1`. JSON over local HTTP. See IMPLEMENTATION_STATUS for rollout. Old /api/explain, /api/change and /api/ai/status remain separate. Import types only from @cobalt/server. Never put API keys in the browser.

GET /status returns provider configuration, models, workspaceId, revision, capabilities and output catalogue. Substitute its current revision for R throughout. All remaining routes start with /workspaces/:workspaceId. Unknown workspace or resource gives 404, stale revision or busy conversation gives 409, unconfirmed provider gives 403, invalid input gives 400, unavailable model gives 503. Example error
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
Commands /explain, /impact, /test (test design), /edit, /generate, /refactor, /fix. Use action plan, assertions, revise or repair for explicit routing. For generation include newFiles. For revise/repair include proposalId. For business edits include reviewed criteriaId. 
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
