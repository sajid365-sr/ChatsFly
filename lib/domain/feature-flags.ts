import type { AppEnv } from "@/lib/core/env";

/**
 * Client-safe feature-flag contract.
 *
 * ⚠️ Kept separate from `lib/core/feature-flags.ts` because that module is
 *    `server-only` (it reads the DB). The admin panel and API routes need the
 *    same key list and shape without dragging server code into the browser.
 */
export const FEATURE_FLAG_KEYS = ["internal_ai_models", "payg_wallet_billing"] as const;

export type FeatureFlagKey = (typeof FEATURE_FLAG_KEYS)[number];

/**
 * Behavior when no `feature_flags` row exists yet.
 *
 * This is not a license to leak: `internal_ai_models` additionally requires
 * the internal role, so the default only preserves the role-based behavior an
 * existing deployment already had. Defaults keep this system from silently
 * changing behavior the day it ships.
 */
export const FEATURE_FLAG_DEFAULTS: Record<FeatureFlagKey, boolean> = {
  internal_ai_models: true,
  payg_wallet_billing: false,
};

export interface FeatureFlagConfig {
  /** Master switch. Missing/false means off. */
  enabled?: boolean;
  /** Restrict to these environments. Empty/missing means all environments. */
  environments?: AppEnv[];
  /** Allowlist by role (`internal`, `admin`, …). */
  roles?: string[];
  /** Allowlist by Clerk/Prisma user id. */
  userIds?: string[];
  /** Allowlist by active workspace id. */
  workspaceIds?: string[];
  /**
   * Percentage rollout (0–100). Requires a `userId` or `workspaceId` to bucket
   * deterministically; an anonymous caller is never included in a partial
   * rollout.
   */
  rolloutPercentage?: number;
}

export type FeatureFlagMap = Partial<Record<FeatureFlagKey, FeatureFlagConfig>>;
