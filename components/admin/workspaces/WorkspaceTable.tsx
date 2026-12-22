"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";
import { Bot, ChevronRight, Building2, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

export interface WorkspaceRow {
  id: string;
  workspaceId: string;
  name: string;
  logoUrl?: string | null;
  createdAt: string;
  owner: {
    userId: string;
    name: string;
    email: string;
    picture?: string | null;
    walletBalanceBdt: number;
  };
  stats: {
    activeChatbots: number;
    totalRequests: number;
    totalTokens: number;
    providerCostUsd: number;
    providerCostBdt: number;
    billedAmountBdt: number;
    markupBdt: number;
    marginPercent: number | null;
  };
}

interface WorkspaceTableProps {
  workspaces: WorkspaceRow[];
  loading?: boolean;
}

export function WorkspaceTable({ workspaces, loading = false }: WorkspaceTableProps) {
  const { t } = useTranslation("admin");

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center rounded-2xl border border-primary/10 bg-card/40 text-sm text-muted-foreground">
        <div className="flex items-center gap-2">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <span>{t("workspaces.table.loading", "Loading workspace Wallet analytics...")}</span>
        </div>
      </div>
    );
  }

  if (!workspaces.length) {
    return (
      <div className="flex h-64 flex-col items-center justify-center rounded-2xl border border-primary/10 bg-card/40 p-8 text-center">
        <Building2 className="h-10 w-10 text-muted-foreground/50" />
        <h3 className="mt-3 text-base font-semibold">{t("workspaces.table.emptyTitle", "No Workspaces Found")}</h3>
        <p className="mt-1 text-xs text-muted-foreground">{t("workspaces.table.emptyDesc", "No matching workspace records match your search criteria.")}</p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-primary/10 bg-card/60 backdrop-blur-xl">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-primary/10 bg-muted/30 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-6 py-4">{t("workspaces.table.cols.workspace", "Workspace & Owner")}</th>
              <th className="px-4 py-4">{t("workspaces.table.cols.wallet", "Wallet balance")}</th>
              <th className="px-4 py-4">{t("workspaces.table.cols.agents", "AI Agents")}</th>
              <th className="px-4 py-4">{t("workspaces.table.cols.providerCost", "Provider cost")}</th>
              <th className="px-4 py-4">{t("workspaces.table.cols.walletBilled", "Wallet billed")}</th>
              <th className="px-6 py-4 text-right">{t("workspaces.table.cols.action", "Action")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {workspaces.map((workspace) => (
              <tr key={workspace.id} className="transition-colors hover:bg-primary/5">
                <td className="px-6 py-4">
                  <div className="flex items-center gap-3">
                    <Avatar className="h-10 w-10 ring-2 ring-primary/15">
                      <AvatarImage src={workspace.logoUrl || workspace.owner.picture || undefined} />
                      <AvatarFallback className="bg-brand-gradient text-xs font-bold text-white">
                        {workspace.name.slice(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <span className="max-w-[180px] truncate font-semibold text-foreground">
                        {workspace.name}
                      </span>
                      <p className="truncate text-xs text-muted-foreground">{workspace.owner.email}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-4">
                  <Badge variant="outline" className="gap-1 border-primary/20 text-xs font-medium">
                    <Wallet className="h-3 w-3" />
                    ৳{workspace.owner.walletBalanceBdt.toLocaleString()}
                  </Badge>
                </td>
                <td className="px-4 py-4">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <Bot className="h-3.5 w-3.5 text-primary" />
                    <span>{workspace.stats.activeChatbots}</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {workspace.stats.totalRequests.toLocaleString()} settled calls
                  </p>
                </td>
                <td className="px-4 py-4">
                  <div className="font-semibold text-foreground">
                    ৳{workspace.stats.providerCostBdt.toLocaleString()}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    ${workspace.stats.providerCostUsd.toLocaleString()} USD
                  </p>
                </td>
                <td className="px-4 py-4">
                  <div className="font-semibold text-foreground">
                    ৳{workspace.stats.billedAmountBdt.toLocaleString()}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {workspace.stats.marginPercent === null
                      ? t("workspaces.table.noSettledUsage", "No settled Wallet usage")
                      : `${workspace.stats.marginPercent}% ${t("workspaces.table.margin", "margin")}`}
                  </p>
                </td>
                <td className="px-6 py-4 text-right">
                  <Button asChild size="sm" variant="outline" className="rounded-xl border-primary/20 hover:border-primary/40">
                    <Link href={`/admin/workspaces/${workspace.workspaceId || workspace.id}`}>
                      <span>{t("workspaces.table.manage", "Manage")}</span>
                      <ChevronRight className="ml-1 h-3.5 w-3.5" />
                    </Link>
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
