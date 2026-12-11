/**
 * Test stub for the `server-only` guard package.
 *
 * The real package throws when resolved through its client entry, which is what
 * happens inside Vitest's `vmThreads` pool. Tests are server-side domain logic,
 * so the guard is meaningless here; the config aliases `server-only` to this
 * empty module instead of relying on a per-file `vi.mock`.
 */
export {};
