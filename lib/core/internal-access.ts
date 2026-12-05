import "server-only";

import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/core/db";
import { getExplicitClerkRole, isInternalRole } from "@/lib/core/admin-rbac";
import { isFeatureEnabled } from "@/lib/core/feature-flags";

export type InternalAccess = {
  userId: string;
  /** The role that granted internal access, for audit/debug output. */
  role: string | null;
  isInternal: boolean;
};

/**
 * Resolve the caller's internal-access status.
 *
 * Clerk's session claims (`publicMetadata.role`) are authoritative when
 * present, then the Prisma `User.role` fallback — the same dual-source order as
 * `admin-auth.ts`, so a role changed on one side never silently disagrees with
 * the other. Session claims are read instead of `currentUser()` because this
 * runs on the hot merchant model-list routes; the DB fallback still covers
 * deployments where the role claim is not projected into the token.
 *
 * Returns `null` when there is no signed-in user. Callers decide whether that
 * is a 401 or simply "not internal".
 */
export async function getInternalAccess(): Promise<InternalAccess | null> {
  const { userId, sessionClaims } = await auth();
  if (!userId) return null;

  const clerkRole = getExplicitClerkRole(
    sessionClaims as unknown as Record<string, unknown> | null
  );

  if (isInternalRole(clerkRole)) {
    return { userId, role: clerkRole, isInternal: true };
  }

  const dbUser = await db.user.findUnique({
    where: { userId },
    select: { role: true },
  });

  const role = dbUser?.role ?? clerkRole ?? null;
  return { userId, role, isInternal: isInternalRole(role) };
}

/**
 * API-friendly convenience: `true` only for signed-in internal users.
 * Read-only checks fail closed — any error is treated as "not internal".
 */
export async function isInternalRequest(): Promise<boolean> {
  try {
    return (await getInternalAccess())?.isInternal === true;
  } catch (error) {
    console.error("[INTERNAL_ACCESS_CHECK]", error);
    return false;
  }
}

/**
 * May this caller use staff-only AI models?
 *
 * Two independent gates, both required:
 *   1. role is `internal`/`admin`/`super_admin`,
 *   2. the `internal_ai_models` feature flag is on for this caller.
 *
 * The flag is a kill switch and a staged-rollout lever; the role is the
 * entitlement. Keeping them separate means disabling the flag cannot leak
 * models to merchants, and granting a role cannot bypass an operator's
 * decision to turn the capability off.
 */
export async function canUseInternalModels(): Promise<boolean> {
  try {
    const access = await getInternalAccess();
    if (!access?.isInternal) return false;

    return isFeatureEnabled("internal_ai_models", {
      userId: access.userId,
      role: access.role,
    });
  } catch (error) {
    console.error("[INTERNAL_MODEL_ACCESS_CHECK]", error);
    return false;
  }
}

/**
 * Same decision, but for a *stored bot owner* rather than the current caller.
 *
 * Widget traffic is anonymous — the visitor has no role — yet the bot may have
 * been configured by an internal teammate. Execution follows the owner's
 * entitlement, not the visitor's identity.
 */
export async function internalModelsEnabledForRole(
  role: string | null | undefined,
  userId?: string | null
): Promise<boolean> {
  if (!isInternalRole(role)) return false;

  try {
    return await isFeatureEnabled("internal_ai_models", { role, userId });
  } catch (error) {
    console.error("[INTERNAL_MODEL_OWNER_CHECK]", error);
    return false;
  }
}
