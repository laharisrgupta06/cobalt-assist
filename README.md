# CobaltAssist

CobaltAssist is a local change workbench for the included fixed-format COBOL payroll demo. A proposed tax change can compile, execute every indexed paragraph, and still leave four year-end statements wrong. The workbench compares real job outputs with a declared intent before approval.

## Run locally

Use Node 22, pnpm 11.28.12 (pinned in `package.json`), GnuCOBOL 3.2 and a working C compiler. Ensure `cobc` and its runtime libraries are on the process path. If pnpm is missing, run `corepack enable pnpm` in a writable Node installation or enable it in a local directory on PATH.

1. Run `pnpm install --frozen-lockfile`.
2. Copy `.env.example` to `.env` and set `GROQ_API_KEY` locally for AI features. Keep the file private. Manual changes and deterministic checks work without a key.
3. Run `pnpm check:env`, then `pnpm demo:verify`.
4. Run `pnpm dev:server` in one terminal and `pnpm dev:web` in another. Open [the workbench](http://127.0.0.1:5173). Vite proxies API requests to port 8787.

On Windows, use a matched GnuCOBOL and GCC installation. For an unpacked MSYS2 UCRT64 toolchain, set the following in the PowerShell sessions that run the compiler. Replace the installation path as needed.

```powershell
$u = "C:\msys64\ucrt64"
$env:Path = "$u\bin;$env:Path"
$env:COB_CONFIG_DIR = "$u\share\gnucobol\config"
$env:COB_CFLAGS = '-I"' + $u + '\include"'
$env:COB_LIBS = '-L"' + $u + '\lib" -lcob'
```

## Five-minute demo

1. Open the dependency map and ask **How is monthly TDS computed?** Check the citations. In **Data dictionary**, select **TAX-SLAB** to inspect the seven rows.
2. Open **Change** and generate intent for the prefilled fictional Budget 2027 request. Review the threshold of 3,000,000 and expected fields. **Inspect TAXSLAB impact** shows the two hard-coded bounds in FORM16 at lines 55 and 73.
3. Choose **Load developer draft** and **Validate**. The copybook-only change compiles. Expand the compiler log, paragraph coverage and FORM16OUT results. Approval requires explicit acknowledgement of exceptions. Leave it unchecked.
4. Choose **Propose change**. Review both files and validate again. Confirm the actual counts before approving. If AI is offline, load the developer draft without generating intent to use the scenario intent, then edit both FORM16 bounds in the candidate to use `TAX-SLAB-COUNT` in place of 7. Preserve fixed-format columns.
5. **Approve** the clean candidate. Open the evidence and use **Reset demo workspace** in the header. The working copy is disposable. Reset preserves evidence and cached AI responses.

| Candidate       | Compared | Unchanged | Expected | Unexpected | Missing |
| --------------- | -------: | --------: | -------: | ---------: | ------: |
| Developer draft |       89 |        80 |        5 |          0 |       4 |
| Reference fix   |       89 |        80 |        9 |          0 |       0 |

The demo manifest enables `-ftrace`. Coverage counts distinct program and paragraph pairs visited across the job chain, excluding the number of times each one ran. Both candidates visited 22 of 22 indexed paragraphs. The 89 comparisons include the department report. Only the declared scenario has these expected counts.

## Checks and rehearsal

Run `pnpm typecheck`, `pnpm test`, `pnpm demo:verify` and `pnpm build:web`. Check for skipped compiler suites if GnuCOBOL is missing. See [the G8 report](G8-REPORT.md) and [the plan](plan.md) for details.

The optional Chrome rehearsal uses live Groq quota on cache misses. **Use a disposable clone** because the script approves a clean candidate and resets the demo twice. It checks the diff, approval lock, evidence and working files. It leaves screenshots in `.cobalt/`. Install Chrome and run the following from the configured clone in separate terminals as indicated.

```sh
npm install --prefix .cobalt/browser --no-save --ignore-scripts playwright-core@1.66.0
# Terminal 1
PORT=8788 pnpm --filter @cobalt/server start
# Terminal 2
COBALT_API=http://127.0.0.1:8788 pnpm --filter @cobalt/web exec vite --port 5174
# Terminal 3
node scripts/rehearse.mjs
```

In PowerShell, set `$env:PORT="8788"` and `$env:COBALT_API="http://127.0.0.1:8788"` in the respective terminals before running the pnpm commands.

## Boundaries

Use trusted local demo sources only. Validation runs native code. The static checks and timeouts do not provide OS isolation. AI requests send selected code to the configured provider. The repository index describes the baseline. Candidate edits remain staged until approval. The server recreates the demo workspace on startup. Reports are saved as Markdown and JSON under `.cobalt/evidence/`. The illustrative tax model is fictional. FORTRAN support remains future work.
