# Docker execution handoff

Status on December 24: opt-in, awaiting real Docker verification and operator review. Keep the reviewed samples ready. The new adapter belongs to the existing project server. Never give a generated program the Docker socket. Run this server as a trusted local process on a dedicated disposable Linux VM with a local Docker daemon and cgroup v2. The ordinary Compose application has no daemon access. Do not mount the daemon into it.

## Rehearsal before enabling

Review runner/Dockerfile, runner/bridge.py and apps/server/src/cobc/docker.ts. Use a clean test checkout, Node 24, pnpm, native GnuCOBOL 3.2 and Docker with default seccomp. Check that the selected local Docker daemon enforces the configured cgroup controls. On Docker Desktop with a custom context, explicitly set DOCKER_HOST to the local Unix socket. The server intentionally ignores Docker client profiles and remote TCP contexts. Do not use a shared production daemon.

~~~bash
pnpm install --frozen-lockfile
pnpm check:env
pnpm typecheck
pnpm test --maxWorkers=2 --minWorkers=1 --testTimeout=30000
pnpm build:web
pnpm demo:verify
node --import tsx scripts/banking-tests.ts
python3 runner/test_bridge.py
docker build -t cobalt-runner:local runner
export COBALT_TEST_IMAGE="$(docker image inspect --format '{{.Id}}' cobalt-runner:local)"
test -n "$COBALT_TEST_IMAGE" && cobc --version && pnpm exec vitest run --no-file-parallelism --testTimeout=90000 apps/server/test/docker.integration.test.ts apps/server/test/business.test.ts apps/server/test/workspace-sync.test.ts apps/server/test/import-run.test.ts
docker ps -a --filter label=cobalt.disposable=true
~~~

Require the real Docker suites to pass without skips and no leaked containers. The banking v1 test uses a scripted provider with a different decimal literal from the sample patch and disables native compilation. The payroll cases compare 35% and 36% against the same approved arithmetic. Docker tests also check manual preview, a broken program, a time-limited loop, saved revision compilation, separate filesystems and effective resource settings. The default offline suite does not establish Docker isolation. The workflow in .github/workflows/runner.yml runs on a push to feat/workspace-execution when Actions is enabled.

After the team reviews the image and test results, start a dedicated local server with that exact image ID:

~~~bash
COBALT_RUNNER_IMAGE="$COBALT_TEST_IMAGE" node --import tsx scripts/projects.ts
~~~

To disable, unset COBALT_RUNNER_IMAGE in the environment and .env, then restart. An unavailable daemon or failed preflight permits only existing exact reviewed changes against clean bundled originals. After starting isolated work, errors never retry candidate code natively. Standalone compilation requires isolation. An imported project compiles and runs only in the isolated runner, never natively. The old change/validate endpoint stays reviewed-only.

## Frontend contract

Use /api/projects/banking or /api/projects/payroll as the prefix. /api alone selects payroll.

- GET /ai/v1/readiness returns workspaceId, revision, modified, compiler, compilerAvailable, nativeCompilerAvailable, dockerAvailable (daemon responds), isolatedRunnerOperational (image and effective probe), reviewedSampleExecution (native fallback), aiGeneratedExecution, standaloneCompilation, executionConfigured, mode and reason. Configuration on an import is an advisory structural check of the declaration, file presence at import and supported flags. It never grants execution. An import also has programRun and programs, and mode standalone while the runner works. Use the boolean permissions to enable controls. Refresh on revision changes.
- POST /execution/compile with {revision} returns {workspaceId,revision,modified,ok,results}. A failed compilation has compiler diagnostics in results. This operation never approves an edit. It also accepts imported projects.
- POST /execution/run with {revision,program,confirmed:true} runs one main program of an imported project; see [API contracts](API_CONTRACTS.md). Before it starts, all of its code is checked for system calls, calls and file names that are only known at run time, and file names with a path.
- POST /execution/validate with {revision,confirmed:true,changes,intent} previews full text replacements of existing sources with the reviewed scope and expected fields. The returned ValidationResult contains executionMode, compile logs, runs, coverage if traced, and field comparisons. A manual preview does not qualify for AI approval. An optional program (a source path) runs only the job steps which that program needs; see [API contracts](API_CONTRACTS.md).
- Use the existing AI v1 proposal validation and acceptance endpoints after explicit human review. Check the outer assessment.verdict and result.executionMode. Acceptance still requires a current revision, the exact passing run ID and explicit confirmation. Run a live provider rehearsal only after explicit per-project consent. Ask for a fresh edit, inspect the diff and criteria, validate, check docker mode, review results and accept. Save a manual edit and confirm the old revision is rejected.
- Stale requests return 409, prohibited execution returns 403, runner infrastructure failures return structured errors with code and error (503). Compiler and program failures have exitCode, timedOut and stderr. Missing, oversized or unreadable outputs block acceptance.

## Isolation review

The backend selects all Docker, compiler and executable arguments. Only pinned local image IDs are accepted. No mounts from the host. Selected source text and generated inputs travel through stdin, and the backend reads declared datasets and traces through a bounded protocol. Output files are read as regular files without following symbolic links. There is a separate container per side. Each first checks network routes, UID, effective capabilities, seccomp, privilege restrictions, root mount, cgroup v2 limits and a compiler round trip. The worker receives no application environment or provider keys.

Limits per container: one CPU, 512 MiB memory, 64 processes, 96 MiB writable work tmpfs, 4 MiB regular file limit, 256 KiB per process output stream and 2 MiB aggregate returned dataset/trace bytes. Job steps have a maximum 30 seconds, one program of an import 10 seconds, compiler invocations 60 seconds. The host forcibly removes the container on exit, including failures. A five-minute PID 1 lifetime and --rm cover ordinary server interruption. Check cleanup after daemon failures. Isolated source staging is removed, evidence including diffs remains in the protected local application state.

These checks cannot prove containment of malicious native code or integrity of output produced by that code. Docker shares the host kernel. Require an updated runtime, trusted image build and a dedicated host without sensitive data. The service assumes one trusted local operator. Never expose its HTTP port publicly. The runner does not add support for arbitrary commands. Imported COBOL runs through a fixed compiler command, with every file sent under a name that the server chooses.

## Local verification record, December 24

- Typecheck and web build passed. check:env passed with missing .env and AI key warnings. The tsx CLI could not create its IPC socket here, so check:env and demo:verify now use the same scripts through node --import tsx.
- 407 Vitest cases passed, 2 Docker-only cases skipped. Both Python transfer tests passed.
- Native GnuCOBOL 3.2: payroll naive patch missed four FORM16 changes, the correction passed all 89 comparisons. Banking passed with 8 unchanged and 2 expected changes. The existing 35/36% arithmetic tests ran natively.
- Docker CLI and daemon unavailable. No Docker enforcement, startup, runtime cleanup, Docker-backed AI acceptance or live model claim. The workflow is pending a push with permission to publish workflows.
