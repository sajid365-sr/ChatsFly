"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowUpRight, Loader2, Wallet as WalletIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WALLET_LOW_BALANCE_RUNWAY_DAYS } from "@/lib/domain/wallet-alert-policy";

interface WalletUsageResponse {
  status: string;
  availableBalanceBdt: string;
  reservedBdt: string;
  usageSpendBdt: string;
  dailyAverageBdt: string;
  runwayDays: number | null;
  usageWindowDays: number;
  dailyUsage: Array<{ day: string; billedAmountBdt: string }>;
  recentUsage: Array<{
    id: string;
    provider: string;
    modelId: string;
    inputTokens: number;
    outputTokens: number;
    billedAmountBdt: string;
    costSource: string;
    createdAt: string;
  }>;
}

function isWalletUsageResponse(value: unknown): value is WalletUsageResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "availableBalanceBdt" in value &&
    typeof value.availableBalanceBdt === "string" &&
    "dailyUsage" in value &&
    Array.isArray(value.dailyUsage) &&
    "recentUsage" in value &&
    Array.isArray(value.recentUsage)
  );
}

export default function WalletUsageDashboard() {
  const { t, i18n } = useTranslation("wallet-usage");
  const [usage, setUsage] = useState<WalletUsageResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const money = useMemo(
    () =>
      new Intl.NumberFormat(i18n.language === "bn" ? "bn-BD" : "en-BD", {
        style: "currency",
        currency: "BDT",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
    [i18n.language],
  );

  useEffect(() => {
    let active = true;
    fetch("/api/wallet/usage")
      .then(async (response) => {
        const data: unknown = await response.json();
        if (!response.ok) {
          const message =
            typeof data === "object" && data !== null && "error" in data
              ? String(data.error)
              : t("loadError");
          throw new Error(message);
        }
        if (!isWalletUsageResponse(data)) throw new Error(t("loadError"));
        if (active) setUsage(data);
      })
      .catch((error: unknown) => {
        if (active) toast.error(error instanceof Error ? error.message : t("loadError"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t]);

  const dailyUsage = usage?.dailyUsage ?? [];
  const maxDailySpend = Math.max(0, ...dailyUsage.map((day) => Number(day.billedAmountBdt)));
  const runwayPercent = usage?.runwayDays
    ? Math.min(100, (usage.runwayDays / 30) * 100)
    : 0;
  const lowBalance =
    !!usage &&
    Number(usage.dailyAverageBdt) > 0 &&
    Number(usage.availableBalanceBdt) <=
    Number(usage.dailyAverageBdt) * WALLET_LOW_BALANCE_RUNWAY_DAYS;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 pb-10">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm font-medium text-primary">{t("eyebrow")}</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-foreground">{t("title")}</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{t("description")}</p>
        </div>
        <Button asChild>
          <Link href="/dashboard/payment">
            <WalletIcon className="mr-2 h-4 w-4" />
            {t("topUp")}
            <ArrowUpRight className="ml-2 h-4 w-4" />
          </Link>
        </Button>
      </header>

      {usage?.status === "suspended" && (
        <div className="rounded-xl border border-warning/30 bg-warning/10 p-4 text-sm text-foreground">
          {t("walletSuspended")}
        </div>
      )}
      {lowBalance && (
        <div className="flex flex-col gap-3 rounded-xl border border-warning/30 bg-warning/10 p-4 text-sm text-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>{t("lowBalance")}</p>
          <Button asChild size="sm" variant="outline" className="shrink-0">
            <Link href="/dashboard/payment">{t("topUp")}</Link>
          </Button>
        </div>
      )}

      {loading ? (
        <div className="flex min-h-64 items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t("loading")}
        </div>
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ["available", usage?.availableBalanceBdt ?? "0"],
              ["reserved", usage?.reservedBdt ?? "0"],
              ["usageSpend", usage?.usageSpendBdt ?? "0"],
              ["dailyAverage", usage?.dailyAverageBdt ?? "0"],
            ].map(([key, value]) => (
              <motion.article
                key={key}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25 }}
                className="rounded-2xl border border-border bg-card p-5 shadow-sm"
              >
                <p className="text-sm text-muted-foreground">{t(`metrics.${key}`)}</p>
                <p className="mt-2 text-2xl font-bold text-foreground">{money.format(Number(value))}</p>
                {key === "usageSpend" && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("windowLabel", { days: usage?.usageWindowDays ?? 30 })}
                  </p>
                )}
              </motion.article>
            ))}
          </section>

          <section className="grid gap-6 lg:grid-cols-[1.4fr_0.6fr]">
            <article className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-7">
              <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                <div>
                  <h2 className="font-semibold text-foreground">{t("spendTrendTitle")}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t("spendTrendDescription", { days: usage?.usageWindowDays ?? 30 })}
                  </p>
                </div>
                <Badge variant="outline">{t("windowLabel", { days: usage?.usageWindowDays ?? 30 })}</Badge>
              </div>
              {dailyUsage.length ? (
                <div
                  className="mt-8 flex h-48 items-end gap-1 overflow-x-auto"
                  aria-label={t("spendTrendTitle")}
                >
                  {dailyUsage.map((day) => {
                    const value = Number(day.billedAmountBdt);
                    const height = maxDailySpend > 0 ? Math.max(4, (value / maxDailySpend) * 100) : 0;
                    return (
                      <div
                        key={day.day}
                        className="group flex h-full min-w-4 flex-1 flex-col items-center justify-end"
                        title={`${new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium" })
                          .format(new Date(day.day))}: ${money.format(value)}`}
                      >
                        <div
                          className="w-full rounded-t-sm bg-primary/70 transition-colors group-hover:bg-primary"
                          style={{ height: `${height}%` }}
                        />
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-8 rounded-xl bg-muted/30 p-8 text-center text-sm text-muted-foreground">
                  {t("noUsage")}
                </p>
              )}
            </article>

            <article className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-7">
              <div>
                <h2 className="font-semibold text-foreground">{t("runwayTitle")}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{t("runwayDescription")}</p>
              </div>
              <p className="text-3xl font-bold text-foreground">
                {usage?.runwayDays === null || usage?.runwayDays === undefined
                  ? t("runwayUnknown")
                  : t("runwayDays", { days: usage.runwayDays })}
              </p>
              <div
                className="h-2 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={30}
                aria-valuenow={Math.min(30, usage?.runwayDays ?? 0)}
                aria-label={t("runwayTitle")}
              >
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300"
                  style={{ width: `${runwayPercent}%` }}
                />
              </div>
              <p className="text-xs text-muted-foreground">{t("runwayNote")}</p>
              <Button asChild variant="outline" className="w-full">
                <Link href="/dashboard/payment">{t("manageWallet")}</Link>
              </Button>
            </article>
          </section>

          <section className="space-y-4">
            <div>
              <h2 className="font-semibold text-foreground">{t("recentUsageTitle")}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t("recentUsageDescription")}</p>
            </div>
            {usage?.recentUsage.length ? (
              <div className="space-y-2">
                {usage.recentUsage.map((entry) => (
                  <article
                    key={entry.id}
                    className="grid gap-2 rounded-xl border border-border bg-card p-4 sm:grid-cols-[1fr_auto_auto]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{entry.modelId}</p>
                      <p className="text-xs text-muted-foreground">
                        {entry.provider} · {t(`costSources.${entry.costSource}`, entry.costSource)} ·{" "}
                        {new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" })
                          .format(new Date(entry.createdAt))}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {t("tokenUsage", {
                          input: entry.inputTokens,
                          output: entry.outputTokens,
                        })}
                      </p>
                    </div>
                    <Badge className="w-fit self-center" variant="outline">
                      {t("settled")}
                    </Badge>
                    <p className="self-center text-sm font-semibold text-foreground sm:text-right">
                      {money.format(Number(entry.billedAmountBdt))}
                    </p>
                  </article>
                ))}
              </div>
            ) : (
              <p className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
                {t("noUsage")}
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
