/** Roles that grant access to the platform admin portal */
export const ADMIN_ROLES = ["admin", "super_admin"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

/**
 * Roles that grant internal-only product capabilities (advanced LLM models,
 * staff previews) **without** granting access to the admin portal.
 *
 * Admins are internal by definition, so `INTERNAL_ROLES` is a superset of
 * `ADMIN_ROLES`. Keeping the two lists separate means an `internal` teammate
 * can use staff-only features in production while `requireAdmin()` still
 * refuses to open `cfhq.chatsfly.com` for them.
 */
export const INTERNAL_ROLES = ["internal", "admin", "super_admin"] as const;
export type InternalRole = (typeof INTERNAL_ROLES)[number];

type ClerkPublicMetadata = {
  role?: string;
};

export function isAdminRole(role: string | null | undefined): role is AdminRole {
  return role === "admin" || role === "super_admin";
}

export function isInternalRole(role: string | null | undefined): role is InternalRole {
  return role === "internal" || isAdminRole(role);
}

/**
 * Edge-safe Clerk metadata check for proxy/middleware.
 */
export function isClerkAdminFromClaims(
  sessionClaims: Record<string, unknown> | null | undefined
): boolean {
  if (!sessionClaims) return false;

  const publicMeta = sessionClaims.publicMetadata as ClerkPublicMetadata | undefined;
  const legacyMeta = sessionClaims.metadata as ClerkPublicMetadata | undefined;

  return isAdminRole(publicMeta?.role) || isAdminRole(legacyMeta?.role);
}

export function getExplicitClerkRole(
  sessionClaims: Record<string, unknown> | null | undefined
): string | undefined {
  if (!sessionClaims) return undefined;
  const publicMeta = sessionClaims.publicMetadata as ClerkPublicMetadata | undefined;
  const legacyMeta = sessionClaims.metadata as ClerkPublicMetadata | undefined;
  return publicMeta?.role ?? legacyMeta?.role;
}
