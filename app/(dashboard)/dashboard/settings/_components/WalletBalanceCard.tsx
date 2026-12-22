"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowUpRight, Wallet } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

export function WalletBalanceCard() {
  const { t, i18n } = useTranslation("wallet-usage");
  const [balance, setBalance] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/wallet/usage")
      .then(async (response) => {
        const data: unknown = await response.json();
        if (!response.ok || typeof data !== "object" || data === null || !("availableBalanceBdt" in data) || typeof data.availableBalanceBdt !== "string") {
          throw new Error(t("loadError"));
        }
        if (active) setBalance(data.availableBalanceBdt);
      })
      .catch((error: unknown) => {
        if (active) toast.error(error instanceof Error ? error.message : t("loadError"));
      });

    return () => {
      active = false;
    };
  }, [t]);

  const formattedBalance = balance === null
    ? t("loading")
    : new Intl.NumberFormat(i18n.language === "bn" ? "bn-BD" : "en-BD", {
        style: "currency",
        currency: "BDT",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(Number(balance));

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-center gap-4">
        <div className="rounded-xl bg-primary/10 p-3 text-primary">
          <Wallet className="h-6 w-6" />
        </div>
        <div>
          <h2 className="text-sm font-medium text-muted-foreground">{t("metrics.available")}</h2>
          <p className="mt-1 text-2xl font-bold text-foreground" aria-live="polite">
            {formattedBalance}
          </p>
        </div>
      </div>
      <Button asChild>
        <Link href="/dashboard/payment">
          {t("topUp")}
          <ArrowUpRight className="ml-2 h-4 w-4" />
        </Link>
      </Button>
    </motion.section>
  );
}
