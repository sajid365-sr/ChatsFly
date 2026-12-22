"use client";

import Link from "next/link";
import { ArrowUpRight, Wallet } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type WorkspaceDetailData } from "./WorkspaceOverviewTab";

export function BillingAndPlanTab({ data }: { data: WorkspaceDetailData }) {
  const { t } = useTranslation("admin");

  return (
    <Card className="border-primary/10 bg-card/60 backdrop-blur-xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base font-semibold">
          <Wallet className="h-4 w-4 text-primary" />
          {t("walletBilling.title", "Wallet Billing")}
        </CardTitle>
        <CardDescription>
          {t("walletBilling.description", "Manage Wallet pricing, balances, usage reviews, and refunds.")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {t(
            "workspaces.billing.retiredPlanNotice",
            "Subscription plans and AI credits are retired. Legacy records remain available in the read-only history tab.",
          )}
        </p>
        <p className="text-xs text-muted-foreground">
          {t("workspaces.billing.walletOwner", "Wallet owner")}: {data.owner.name} ({data.owner.email})
        </p>
        <Button asChild>
          <Link href="/admin/billing">
            {t("walletBilling.title", "Wallet Billing")}
            <ArrowUpRight className="ml-2 h-4 w-4" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
