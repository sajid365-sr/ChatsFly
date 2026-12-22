"use client";

import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { ArrowDownLeft, Loader2, Wallet as WalletIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface WalletLedgerEntry {
  id: string;
  eventType: string;
  amountBdt: string;
  availableBalanceAfterBdt: string;
  description: string | null;
  createdAt: string;
}

interface WalletResponse {
  availableBalanceBdt: string;
  reservedBdt: string;
  currency: "BDT";
  ledgerEntries: WalletLedgerEntry[];
}

export default function PaymentPage() {
  const { t, i18n } = useTranslation("payment");
  const [amount, setAmount] = useState("500");
  const [wallet, setWallet] = useState<WalletResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const formatter = useMemo(
    () =>
      new Intl.NumberFormat(i18n.language === "bn" ? "bn-BD" : "en-BD", {
        style: "currency",
        currency: "BDT",
        minimumFractionDigits: 2,
      }),
    [i18n.language]
  );

  useEffect(() => {
    let active = true;
    fetch("/api/wallet")
      .then(async (response) => {
        const data: unknown = await response.json();
        if (!response.ok) {
          const message =
            typeof data === "object" && data !== null && "error" in data
              ? String(data.error)
              : t("wallet.loadError");
          throw new Error(message);
        }
        if (active) setWallet(data as WalletResponse);
      })
      .catch((error: unknown) => {
        if (active) {
          toast.error(error instanceof Error ? error.message : t("wallet.loadError"));
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [t]);

  const parsedAmount = Number(amount);
  const amountIsValid =
    /^\d+(?:\.\d{1,2})?$/.test(amount.trim()) &&
    Number.isFinite(parsedAmount) &&
    parsedAmount >= 50;

  const startTopUp = async () => {
    if (!amountIsValid) return;
    setIsSubmitting(true);
    try {
      const response = await fetch("/api/payments/eps/charge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: amount.trim() }),
      });
      const data: unknown = await response.json();
      if (
        !response.ok ||
        typeof data !== "object" ||
        data === null ||
        !("url" in data) ||
        typeof data.url !== "string"
      ) {
        const message =
          typeof data === "object" && data !== null && "error" in data
            ? String(data.error)
            : t("wallet.checkoutError");
        throw new Error(message);
      }
      window.location.assign(data.url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("wallet.checkoutError"));
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-8">
      <header className="space-y-2">
        <p className="text-sm font-medium text-primary">{t("wallet.eyebrow")}</p>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">
          {t("wallet.title")}
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          {t("wallet.description")}
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8"
        >
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-primary/10 p-3 text-primary">
              <WalletIcon className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">{t("wallet.balance")}</p>
              <p className="text-2xl font-bold text-foreground">
                {isLoading
                  ? t("wallet.loadingBalance")
                  : formatter.format(Number(wallet?.availableBalanceBdt ?? 0))}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("wallet.reservedBalance", {
                  amount: formatter.format(Number(wallet?.reservedBdt ?? 0)),
                })}
              </p>
            </div>
          </div>

          <div className="mt-8 space-y-3">
            <label htmlFor="wallet-topup-amount" className="text-sm font-medium text-foreground">
              {t("wallet.amountLabel")}
            </label>
            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted-foreground">
                  ৳
                </span>
                <Input
                  id="wallet-topup-amount"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  aria-describedby="wallet-topup-help"
                  className="h-12 pl-8 text-base"
                />
              </div>
              <Button
                type="button"
                onClick={startTopUp}
                disabled={!amountIsValid || isSubmitting}
                className="h-12 min-w-40"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {t("wallet.redirecting")}
                  </>
                ) : (
                  t("wallet.topUpButton")
                )}
              </Button>
            </div>
            <p id="wallet-topup-help" className="text-xs text-muted-foreground">
              {t("wallet.minimum")}
            </p>
          </div>

          <div className="mt-6 rounded-xl border border-border bg-muted/30 p-4 text-sm text-muted-foreground">
            {t("wallet.securePayment")}
          </div>
        </motion.section>

        <section className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-foreground">{t("wallet.recentActivity")}</h2>
              <p className="mt-1 text-xs text-muted-foreground">{t("wallet.activityDescription")}</p>
            </div>
            <Button asChild variant="outline" size="sm">
              <a href="/dashboard/payment/history">{t("wallet.viewHistory")}</a>
            </Button>
          </div>

          {isLoading ? (
            <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t("wallet.loadingActivity")}
            </div>
          ) : wallet?.ledgerEntries.length ? (
            <ul className="divide-y divide-border">
              {wallet.ledgerEntries.slice(0, 5).map((entry) => (
                <li key={entry.id} className="flex items-center justify-between gap-4 py-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="rounded-full bg-primary/10 p-2 text-primary">
                      <ArrowDownLeft className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {entry.description || t(`wallet.events.${entry.eventType}`, entry.eventType)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {new Intl.DateTimeFormat(i18n.language, {
                          dateStyle: "medium",
                          timeStyle: "short",
                        }).format(new Date(entry.createdAt))}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 text-sm font-semibold text-foreground">
                    {Number(entry.amountBdt) >= 0 ? "+" : ""}
                    {formatter.format(Number(entry.amountBdt))}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-8 text-sm text-muted-foreground">{t("wallet.emptyActivity")}</p>
          )}
        </section>
      </div>
    </div>
  );
}
