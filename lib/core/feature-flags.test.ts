import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FeatureFlagKey } from "@/lib/domain/feature-flags";

vi.mock("server-only", () => ({}));

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));

vi.mock("@/lib/core/db", () => ({
  db: { platformSetting: { findUnique } },
}));

vi.mock("@/lib/core/env", () => ({
  getAppEnv: () => "production",
}));

async function loadFlagsModule() {
  // The module caches its map for 30s. Resetting modules gives every test a
  // clean cache so one test's fixture cannot leak into the next.
  vi.resetModules();
  return import("./feature-flags");
}

function setting(value: unknown) {
  return { key: "feature_flags", value };
}

describe("feature flags", () => {
  beforeEach(() => {
    findUnique.mockReset();
  });

  it("fails closed for unknown keys", async () => {
    findUnique.mockResolvedValue(setting({ internal_ai_models: { enabled: true } }));
    const { isFeatureEnabled } = await loadFlagsModule();

    // Deliberately bypass the type to exercise an unknown key at runtime.
    await expect(
      isFeatureEnabled("not_a_real_flag" as FeatureFlagKey)
    ).resolves.toBe(false);
  });

  it("fails closed when the database read fails", async () => {
    findUnique.mockRejectedValue(new Error("db down"));
    const { isFeatureEnabled } = await loadFlagsModule();

    await expect(isFeatureEnabled("internal_ai_models")).resolves.toBe(false);
  });

  it("evaluates the master switch first", async () => {
    findUnique.mockResolvedValue(
      setting({ internal_ai_models: { enabled: false, roles: ["internal"] } })
    );
    const { isFeatureEnabled } = await loadFlagsModule();

    await expect(
      isFeatureEnabled("internal_ai_models", { role: "internal" })
    ).resolves.toBe(false);
  });

  it("respects the environment allowlist", async () => {
    findUnique.mockResolvedValue(
      setting({
        internal_ai_models: { enabled: true, environments: ["staging"] },
      })
    );
    const { isFeatureEnabled } = await loadFlagsModule();

    await expect(isFeatureEnabled("internal_ai_models")).resolves.toBe(false);
  });

  it("matches role and user allowlists", async () => {
    findUnique.mockResolvedValue(
      setting({
        internal_ai_models: {
          enabled: true,
          roles: ["internal"],
          userIds: ["user_allowlisted"],
        },
      })
    );
    const { isFeatureEnabled } = await loadFlagsModule();

    await expect(
      isFeatureEnabled("internal_ai_models", { role: "internal" })
    ).resolves.toBe(true);
    await expect(
      isFeatureEnabled("internal_ai_models", { userId: "user_allowlisted" })
    ).resolves.toBe(true);
    await expect(
      isFeatureEnabled("internal_ai_models", { role: "user", userId: "other" })
    ).resolves.toBe(false);
  });

  it("handles percentage rollouts deterministically", async () => {
    findUnique.mockResolvedValue(
      setting({ internal_ai_models: { enabled: true, rolloutPercentage: 100 } })
    );
    const { isFeatureEnabled } = await loadFlagsModule();
    await expect(
      isFeatureEnabled("internal_ai_models", { userId: "user_1" })
    ).resolves.toBe(true);

    findUnique.mockResolvedValue(
      setting({ internal_ai_models: { enabled: true, rolloutPercentage: 0 } })
    );
    const zero = await loadFlagsModule();
    await expect(
      zero.isFeatureEnabled("internal_ai_models", { userId: "user_1" })
    ).resolves.toBe(false);
  });

  it("never includes an anonymous caller in a partial rollout", async () => {
    findUnique.mockResolvedValue(
      setting({ internal_ai_models: { enabled: true, rolloutPercentage: 50 } })
    );
    const { isFeatureEnabled } = await loadFlagsModule();

    await expect(isFeatureEnabled("internal_ai_models")).resolves.toBe(false);
  });
});
