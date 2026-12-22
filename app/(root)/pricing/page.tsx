"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, ShieldCheck, Wallet } from "lucide-react";
import { useUser } from "@clerk/nextjs";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

interface PaygPricing {
  currency: "BDT";
  minimumTopUpBdt: string;
}

function isPaygPricing(value: unknown): value is PaygPricing {
  return (
    typeof value === "object" &&
    value !== null &&
    "currency" in value &&
    value.currency === "BDT" &&
    "minimumTopUpBdt" in value &&
    typeof value.minimumTopUpBdt === "string"
  );
}

export default function PricingPage() {
  const { t } = useTranslation("pricing");
  const { isSignedIn } = useUser();
  const [pricing, setPricing] = useState<PaygPricing | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/pricing/payg")
      .then(async (response) => {
        const data: unknown = await response.json();
        if (!response.ok) {
          const message =
            typeof data === "object" && data !== null && "error" in data
              ? String(data.error)
              : t("payg.loadError");
          throw new Error(message);
        }
        if (!isPaygPricing(data)) throw new Error(t("payg.loadError"));
        if (active) setPricing(data);
      })
      .catch((error: unknown) => {
        if (active) toast.error(error instanceof Error ? error.message : t("payg.loadError"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t]);

  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          {t("payg.back")}
        </Link>

        <header className="mx-auto mt-10 max-w-3xl text-center">
          <p className="text-sm font-semibold text-primary">{t("payg.eyebrow")}</p>
          <h1 className="mt-3 text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
            {t("payg.title")}
          </h1>
          <p className="mt-4 text-base leading-7 text-muted-foreground sm:text-lg">
            {t("payg.description")}
          </p>
        </header>

        <section className="mx-auto mt-10 grid max-w-4xl gap-5 md:grid-cols-2">
          <article className="rounded-3xl border border-border bg-card p-6 shadow-sm sm:p-8">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Wallet className="h-6 w-6" />
            </div>
            <h2 className="mt-5 text-xl font-semibold text-foreground">{t("payg.walletTitle")}</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{t("payg.walletDescription")}</p>
            <p className="mt-6 text-3xl font-bold text-foreground">
              {loading ? (
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
              ) : pricing ? (
                new Intl.NumberFormat(undefined, {
                  style: "currency",
                  currency: "BDT",
                  minimumFractionDigits: 0,
                  maximumFractionDigits: 2,
                }).format(Number(pricing.minimumTopUpBdt))
              ) : (
                "—"
              )}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{t("payg.minimumTopUp")}</p>
          </article>

          <article className="rounded-3xl border border-border bg-card p-6 shadow-sm sm:p-8">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <h2 className="mt-5 text-xl font-semibold text-foreground">{t("payg.usageTitle")}</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{t("payg.usageDescription")}</p>
            {!pricing && !loading && (
              <p className="mt-6 text-sm text-muted-foreground">{t("payg.pricingUnavailable")}</p>
            )}
          </article>
        </section>

        <div className="mx-auto mt-8 flex max-w-4xl flex-col items-center gap-3 text-center">
          <Button asChild size="lg" className="w-full sm:w-auto">
            <Link href={isSignedIn ? "/dashboard/payment" : "/get-started"}>
              {isSignedIn ? t("payg.topUpCta") : t("payg.startCta")}
            </Link>
          </Button>
          <p className="max-w-2xl text-xs leading-5 text-muted-foreground">{t("payg.disclaimer")}</p>
        </div>
      </div>
    </main>
  );
}
