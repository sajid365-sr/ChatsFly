"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, Loader2, ReceiptText, Wallet as WalletIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { WalletRefundRequestDialog } from "../_components/WalletRefundRequestDialog";

interface WalletLedgerEntry {
  id: string;
  eventType: string;
  amountBdt: string;
  availableBalanceAfterBdt: string;
  description: string | null;
  referenceType: string | null;
  referenceId: string | null;
  createdAt: string;
}

interface WalletHistoryResponse {
  availableBalanceBdt: string;
  total: number;
  ledgerEntries: WalletLedgerEntry[];
}

interface WalletRefundLot {
  fundingLotId: string;
  transactionReference: string | null;
  fundedBdt: string;
  refundableBdt: string;
  requests: Array<{
    id: string;
    amountRequestedBdt: string;
    amountApprovedBdt: string | null;
    status: string;
    reason: string;
    requestedAt: string;
  }>;
}

const PAGE_SIZE = 20;

export default function WalletHistoryPage() {
  const { t, i18n } = useTranslation("payment");
  const [history, setHistory] = useState<WalletHistoryResponse | null>(null);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const [refundLots, setRefundLots] = useState<WalletRefundLot[]>([]);
  const [selectedRefundLot, setSelectedRefundLot] = useState<WalletRefundLot | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const money = useMemo(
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
    Promise.all([
      fetch(`/api/wallet?limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}`),
      fetch("/api/wallet/refunds"),
    ])
      .then(async ([historyResponse, refundResponse]) => {
        const [historyData, refundData]: [unknown, unknown] = await Promise.all([
          historyResponse.json(),
          refundResponse.json(),
        ]);
        if (!historyResponse.ok || !refundResponse.ok) {
          const errorData = !historyResponse.ok ? historyData : refundData;
          const message =
            typeof errorData === "object" && errorData !== null && "error" in errorData
              ? String(errorData.error)
              : t("history.loadError");
          throw new Error(message);
        }
        if (active) {
          setHistory(historyData as WalletHistoryResponse);
          setRefundLots(
            typeof refundData === "object" &&
              refundData !== null &&
              "fundingLots" in refundData &&
              Array.isArray(refundData.fundingLots)
              ? (refundData.fundingLots as WalletRefundLot[])
              : []
          );
        }
      })
      .catch((error: unknown) => {
        if (active) {
          toast.error(error instanceof Error ? error.message : t("history.genericError"));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page, refreshKey, t]);

  const downloadReceipt = async (entry: WalletLedgerEntry) => {
    if (!entry.referenceId) return;
    setReceiptId(entry.id);
    try {
      const response = await fetch(`/api/payments/invoice/${entry.referenceId}`);
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || t("history.receiptError"));
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `chatsfly-wallet-receipt-${entry.referenceId.slice(-8)}.pdf`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("history.receiptError"));
    } finally {
      setReceiptId(null);
    }
  };

  const pageCount = Math.ceil((history?.total ?? 0) / PAGE_SIZE);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-8">
      <header className="space-y-2">
        <p className="text-sm font-medium text-primary">{t("wallet.eyebrow")}</p>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">
          {t("history.walletTitle")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("history.walletDescription")}</p>
      </header>

      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-7">
        <div className="mb-6 flex items-center gap-3">
          <div className="rounded-xl bg-primary/10 p-3 text-primary">
            <WalletIcon className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm text-muted-foreground">{t("wallet.balance")}</p>
            <p className="text-2xl font-bold text-foreground">
              {loading
                ? t("wallet.loadingBalance")
                : money.format(Number(history?.availableBalanceBdt ?? 0))}
            </p>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("history.loading")}
          </div>
        ) : history?.ledgerEntries.length ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-3 font-medium">{t("history.date")}</th>
                    <th className="px-3 py-3 font-medium">{t("history.activity")}</th>
                    <th className="px-3 py-3 text-right font-medium">{t("history.amount")}</th>
                    <th className="px-3 py-3 text-right font-medium">{t("history.balanceAfter")}</th>
                    <th className="px-3 py-3 text-right font-medium">{t("history.receipt")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {history.ledgerEntries.map((entry) => {
                    const isTopUp =
                      entry.eventType === "topup" &&
                      entry.referenceType === "payment_transaction" &&
                      !!entry.referenceId;
                    const amount = Number(entry.amountBdt);
                    return (
                      <tr key={entry.id} className="transition-colors hover:bg-muted/30">
                        <td className="whitespace-nowrap px-3 py-4 text-muted-foreground">
                          {new Intl.DateTimeFormat(i18n.language, {
                            dateStyle: "medium",
                            timeStyle: "short",
                          }).format(new Date(entry.createdAt))}
                        </td>
                        <td className="px-3 py-4 font-medium text-foreground">
                          {entry.description ||
                            t(`wallet.events.${entry.eventType}`, entry.eventType)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-4 text-right font-semibold text-foreground">
                          {amount >= 0 ? "+" : ""}
                          {money.format(amount)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-4 text-right text-muted-foreground">
                          {money.format(Number(entry.availableBalanceAfterBdt))}
                        </td>
                        <td className="px-3 py-4 text-right">
                          {isTopUp ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={t("history.downloadReceipt")}
                              disabled={receiptId === entry.id}
                              onClick={() => void downloadReceipt(entry)}
                            >
                              {receiptId === entry.id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <>
                                  <Download className="mr-2 h-4 w-4" />
                                  {t("history.downloadReceipt")}
                                </>
                              )}
                            </Button>
                          ) : (
                            <ReceiptText className="ml-auto h-4 w-4 text-muted-foreground" />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-border pt-4 text-sm">
              <p className="text-muted-foreground">
                {t("history.showingResults", {
                  from: page * PAGE_SIZE + 1,
                  to: Math.min((page + 1) * PAGE_SIZE, history.total),
                  count: history.total,
                })}
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page === 0}
                  onClick={() => {
                    setLoading(true);
                    setPage((current) => Math.max(0, current - 1));
                  }}
                >
                  {t("history.previous")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page + 1 >= pageCount}
                  onClick={() => {
                    setLoading(true);
                    setPage((current) => Math.min(pageCount - 1, current + 1));
                  }}
                >
                  {t("history.next")}
                </Button>
              </div>
            </div>
          </>
        ) : (
          <p className="py-16 text-center text-sm text-muted-foreground">
            {t("history.noWalletActivity")}
          </p>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-7">
        <div className="mb-5">
          <h2 className="font-semibold text-foreground">{t("walletRefund.sectionTitle")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("walletRefund.sectionDescription")}
          </p>
        </div>
        {refundLots.length ? (
          <ul className="divide-y divide-border">
            {refundLots.map((lot) => {
              const activeRequest = lot.requests.some((request) =>
                ["requested", "approved", "processing"].includes(request.status)
              );
              const refundable = Number(lot.refundableBdt);
              return (
                <li
                  key={lot.fundingLotId}
                  className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-foreground">
                      {t("walletRefund.deposit", { reference: lot.transactionReference || "—" })}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t("walletRefund.refundable", { amount: money.format(refundable) })}
                    </p>
                    {lot.requests.slice(0, 1).map((request) => (
                      <p key={request.id} className="text-xs text-muted-foreground">
                        {t("walletRefund.requestStatus", {
                          status: t(`walletRefund.status.${request.status}`, request.status),
                          amount: money.format(Number(request.amountRequestedBdt)),
                        })}
                      </p>
                    ))}
                  </div>
                  {refundable > 0 && !activeRequest && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setSelectedRefundLot(lot)}
                    >
                      {t("walletRefund.requestButton")}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="py-6 text-sm text-muted-foreground">
            {t("walletRefund.noEligibleTopUps")}
          </p>
        )}
      </section>

      {selectedRefundLot && (
        <WalletRefundRequestDialog
          key={selectedRefundLot.fundingLotId}
          open={!!selectedRefundLot}
          fundingLotId={selectedRefundLot.fundingLotId}
          refundableBdt={selectedRefundLot.refundableBdt}
          onOpenChange={(open) => {
            if (!open) setSelectedRefundLot(null);
          }}
          onSuccess={() => setRefreshKey((current) => current + 1)}
        />
      )}
    </div>
  );
}
