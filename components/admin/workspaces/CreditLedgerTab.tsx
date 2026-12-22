"use client";

import { useTranslation } from "react-i18next";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export interface CreditTransactionItem {
  id: string;
  action_type: string;
  model_tier?: string | null;
  credits_spent: number;
  createdAt: string;
}

export function CreditLedgerTab({ creditTransactions }: { creditTransactions: CreditTransactionItem[] }) {
  const { t, i18n } = useTranslation("admin");
  const dateFormatter = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <Card className="border-primary/10 bg-card/60 backdrop-blur-xl">
      <CardHeader>
        <CardTitle>{t("workspaces.ledger.historyTitle", "Legacy credit history")}</CardTitle>
        <CardDescription>
          {t("workspaces.ledger.historyDescription", "Read-only historical records. Credits are no longer used for AI billing.")}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {creditTransactions.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {t("workspaces.ledger.noHistory", "No legacy credit transactions found.")}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-3 pr-4">{t("workspaces.ledger.date", "Date")}</th>
                  <th className="py-3 pr-4">{t("workspaces.ledger.action", "Action")}</th>
                  <th className="py-3 pr-4">{t("workspaces.ledger.model", "Model tier")}</th>
                  <th className="py-3 text-right">{t("workspaces.ledger.amount", "Historical credits")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {creditTransactions.map((transaction) => (
                  <tr key={transaction.id}>
                    <td className="py-3 pr-4 text-muted-foreground">
                      {dateFormatter.format(new Date(transaction.createdAt))}
                    </td>
                    <td className="py-3 pr-4 font-medium text-foreground">{transaction.action_type}</td>
                    <td className="py-3 pr-4 text-muted-foreground">{transaction.model_tier ?? "—"}</td>
                    <td className="py-3 text-right tabular-nums text-foreground">
                      {transaction.credits_spent.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
