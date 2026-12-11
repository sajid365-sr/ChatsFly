import "server-only";

/**
 * Explicit application environment.
 *
 * ⚠️ Why this exists: `NODE_ENV` only says "production build" and the request
 *    host says "which domain served it". Neither is a product decision. A
 *    staging deployment is also built with `NODE_ENV=production`, so feature
 *    behavior gated on `NODE_ENV` would treat staging as production. `APP_ENV`
 *    is the single, explicit answer to "which environment is this?".
 *
 * Routing/redirects may keep using host detection (`isDevDomain` in proxy.ts);
 * anything that changes *behavior* should ask this module instead.
 */
export const APP_ENVS = ["production", "staging", "development"] as const;

export type AppEnv = (typeof APP_ENVS)[number];

function normalizeAppEnv(value: string | undefined): AppEnv | null {
  const normalized = String(value ?? "").trim().toLowerCase();
  return (APP_ENVS as readonly string[]).includes(normalized)
    ? (normalized as AppEnv)
    : null;
}

/**
 * Resolve the current application environment.
 *
 * A missing/invalid `APP_ENV` falls back to `NODE_ENV`: production builds are
 * treated as production, everything else as development. Failing toward the
 * safer (non-production) side keeps staging-only tools from silently appearing
 * in production if the variable is forgotten.
 */
export function getAppEnv(): AppEnv {
  return (
    normalizeAppEnv(process.env.APP_ENV) ??
    (process.env.NODE_ENV === "production" ? "production" : "development")
  );
}

export function isProductionEnv(): boolean {
  return getAppEnv() === "production";
}

export function isNonProductionEnv(): boolean {
  return !isProductionEnv();
}
