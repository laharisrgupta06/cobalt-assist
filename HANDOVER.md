# Phase 5C handover | 24 December 2026

> This is a record from 24 December 2026. Both branches listed under "Integration and release blockers" have since been merged. For the current state, read the [README](README.md) and [Frontend status](docs/FRONTEND_STATUS.md).

Branch `integration/phase5c`. Verified code tip `ccdb46c` precedes this documentation commit. Base merge `a9ed31a` matches web `c0600bc` and includes AI `bf5ded0` and workspace `5ebf5e7`.

## Run locally

Use a fresh checkout of this branch, Node 22+, pnpm 11.28.12 and GnuCOBOL 3.2. Windows PowerShell from repository root, with compiler paths set in each terminal.

~~~powershell
$env:Path="C:\msys64\ucrt64\bin;$env:Path"
$env:COB_CONFIG_DIR="C:\msys64\ucrt64\share\gnucobol\config"
$env:COB_COPY_DIR="C:\msys64\ucrt64\share\gnucobol\copy"
pnpm.cmd install --frozen-lockfile
pnpm.cmd check:env
pnpm.cmd dev:server
# Second terminal
pnpm.cmd dev:web
~~~

Open the Vite URL for payroll or append `?project=banking`. The default API is http://127.0.0.1:8787. Keep credentials private. Use scripted tests offline. Remote inference requires explicit consent.

## Delivered and API notes for Sushant

- `fb0eaac` asks for clarification on missing or ambiguous policy evidence before inference.
- `9c08eae` restores pending proposals. Under `/api/ai/v1/workspaces/:workspaceId`, GET `/conversations/:id` embeds pending proposals on retained turns. Fetch older `pendingProposalIds` via GET `/proposals/:id`. Check conversation, project, revision and status. Never auto-apply. Revalidate after restart.
- `7f1af71` persists criteria and review state in revision-specific sessions. Pass `policyReview.reviewId` and revision to POST `/lineage/review` with original criteria, roots and decisions, then POST `/criteria` with the exact reviewed draft and explicit confirmation. Reopen using decisions, draftCriteria and criteriaId. Unsubmitted edits are local. Review links depend on retained turns.
- `ccdb46c` preserves PIC alignment on plain declaration renames and separates baseline anchors from prior replacements in prompt v13. Scripted candidate-relative anchors reproduce 422 and leave the parent pending. Live effectiveness remains unverified.

## Integration and release blockers

Fetch before integrating. Both tips below advanced and remain outside this branch. Review unique commits and dependencies on a separate candidate from this branch. Integrate workspace contracts first, then web, each once. Reconcile overlapping changes with owners before a reviewed PR.

- **Abhiram**: workspace `6ec1915` includes CRLF work `a1a12fd` and Docker gates. Verify `apps/server/test/workspace-sync.test.ts:66`, `src/workspace/projects.ts` and `src/routes/intelligence.ts` under apps/server. Confirm banking v1 validation, reviewed acceptance, isolation and denied requests. Never execute imported or restricted source externally.
- **Sushant**: web `b3cb333` includes proposal recovery `2061def`. Reconcile with embedded proposals in `apps/web/src/{chat/useChat,ide/useProposals,ide/usePolicyReview,api/v1}.ts`. Verify reload, review controls, Save All conflicts across tabs, discard confirmation and fixture/cache/live labels in `ide/useBuffers.ts`, `api/client.ts` and `components/chat/ChatMessage.tsx`. Browser recovery remains unverified.

## Final checks

At `ccdb46c`, 424/425 tests passed. Banking LF/CRLF comparison blocked v1 approval coverage. Typecheck, production build, environment and compiler demo passed.

- [ ] Run `pnpm.cmd typecheck`, `pnpm.cmd test`, `pnpm.cmd build:web` and `pnpm.cmd check:env`. Record exit codes.
- [ ] Separately run `pnpm.cmd demo:verify` on trusted bundled samples. Preserve evidence and distinguish host compiler checks from isolated execution.
- [ ] Rehearse payroll and banking through projectApp, restart, stale 409, restricted 403, review, approval, export and reset. Complete browser checks above before release.

## Local fallback

Keep `C:\VS Files\cobalt-assist` on `integration/phase5b` at `349358e` with its uncommitted safeguards, evidence and launcher intact. HEAD alone is incomplete. See local `docs/TEAM_HANDOVER.md` for the scripted payroll subset. It uses createApp and cannot verify projectApp, banking or live AI. Do not merge it.
