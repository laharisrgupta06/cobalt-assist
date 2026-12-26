# CobaltAssist • workspace execution

> This is a record from 21 December 2026. Test counts and the Docker status have changed since. For the current setup, read the [README](README.md).

This is the integrated local implementation for December 21. See [the integration report and save contract](docs/WORKSPACE_INTEGRATION.md). The project includes both the web IDE and the AI v1 branch. It uses the published web IDE commit as the patch base.

## Native setup

Install Node 22 or later, pnpm 11 and GnuCOBOL 3.2. Open a terminal in the folder containing package.json. No AI key is needed for deterministic testing.

```sh
pnpm install --frozen-lockfile
node --import tsx scripts/check-env.ts
pnpm typecheck
pnpm exec vitest run --maxWorkers=2 --minWorkers=1 --testTimeout=30000
node --import tsx scripts/demo-verify.ts
node --import tsx scripts/banking-tests.ts
pnpm build:web
node --import tsx scripts/projects.ts
```

Open [Projects](http://127.0.0.1:8787/projects). Choose banking, payroll or import examples/tiny. Edit a source and click Save all. Reset to original restores the protected files. Browser drafts are separate from saved revisions. The earlier interface is available at [banking review](http://127.0.0.1:8787/?project=banking&legacy). Select Change → Load developer draft → Validate for the approved fixture without a live API key.

## Report

The integrated run passed 403 tests across 33 files using two workers. The payroll verifier detected the four expected omissions in the incomplete draft and passed the reference correction. The banking run changed records 0003 and 0009. Both withdrawals would leave savings below ₹1,000. Exactly ₹1,000 still passes. The current account reaching ₹999 is unaffected. The comparison found eight unchanged records, two expected differences and zero unexpected or missing changes. See examples/banking-system/expected for expected statement files and .cobalt/bank-check/tests/statements.json after execution for current observations.

Docker configuration is included for a separate rehearsal with docker compose up --build. No independent execution sandbox has been verified. Keep arbitrary code execution disabled.
