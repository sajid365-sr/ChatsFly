"use client";

import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { Flag, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  FEATURE_FLAG_KEYS,
  type FeatureFlagConfig,
  type FeatureFlagKey,
  type FeatureFlagMap,
} from "@/lib/domain/feature-flags";

const APP_ENVS = ["production", "staging", "development"] as const;

type ApiResponse = {
  flags?: FeatureFlagMap;
  error?: string;
};

function toDraft(flags: FeatureFlagMap, key: FeatureFlagKey): FeatureFlagConfig {
  const saved = flags[key] ?? {};
  return {
    enabled: saved.enabled === true,
    environments: saved.environments ? [...saved.environments] : [],
    roles: saved.roles ? [...saved.roles] : [],
    userIds: saved.userIds ? [...saved.userIds] : [],
    workspaceIds: saved.workspaceIds ? [...saved.workspaceIds] : [],
    rolloutPercentage: saved.rolloutPercentage,
  };
}

export function FeatureFlagsPanel() {
  const { t } = useTranslation("admin");
  const [flags, setFlags] = useState<FeatureFlagMap>({});
  const [drafts, setDrafts] = useState<Partial<Record<FeatureFlagKey, FeatureFlagConfig>>>({});
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<FeatureFlagKey | null>(null);

  const fetchFlags = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/system/flags");
      const json = (await response.json()) as ApiResponse;
      if (!response.ok) throw new Error(json.error || "load failed");

      const next = json.flags ?? {};
      setFlags(next);
      setDrafts(
        FEATURE_FLAG_KEYS.reduce<Partial<Record<FeatureFlagKey, FeatureFlagConfig>>>(
          (acc, key) => {
            acc[key] = toDraft(next, key);
            return acc;
          },
          {}
        )
      );
    } catch {
      toast.error(t("featureFlags.loadError", "Could not load feature flags."));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    // One-shot mount fetch. The state updates happen asynchronously after the
    // request resolves, not synchronously in the effect body.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchFlags();
  }, [fetchFlags]);

  const updateDraft = (key: FeatureFlagKey, patch: Partial<FeatureFlagConfig>) => {
    setDrafts((current) => {
      const base = current[key] ?? toDraft(flags, key);
      return { ...current, [key]: { ...base, ...patch } };
    });
  };

  const isDirty = (key: FeatureFlagKey) =>
    JSON.stringify(drafts[key] ?? toDraft(flags, key)) !== JSON.stringify(toDraft(flags, key));

  const save = async (key: FeatureFlagKey) => {
    const config = drafts[key] ?? toDraft(flags, key);
    setSavingKey(key);
    try {
      const response = await fetch("/api/admin/system/flags", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key,
          config: {
            ...config,
            environments: config.environments?.length ? config.environments : undefined,
            roles: config.roles?.length ? config.roles : undefined,
          },
        }),
      });
      const json = (await response.json()) as ApiResponse;
      if (!response.ok) throw new Error(json.error || "save failed");

      const next = json.flags ?? {};
      setFlags(next);
      setDrafts((current) => ({ ...current, [key]: toDraft(next, key) }));
      toast.success(t("featureFlags.saved", "Feature flag saved."));
    } catch {
      toast.error(t("featureFlags.saveError", "Could not save the feature flag."));
    } finally {
      setSavingKey(null);
    }
  };

  if (loading) {
    return (
      <div className="py-10 text-center text-sm text-muted-foreground">
        {t("featureFlags.loading", "Loading feature flags…")}
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="w-full rounded-2xl border border-primary/10 bg-card p-6 shadow-sm space-y-5"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Flag className="h-5 w-5" />
        </div>
        <div>
          <h3 className="text-base font-semibold">
            {t("featureFlags.title", "Feature Flags")}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t(
              "featureFlags.description",
              "Ship code to production disabled, then turn it on for environments, roles, or specific accounts."
            )}
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {FEATURE_FLAG_KEYS.map((key) => {
          const draft = drafts[key] ?? toDraft(flags, key);
          const dirty = isDirty(key);
          const environments = draft.environments ?? [];
          const roles = draft.roles ?? [];

          return (
            <div
              key={key}
              className="rounded-xl border border-border/60 bg-muted/20 p-4 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      {t(`featureFlags.flags.${key}.label`, key)}
                    </span>
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[10px] px-1.5 py-0",
                        draft.enabled
                          ? "border-success/30 bg-success/10 text-success"
                          : "border-border bg-muted text-muted-foreground"
                      )}
                    >
                      {draft.enabled ? t("featureFlags.on", "ON") : t("featureFlags.off", "OFF")}
                    </Badge>
                  </div>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {t(`featureFlags.flags.${key}.description`, "")}
                  </p>
                </div>
                <Switch
                  checked={draft.enabled === true}
                  onCheckedChange={(checked) => updateDraft(key, { enabled: checked })}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-[11px] text-muted-foreground">
                  {t("featureFlags.environment", "Environments")}
                </Label>
                <div className="flex flex-wrap gap-1.5">
                  {APP_ENVS.map((env) => {
                    const selected = environments.includes(env);
                    return (
                      <button
                        key={env}
                        type="button"
                        onClick={() =>
                          updateDraft(key, {
                            environments: selected
                              ? environments.filter((item) => item !== env)
                              : [...environments, env],
                          })
                        }
                        className={cn(
                          "rounded-lg border px-2 py-1 text-[10px] font-medium transition-colors",
                          selected
                            ? "border-primary/40 bg-primary/10 text-primary"
                            : "border-border bg-card text-muted-foreground hover:border-primary/30"
                        )}
                      >
                        {env}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10px] text-muted-foreground">
                  {environments.length === 0
                    ? t("featureFlags.allEnvironments", "No selection = all environments")
                    : null}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-[11px] text-muted-foreground">
                    {t("featureFlags.roles", "Roles (comma separated)")}
                  </Label>
                  <Input
                    value={roles.join(", ")}
                    onChange={(event) =>
                      updateDraft(key, {
                        roles: event.target.value
                          .split(",")
                          .map((role) => role.trim())
                          .filter(Boolean),
                      })
                    }
                    placeholder={t("featureFlags.rolesPlaceholder", "internal, admin")}
                    className="h-8 text-xs rounded-xl border-primary/20"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[11px] text-muted-foreground">
                    {t("featureFlags.rollout", "Rollout %")}
                  </Label>
                  <Input
                    type="number"
                    min="0"
                    max="100"
                    value={draft.rolloutPercentage ?? ""}
                    onChange={(event) =>
                      updateDraft(key, {
                        rolloutPercentage: event.target.value === ""
                          ? undefined
                          : Number(event.target.value),
                      })
                    }
                    className="h-8 text-xs rounded-xl border-primary/20"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-[11px] text-muted-foreground">
                    {t("featureFlags.userIds", "User IDs (comma separated)")}
                  </Label>
                  <Input
                    value={(draft.userIds ?? []).join(", ")}
                    onChange={(event) =>
                      updateDraft(key, {
                        userIds: event.target.value
                          .split(",")
                          .map((id) => id.trim())
                          .filter(Boolean),
                      })
                    }
                    className="h-8 text-xs rounded-xl border-primary/20"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[11px] text-muted-foreground">
                    {t("featureFlags.workspaceIds", "Workspace IDs (comma separated)")}
                  </Label>
                  <Input
                    value={(draft.workspaceIds ?? []).join(", ")}
                    onChange={(event) =>
                      updateDraft(key, {
                        workspaceIds: event.target.value
                          .split(",")
                          .map((id) => id.trim())
                          .filter(Boolean),
                      })
                    }
                    className="h-8 text-xs rounded-xl border-primary/20"
                  />
                </div>
              </div>
              <p className="text-[10px] text-muted-foreground">
                {t(
                  "featureFlags.allowlistHint",
                  "When any role, user, or workspace allowlist is set, only matching accounts are included."
                )}
              </p>

              <div className="flex justify-end">
                <Button
                  size="sm"
                  disabled={!dirty || savingKey === key}
                  onClick={() => save(key)}
                  className="rounded-xl text-xs gap-1.5 bg-brand-gradient text-primary-foreground hover:opacity-90"
                >
                  {savingKey === key ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  {t("featureFlags.save", "Save")}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </motion.div>
  );
}
