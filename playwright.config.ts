import { delimiter } from "node:path";
import { defineConfig } from "@playwright/test";

/**
 * Browser tests of the real app: installed Chrome, a real server and real Docker, with scripted AI replies.
 * Its own port and a temporary data folder, so a running dev server and the .cobalt workspaces are not touched.
 * E2E_PORT lets separate groups of tests run at the same time. Needs Docker and COBALT_RUNNER_IMAGE (see pnpm check:env).
 */
const PORT = Number(process.env.E2E_PORT ?? 8797);
// A shell opened before Docker Desktop was installed does not have it on PATH yet.
const docker =
  process.platform === "win32"
    ? delimiter + "C:\\Program Files\\Docker\\Docker\\resources\\bin"
    : "";
const env = Object.fromEntries(
  Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined),
);
const path = Object.keys(env).find((k) => k.toLowerCase() === "path") ?? "PATH";

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "*.spec.ts",
  outputDir: `.cobalt/e2e/${PORT}/results`,
  reporter: [["list"], ["json", { outputFile: `.cobalt/e2e/${PORT}/report.json` }]],
  // One server and one runner with a limit of four containers: tests take turns.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: true,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: "chrome",
    actionTimeout: 10_000,
    viewport: { width: 1600, height: 950 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  // Serves the built app too (pnpm build:web), so no second Vite runs beside a dev server.
  webServer: {
    command: "node --import tsx tests/e2e/server.ts",
    url: `http://127.0.0.1:${PORT}/api/projects`,
    env: { ...env, [path]: (env[path] ?? "") + docker, E2E_PORT: String(PORT) },
    reuseExistingServer: false,
    stdout: "ignore",
  },
});
