"use client";

import { motion } from "framer-motion";
import { Cpu, DollarSign, TrendingUp, Wallet } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

export interface KpiSummaryData {
  workspacesOnPage: number;
  billedAmountBdt: number;
  providerCostBdt: number;
  providerCostUsd: number;
  markupBdt: number;
  marginPercent: number | null;
}

interface FinancialSummaryCardsProps {
  summary: KpiSummaryData;
  loading?: boolean;
}

export function FinancialSummaryCards({ summary, loading = false }: FinancialSummaryCardsProps) {
  const { t } = useTranslation("admin");
  const marginTone =
    summary.marginPercent === null
      ? "bg-gradient-to-br from-muted/40 to-transparent text-muted-foreground border-border"
      : summary.marginPercent >= 0
        ? "bg-gradient-to-br from-success/15 to-transparent text-success border-success/25"
        : "bg-gradient-to-br from-destructive/15 to-transparent text-destructive border-destructive/25";

  const cards = [
    {
      title: t("workspaces.kpi.walletBilled", "Wallet usage billed"),
      value: `৳${summary.billedAmountBdt.toLocaleString()}`,
      subtext: t("workspaces.kpi.workspaceCount", "Across {{total}} workspace(s) on this page", {
        total: summary.workspacesOnPage,
      }),
      icon: Wallet,
      tone: "bg-gradient-to-br from-success/15 to-transparent text-success border-success/25",
    },
    {
      title: t("workspaces.kpi.providerCost", "AI provider cost"),
      value: `৳${summary.providerCostBdt.toLocaleString()}`,
      subtext: t("workspaces.kpi.providerCostSub", "${{usd}} USD", {
        usd: summary.providerCostUsd.toLocaleString(),
      }),
      icon: Cpu,
      tone: "bg-gradient-to-br from-info/15 to-transparent text-info border-info/25",
    },
    {
      title: t("workspaces.kpi.markup", "Wallet markup"),
      value: `৳${summary.markupBdt.toLocaleString()}`,
      subtext: t("workspaces.kpi.markupSub", "Billed usage minus provider cost"),
      icon: DollarSign,
      tone: "bg-gradient-to-br from-primary/15 to-transparent text-primary border-primary/25",
    },
    {
      title: t("workspaces.kpi.margin", "Usage margin"),
      value: summary.marginPercent === null ? "—" : `${summary.marginPercent}%`,
      subtext: t("workspaces.kpi.marginSub", "Based on settled Wallet usage"),
      icon: TrendingUp,
      tone: marginTone,
    },
  ];

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card, idx) => {
        const Icon = card.icon;

        return (
          <motion.div
            key={card.title}
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, delay: idx * 0.05 }}
            className={cn(
              "relative overflow-hidden rounded-2xl border p-5 backdrop-blur-xl transition-all hover:shadow-lg",
              card.tone,
            )}
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {card.title}
              </p>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-background/80 shadow-sm backdrop-blur-md">
                <Icon className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3">
              {loading ? (
                <div className="h-8 w-24 animate-pulse rounded-lg bg-muted/60" />
              ) : (
                <p className="text-2xl font-bold tracking-tight text-foreground">{card.value}</p>
              )}
              <p className="mt-1 text-xs text-muted-foreground">{card.subtext}</p>
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}
