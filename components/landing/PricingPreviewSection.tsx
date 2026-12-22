"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import { ArrowRight, Loader2, ShieldCheck, Wallet } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";

interface PaygPreview {
  minimumTopUpBdt: string;
}

function isPaygPreview(value: unknown): value is PaygPreview {
  return (
    typeof value === "object" &&
    value !== null &&
    "minimumTopUpBdt" in value &&
    typeof value.minimumTopUpBdt === "string"
  );
}

export default function PricingPreviewSection() {
  const { t } = useTranslation("home");
  const [pricing, setPricing] = useState<PaygPreview | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/pricing/payg")
      .then(async (response) => {
        if (!response.ok) throw new Error("PAYG pricing request failed.");
        const data: unknown = await response.json();
        if (!isPaygPreview(data)) throw new Error("PAYG pricing response is invalid.");
        if (active) setPricing(data);
      })
      .catch((error: unknown) => console.error("[PAYG_PRICING_PREVIEW]", error))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section id="pricing-preview" className="relative overflow-hidden bg-muted/30 py-20 sm:py-24">
      <div className="relative z-10 mx-auto max-w-6xl px-5 sm:px-8">
        <div className="mx-auto mb-10 max-w-3xl text-center">
          <motion.p
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-medium text-primary"
          >
            <Wallet className="h-3.5 w-3.5" />
            {t("home:pricing.badge")}
          </motion.p>
          <motion.h2
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.08 }}
            className="mt-4 text-3xl font-bold tracking-tight text-foreground sm:text-4xl md:text-5xl"
          >
            {t("home:pricing.title")}
          </motion.h2>
          <motion.p
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.16 }}
            className="mt-4 text-base text-muted-foreground sm:text-lg"
          >
            {t("home:pricing.subtitle")}
          </motion.p>
        </div>

        <div className="mx-auto grid max-w-4xl gap-5 md:grid-cols-2">
          <motion.article
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="rounded-3xl border border-border bg-card p-6 shadow-sm sm:p-8"
          >
            <Wallet className="h-6 w-6 text-primary" />
            <h3 className="mt-4 text-xl font-semibold text-foreground">{t("home:pricing.walletTitle")}</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{t("home:pricing.walletDescription")}</p>
            <p className="mt-5 text-3xl font-bold text-foreground">
              {loading ? (
                <Loader2 className="h-7 w-7 animate-spin text-primary" />
              ) : pricing ? (
                new Intl.NumberFormat(undefined, {
                    style: "currency",
                    currency: "BDT",
                    maximumFractionDigits: 2,
                  }).format(Number(pricing.minimumTopUpBdt))
              ) : (
                "—"
              )}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{t("home:pricing.minimumTopUp")}</p>
          </motion.article>

          <motion.article
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.1 }}
            className="rounded-3xl border border-border bg-card p-6 shadow-sm sm:p-8"
          >
            <ShieldCheck className="h-6 w-6 text-primary" />
            <h3 className="mt-4 text-xl font-semibold text-foreground">{t("home:pricing.transparentTitle")}</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{t("home:pricing.transparentDescription")}</p>
            <div className="mt-5 rounded-2xl border border-primary/15 bg-primary/5 p-4 text-sm font-medium text-primary">
              {t("home:pricing.usageBilling")}
            </div>
          </motion.article>
        </div>

        <div className="mt-8 text-center">
          <Link href="/pricing">
            <Button size="lg" variant="ghost" className="gap-2 rounded-full text-primary hover:text-primary/90">
              {t("home:pricing.viewAll")}
              <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
        </div>
      </div>
    </section>
  );
}
