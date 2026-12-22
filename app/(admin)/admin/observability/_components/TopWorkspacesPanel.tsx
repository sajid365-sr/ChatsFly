"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ObservabilityReport } from "@/lib/domain/observability";

/**
 * Shows AI provider cost separately from amounts recorded by settled Wallet
 * usage. Historical calls without a Wallet settlement are not presented as
 * billed revenue.
 */
export function TopWorkspacesPanel({ report }: { report: ObservabilityReport }) {
  const { t } = useTranslation("observability");

  return (
    <Card className="border-border bg-card/60 backdrop-blur-xl">
      <CardHeader>
        <CardTitle className="text-base font-semibold">
          {t("topWorkspaces.title", "Top Workspaces by Cost")}
        </CardTitle>
        <CardDescription>
          {t(
            "topWorkspaces.description",
            "Top {{total}} by AI provider cost, with Wallet charges shown only for settled usage.",
            { total: report.topWorkspaces.length },
          )}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {report.topWorkspaces.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {t("topWorkspaces.empty", "No workspace spend was logged in this window.")}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="py-3 pr-4 font-semibold">
                    {t("topWorkspaces.colWorkspace", "Workspace")}
                  </th>
                  <th className="py-3 pr-4 text-right font-semibold">
                    {t("topWorkspaces.colCalls", "AI Calls")}
                  </th>
                  <th className="py-3 pr-4 text-right font-semibold">
                    {t("topWorkspaces.colCost", "Provider Cost")}
                  </th>
                  <th className="py-3 pr-4 text-right font-semibold">
                    {t("topWorkspaces.colBilled", "Wallet Billed")}
                  </th>
                  <th className="py-3 pr-4 text-right font-semibold">
                    {t("topWorkspaces.colMarkup", "Markup")}
                  </th>
                  <th className="py-3 font-semibold" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {report.topWorkspaces.map((row) => {
                  // Calls the pipeline could not attribute to a workspace keep a
                  // row of their own — see the note above — and have nothing to
                  // link to.
                  const key = row.workspaceId ?? "__unattributed__";

                  return (
                    <tr key={key} className="transition-colors hover:bg-muted/30">
                      <td className="py-3 pr-4 align-middle">
                        <div className="flex items-center gap-2">
                          {row.workspaceId ? (
                            <Link
                              href={`/admin/workspaces/${row.workspaceId}`}
                              className="font-medium text-foreground underline-offset-2 hover:text-primary hover:underline"
                            >
                              {row.name}
                            </Link>
                          ) : (
                            <span className="font-medium text-muted-foreground">{row.name}</span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {row.ownerEmail
                            ? row.ownerEmail
                            : t("topWorkspaces.unattributed", "No workspace id on these calls")}
                        </p>
                      </td>

                      <td className="py-3 pr-4 text-right align-middle tabular-nums text-muted-foreground">
                        {row.calls.toLocaleString()}
                      </td>

                      <td className="py-3 pr-4 text-right align-middle font-medium tabular-nums text-foreground">
                        ৳{row.costBdt.toLocaleString()}
                      </td>

                      <td className="py-3 pr-4 text-right align-middle tabular-nums text-foreground">
                        <div>
                          {row.walletBilledAmountBdt !== null
                            ? `৳${row.walletBilledAmountBdt.toLocaleString()}`
                            : "—"}
                        </div>
                        {row.walletCalls > 0 && (
                          <div className="text-[10px] text-muted-foreground">
                            {t("topWorkspaces.settledCalls", "{{total}} settled Wallet calls", {
                              total: row.walletCalls.toLocaleString(),
                            })}
                          </div>
                        )}
                      </td>

                      <td className="py-3 pr-4 text-right align-middle tabular-nums text-foreground">
                        {row.walletMarkupBdt !== null && row.walletMarginPercent !== null
                          ? `৳${row.walletMarkupBdt.toLocaleString()} · ${row.walletMarginPercent}%`
                          : "—"}
                      </td>

                      <td className="py-3 text-right align-middle">
                        {row.workspaceId && (
                          <Link
                            href={`/admin/workspaces/${row.workspaceId}`}
                            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                          >
                            {t("topWorkspaces.open", "Open")}
                            <ChevronRight className="h-3.5 w-3.5" />
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
