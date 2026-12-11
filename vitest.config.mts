import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Vitest config.
 *
 * `test.environment` is `node` (the default) on purpose: everything under test
 * here is server-side domain logic — validation rules and secret comparison —
 * with no DOM. A jsdom environment would only slow the suite down.
 *
 * The `@/` alias mirrors `tsconfig.json`'s `paths`, so test files import the
 * same specifiers as the modules they cover.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
      // `server-only` throws through its client entry when Vitest's vmThreads
      // pool resolves it. Every test here is server-side domain logic.
      "server-only": fileURLToPath(
        new URL("./vitest.server-only-stub.ts", import.meta.url)
      ),
    },
  },
  test: {
    environment: "node",
    // Windows + Node 24: the default `forks` pool fails to initialise the
    // runner ("Cannot read properties of undefined (reading 'config')").
    // vmThreads is the working pool there; Linux CI keeps the default.
    pool: process.platform === "win32" ? "vmThreads" : "forks",
    include: ["lib/**/*.test.ts", "app/**/*.test.ts", "hooks/**/*.test.ts"],
  },
});
