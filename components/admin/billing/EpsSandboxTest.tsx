"use client";

import { useEffect, useRef, useState } from "react";
import { FlaskConical, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

interface EpsSandboxTestProps {
  result: string | null;
}

export function EpsSandboxTest({ result }: EpsSandboxTestProps) {
  const { t } = useTranslation("admin");
  const [loading, setLoading] = useState(false);
  const lastResult = useRef<string | null>(null);

  useEffect(() => {
    if (!result || lastResult.current === result) return;
    lastResult.current = result;

    if (result === "complete") {
      toast.success(t("billing.epsTest.results.complete"));
    } else if (result === "failed" || result === "cancelled") {
      toast.error(t(`billing.epsTest.results.${result}`));
    } else if (result === "pending") {
      toast.info(t("billing.epsTest.results.pending"));
    } else if (result === "not_configured") {
      toast.error(t("billing.epsTest.results.notConfigured"));
    } else if (result === "amount_mismatch") {
      toast.error(t("billing.epsTest.results.amountMismatch"));
    } else {
      toast.error(t("billing.epsTest.results.error"));
    }
  }, [result, t]);

  const startTest = async () => {
    setLoading(true);
    try {
      const response = await fetch(
        "/api/admin/billing/eps/sandbox-checkout",
        { method: "POST" }
      );
      const data = await response.json();
      if (!response.ok) {
        throw new Error(
          data.code === "EPS_SANDBOX_NOT_CONFIGURED"
            ? t("billing.epsTest.results.notConfigured")
            : data.error || t("billing.epsTest.results.error")
        );
      }
      if (typeof data.url !== "string") {
        throw new Error(t("billing.epsTest.results.error"));
      }
      window.location.assign(data.url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("billing.epsTest.results.error"));
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        className="rounded-xl gap-1.5"
        onClick={startTest}
        disabled={loading}
      >
        {loading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <FlaskConical className="h-3.5 w-3.5" />
        )}
        {loading
          ? t("billing.epsTest.starting")
          : t("billing.epsTest.trigger")}
      </Button>
      <span className="max-w-[240px] text-xs text-muted-foreground">
        {t("billing.epsTest.description")}
      </span>
    </div>
  );
}
