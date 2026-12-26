# Workspace integration • December 21

Target branch `feat/workspace-execution`. The change set is relative to Sushant's published `feat/web-ide` at a94ab47451e00eb1dc237980c16d6c1ef171564f. It includes the AI v1 and Phase 4 lineage source from `feat/ai-intelligence` at bf5ded0b96dd12b7472bb34d600f01b0668597ce. These are GitHub ZIP snapshots. The local history was reconstructed, so apply the patch on the real frontend commit before pushing. Leave main unchanged.

## Save and refresh contract for Sushant

Use /api for payroll or /api/projects/{id} for an explicit project. Open /projects for the project list. Keep the same prefix for every request in a tab.

1. GET /workspace gives workspaceId, revision and modified. GET /ai/v1/status returns the same ID and revision with AI capabilities. GET /files/content?path=src/WITHDRAW.cbl&side=working reads the current saved revision. Set side=baseline to read the protected original.
2. PUT /workspace/files accepts application/json with a complete replacement for each changed source. Keep paths relative, preserve fixed-format columns and send the full revision identifier.
   ```json
   {"revision":"<current revision>","changes":{"src/WITHDRAW.cbl":"<complete file text>"}}
   ```
   A file that does not exist yet is accepted only when its path is also in the optional `created` list (at most 40). It must be a COBOL program or copybook in an existing source folder. Any other unknown path is refused.
   POST /workspace/files/operation creates, renames or deletes one file. See "File operations" in API_CONTRACTS.md.
3. On success the server returns workspaceId, revision and diagnostics. The entire batch shares one revision. The server indexes the files before switching HEAD. Save all or Cmd/Ctrl+S reloads the IDE, including models, graph, search and v1 status. Sessions and proposals are revision-scoped. Reopen a conversation for the new version. An unsaved edit blocks chat generation, validation and acceptance in the IDE.
4. A stale save returns HTTP 409 with code stale. Preserve the local text separately before reloading. Resolve concurrent edits manually. Do not automatically resubmit old files. Old proposal IDs are unavailable in the new revision. The old revision cannot validate or accept.
5. POST /workspace/reset with confirm=true and the current revision restores the protected baseline under a fresh revision. Legacy requests may omit revision. Reset clears exported approvals. Approval requires the matching validated run. The returned X-Workspace-Revision header names the new snapshot. GET /export on a bundled sample returns the approved changes only.
6. The v1 router stays registered on the original app and every project. POST /ai/v1/workspaces/{id}/lineage with the current revision and a query to request a fresh trace. Source paths and one-based origins come from the existing parser. Copybook expansions retain separate program identities.

## Verification and remaining work

- The project server uses a single local writer. Immutable version folders and an atomic HEAD file replace direct writes to source files. A validation holds its starting directory and rechecks the revision on completion. Creating, renaming and deleting COBOL sources is supported, on imported projects too. Files named in cobalt.json cannot be renamed or deleted, and COPY or CALL lines are never rewritten. Multi-process locking and snapshot cleanup remain open.
- Opening unknown projects enables local analysis, lineage and manual saves. With the user's consent for that project, the AI can also explain the code and suggest changes, which stay unvalidated. See "AI on imported projects" in API_CONTRACTS.md. Compilation is limited to exact reviewed changes against unmodified bundled samples. Imported programs, arbitrary edits and general model output require an independently isolated runner before execution can be enabled. Never use the legacy single-workspace server as an untrusted code runner. With the isolated runner, a person can test unsaved edits against one program's part of the job instead of all of it. That is a preview and cannot be used to accept a change.
- The banking example contains four programs, three shared layouts and ten generated fixture pairs. All amounts are represented as decimal strings or integer paise. A scripted provider supplies the edit. The actual v1 routes perform parsing, lineage lookup, criteria checking, draft validation, compilation, behavioural comparison and approval. No live AI calls were made.
- The native environment passed type checks, web build, environment check with two AI configuration warnings, payroll verification, banking golden checks and a Chromium import/edit/save/reset smoke test. Docker is unavailable here. Confirm container startup, live provider consent and final API acceptance with the team before the rehearsal. FORTRAN is deferred.
