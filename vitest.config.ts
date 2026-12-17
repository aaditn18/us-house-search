import { defineConfig } from "vitest/config";

// App tests only. The harness in .claude/hooks tests itself with node:test so it runs without an install.
export default defineConfig({
  test: { include: ["src/**/*.test.{ts,tsx}", "tests/**/*.test.{ts,tsx}"], passWithNoTests: true },
});
