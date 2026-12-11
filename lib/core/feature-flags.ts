import "server-only";

import { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { getAppEnv, type AppEnv } from "@/lib/core/env";
import {
  FEATURE_FLAG_DEFAULTS,
  FEATURE_FLAG_KEYS,
  type FeatureFlagConfig,
  type FeatureFlagKey,
  type FeatureFlagMap,
} from "@/lib/domain/feature-flags";

/**
 * DB-backed feature flags.
 *
 * ⚠️ Policy: a feature that ships to `main` but must stay dark for merchants is
 *    gated here, not kept on a branch. The flag is the reason the code is safe
 *    to deploy; a flag that has been on for every environment for a while should
 *    be removed together with the dead branch.
 *
 * Storage reuses `PlatformSetting` (`key @unique` + JSON value), so no DDL is
 * required. Unknown keys fail **closed**; a known key with no stored decision
 * falls back to `FEATURE_FLAG_DEFAULTS`. An unreadable row fails closed — a DB
 * error is "off", never an assumption that a flag is on. Writes are admin-only
 * (see `app/api/admin/system/flags/route.ts`).
 *
 * The key list and config shape live in `lib/domain/feature-flags.ts` so the
 * admin client can share them without importing this server-only module.
 */
export { FEATURE_FLAG_DEFAULTS, FEATURE_FLAG_KEYS };
export type { FeatureFlagConfig, FeatureFlagKey, FeatureFlagMap };

export type FeatureFlagContext = {
  userId?: string | null;
  role?: string | null;
  workspaceId?: string | null;
};

const SETTING_KEY = "feature_flags";
const CACHE_TTL_MS = 30_000;

let cache: { value: FeatureFlagMap; expiresAt: number } | null = null;

function isKnownFlag(key: string): key is FeatureFlagKey {
  return (FEATURE_FLAG_KEYS as readonly string[]).includes(key);
}

function sanitizeMap(value: unknown): FeatureFlagMap {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};

  const result: FeatureFlagMap = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!isKnownFlag(key)) continue;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) continue;

    const row = raw as Record<string, unknown>;
    const environments = Array.isArray(row.environments)
      ? row.environments.filter(
          (env): env is AppEnv =>
            env === "production" || env === "staging" || env === "development"
        )
      : undefined;
    const rollout = typeof row.rolloutPercentage === "number"
      ? Math.min(100, Math.max(0, row.rolloutPercentage))
      : undefined;

    result[key] = {
      enabled: row.enabled === true,
      ...(environments?.length ? { environments } : {}),
      ...(Array.isArray(row.roles)
        ? { roles: row.roles.filter((role): role is string => typeof role === "string") }
        : {}),
      ...(Array.isArray(row.userIds)
        ? { userIds: row.userIds.filter((id): id is string => typeof id === "string") }
        : {}),
      ...(Array.isArray(row.workspaceIds)
        ? {
            workspaceIds: row.workspaceIds.filter(
              (id): id is string => typeof id === "string"
            ),
          }
        : {}),
      ...(rollout === undefined ? {} : { rolloutPercentage: rollout }),
    };
  }

  return result;
}

/** Read the flag map, with a short in-process cache. `null` means unreadable. */
export async function getFeatureFlagMap(force = false): Promise<FeatureFlagMap | null> {
  if (!force && cache && cache.expiresAt > Date.now()) return cache.value;

  try {
    const setting = await db.platformSetting.findUnique({
      where: { key: SETTING_KEY },
    });
    const value = sanitizeMap(setting?.value);
    cache = { value, expiresAt: Date.now() + CACHE_TTL_MS };
    return value;
  } catch (error) {
    console.error("[FEATURE_FLAGS_READ]", error);
    // Fail closed. Do not cache the failure, so the next request can recover.
    return null;
  }
}

function stableBucket(seed: string): number {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  }
  return hash % 100;
}

function matchesAllowlist(config: FeatureFlagConfig, context: FeatureFlagContext): boolean {
  const hasTargeting =
    (config.roles?.length ?? 0) > 0 ||
    (config.userIds?.length ?? 0) > 0 ||
    (config.workspaceIds?.length ?? 0) > 0;

  if (!hasTargeting) return true;

  if (context.userId && config.userIds?.includes(context.userId)) return true;
  if (context.role && config.roles?.includes(context.role)) return true;
  if (context.workspaceId && config.workspaceIds?.includes(context.workspaceId)) return true;

  return false;
}

/**
 * Evaluate one flag for one caller.
 *
 * Order matters: master switch → environment → allowlist → percentage.
 */
export async function isFeatureEnabled(
  key: FeatureFlagKey,
  context: FeatureFlagContext = {}
): Promise<boolean> {
  if (!isKnownFlag(key)) return false;

  const map = await getFeatureFlagMap();
  if (!map) return false;

  const config = map[key];

  // No stored decision → the deployment's backwards-compatible default.
  if (!config) return FEATURE_FLAG_DEFAULTS[key];
  if (!config.enabled) return false;

  if (config.environments?.length && !config.environments.includes(getAppEnv())) {
    return false;
  }

  if (!matchesAllowlist(config, context)) return false;

  const percentage = config.rolloutPercentage;
  if (percentage === undefined || percentage >= 100) return true;
  if (percentage <= 0) return false;

  const identity = context.userId || context.workspaceId;
  if (!identity) return false;

  return stableBucket(`${key}:${identity}`) < percentage;
}

/** Admin-only write helper. Invalidates the cache immediately. */
export async function saveFeatureFlagConfig(
  key: FeatureFlagKey,
  config: FeatureFlagConfig
): Promise<FeatureFlagMap> {
  if (!isKnownFlag(key)) {
    throw new Error(`Unknown feature flag: ${key}`);
  }

  const current = (await getFeatureFlagMap(true)) ?? {};
  const next = sanitizeMap({ ...current, [key]: config });
  // The sanitized map is plain JSON; Prisma's Json input type needs the cast
  // because the object has no index signature.
  const value = next as unknown as Prisma.InputJsonValue;

  await db.platformSetting.upsert({
    where: { key: SETTING_KEY },
    update: { value },
    create: { key: SETTING_KEY, value },
  });

  cache = { value: next, expiresAt: Date.now() + CACHE_TTL_MS };
  return next;
}
