import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/core/admin-auth";
import {
  FEATURE_FLAG_DEFAULTS,
  FEATURE_FLAG_KEYS,
  getFeatureFlagMap,
  saveFeatureFlagConfig,
  type FeatureFlagConfig,
  type FeatureFlagKey,
  type FeatureFlagMap,
} from "@/lib/core/feature-flags";
import type { AppEnv } from "@/lib/core/env";

function isKnownFlag(value: unknown): value is FeatureFlagKey {
  return typeof value === "string" && (FEATURE_FLAG_KEYS as readonly string[]).includes(value);
}

/**
 * Show every known flag with its effective state. A flag with no stored row
 * still has a default; returning `{}` would render it "OFF" in the admin panel
 * while the runtime treats it as ON.
 */
function effectiveFlags(raw: FeatureFlagMap): FeatureFlagMap {
  return FEATURE_FLAG_KEYS.reduce<FeatureFlagMap>((result, key) => {
    result[key] = raw[key] ?? { enabled: FEATURE_FLAG_DEFAULTS[key] };
    return result;
  }, {});
}

function parseConfig(value: unknown): FeatureFlagConfig {
  const row = typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

  const environments = Array.isArray(row.environments)
    ? (row.environments.filter(
        (env): env is AppEnv =>
          env === "production" || env === "staging" || env === "development"
      ) as AppEnv[])
    : [];
  const roles = Array.isArray(row.roles)
    ? row.roles.filter((role): role is string => typeof role === "string")
    : [];
  const userIds = Array.isArray(row.userIds)
    ? row.userIds.filter((id): id is string => typeof id === "string")
    : [];
  const workspaceIds = Array.isArray(row.workspaceIds)
    ? row.workspaceIds.filter((id): id is string => typeof id === "string")
    : [];
  const rolloutPercentage = typeof row.rolloutPercentage === "number"
    ? Math.min(100, Math.max(0, Math.round(row.rolloutPercentage)))
    : undefined;

  return {
    enabled: row.enabled === true,
    ...(environments.length ? { environments } : {}),
    ...(roles.length ? { roles } : {}),
    ...(userIds.length ? { userIds } : {}),
    ...(workspaceIds.length ? { workspaceIds } : {}),
    ...(rolloutPercentage === undefined ? {} : { rolloutPercentage }),
  };
}

export async function GET() {
  try {
    const authResult = await requireAdminApi();
    if (authResult instanceof NextResponse) return authResult;

    const flags = (await getFeatureFlagMap(true)) ?? {};
    return NextResponse.json({ flags: effectiveFlags(flags), keys: FEATURE_FLAG_KEYS });
  } catch (error) {
    console.error("[ADMIN_FEATURE_FLAGS_GET]", error);
    return NextResponse.json(
      { error: "Could not read feature flags." },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request) {
  try {
    const authResult = await requireAdminApi();
    if (authResult instanceof NextResponse) return authResult;

    const body = await req.json();
    const key = body?.key;
    if (!isKnownFlag(key)) {
      return NextResponse.json(
        { error: "Unknown feature flag key.", code: "UNKNOWN_FEATURE_FLAG" },
        { status: 400 }
      );
    }

    const flags = await saveFeatureFlagConfig(key, parseConfig(body?.config));
    return NextResponse.json({ success: true, flags: effectiveFlags(flags) });
  } catch (error) {
    console.error("[ADMIN_FEATURE_FLAGS_PUT]", error);
    return NextResponse.json(
      { error: "Could not save the feature flag." },
      { status: 500 }
    );
  }
}
