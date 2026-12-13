import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    testTimeout: process.platform === "win32" ? 30000 : 5000,
    include: ["packages/*/test/**/*.test.ts", "apps/*/test/**/*.test.ts", "tests/**/*.test.ts"],
  },
});
