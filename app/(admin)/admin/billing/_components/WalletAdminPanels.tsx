"use client";

import { useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

interface WalletAccount {
  id: string;
  userId: string | null;
  status: string;
  availableBalanceBdt: string;
  reservedBdt: string;
  updatedAt: string;
  merchant: { userId: string; name: string | null; email: string | null } | null;
}

interface WalletLedgerEntry {
  id: string;
  eventType: string;
  amountBdt: string;
  availableBalanceAfterBdt: string;
  reservedBalanceAfterBdt: string;
  referenceType: string | null;
  referenceId: string | null;
  description: string | null;
  actorUserId: string | null;
  createdAt: string;
  merchant: { userId: string; name: string | null; email: string | null } | null;
  usage: { provider: string; modelId: string; costSource: string; status: string } | null;
}

function getErrorMessage(data: unknown, fallback: string): string {
  return typeof data === "object" && data !== null && "error" in data
    ? String(data.error)
    : fallback;
}

function isWalletAccounts(value: unknown): value is { accounts: WalletAccount[]; total: number } {
  return (
    typeof value === "object" &&
    value !== null &&
    "accounts" in value &&
    Array.isArray(value.accounts) &&
    "total" in value &&
    typeof value.total === "number"
  );
}

function isWalletLedger(value: unknown): value is { entries: WalletLedgerEntry[]; total: number } {
  return (
    typeof value === "object" &&
    value !== null &&
    "entries" in value &&
    Array.isArray(value.entries) &&
    "total" in value &&
    typeof value.total === "number"
  );
}

function formatBdt(value: string, language: string): string {
  return new Intl.NumberFormat(language, {
    style: "currency",
    currency: "BDT",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value));
}

function WalletAccountCard({
  account,
  onUpdated,
}: {
  account: WalletAccount;
  onUpdated: () => void;
}) {
  const { t, i18n } = useTranslation("admin");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const act = async (action: "adjust" | "suspend" | "activate") => {
    setBusy(true);
    try {
      const response = await fetch("/api/admin/wallet/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          userId: account.userId,
          reason: reason.trim(),
          idempotencyKey: crypto.randomUUID(),
          ...(action === "adjust" ? { amountBdt: amount.trim() } : {}),
        }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(getErrorMessage(data, t("walletBilling.actionFailed")));
      toast.success(t("walletBilling.actionSuccess"));
      setAmount("");
      setReason("");
      onUpdated();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("walletBilling.actionFailed"));
    } finally {
      setBusy(false);
    }
  };

  const reasonValid = reason.trim().length >= 10;
  const amountValid = /^-?\d+(?:\.\d{1,8})?$/.test(amount.trim()) && !/^(-?0+(?:\.0+)?)$/.test(amount.trim());
  const statusAction = account.status === "active" ? "suspend" : "activate";

  return (
    <article className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium text-foreground">
              {account.merchant?.name || account.merchant?.email || account.userId}
            </h3>
            <Badge variant={account.status === "active" ? "outline" : "destructive"}>
              {t(`walletBilling.status.${account.status}`, account.status)}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">{account.merchant?.email || account.userId}</p>
        </div>
        <div className="text-sm sm:text-right">
          <p>{t("walletBilling.accountAvailable", { amount: formatBdt(account.availableBalanceBdt, i18n.language) })}</p>
          <p className="text-muted-foreground">
            {t("walletBilling.accountReserved", { amount: formatBdt(account.reservedBdt, i18n.language) })}
          </p>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          inputMode="decimal"
          placeholder={t("walletBilling.adjustmentAmount")}
          aria-label={t("walletBilling.adjustmentAmount")}
          disabled={busy}
        />
        <Textarea
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder={t("walletBilling.adjustmentReason")}
          aria-label={t("walletBilling.adjustmentReason")}
          className="min-h-10"
          disabled={busy}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={busy || !account.userId || !amountValid || !reasonValid}
          onClick={() => void act("adjust")}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : t("walletBilling.applyAdjustment")}
        </Button>
        <Button
          size="sm"
          variant={statusAction === "suspend" ? "destructive" : "default"}
          disabled={busy || !reasonValid || !account.userId}
          onClick={() => void act(statusAction)}
        >
          {busy
            ? <Loader2 className="h-4 w-4 animate-spin" />
            : t(statusAction === "suspend" ? "walletBilling.suspend" : "walletBilling.activate")}
        </Button>
      </div>
    </article>
  );
}

export function WalletAccountsPanel({
  refreshKey,
  onUpdated,
}: {
  refreshKey: number;
  onUpdated: () => void;
}) {
  const { t } = useTranslation("admin");
  const [search, setSearch] = useState("");
  const [accounts, setAccounts] = useState<WalletAccount[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ limit: "50" });
    if (search.trim()) params.set("search", search.trim());
    fetch(`/api/admin/wallet/accounts?${params.toString()}`)
      .then(async (response) => {
        const data: unknown = await response.json();
        if (!response.ok) throw new Error(getErrorMessage(data, t("walletBilling.loadError")));
        if (!isWalletAccounts(data)) throw new Error(t("walletBilling.loadError"));
        if (active) {
          setAccounts(data.accounts);
          setTotal(data.total);
        }
      })
      .catch((error: unknown) => {
        if (active) toast.error(error instanceof Error ? error.message : t("walletBilling.loadError"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshKey, search, t]);

  return (
    <section className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h2 className="font-semibold text-foreground">
            {t("walletBilling.accounts", { count: total })}
          </h2>
          <p className="text-sm text-muted-foreground">{t("walletBilling.adjustmentDescription")}</p>
        </div>
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t("walletBilling.searchMerchant")}
            aria-label={t("walletBilling.searchMerchant")}
            className="pl-9"
          />
        </div>
      </div>
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t("walletBilling.loading")}
        </div>
      ) : accounts.length ? (
        accounts.map((account) => (
          <WalletAccountCard
            key={account.id}
            account={account}
            onUpdated={onUpdated}
          />
        ))
      ) : (
        <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
          {t("walletBilling.noAccounts")}
        </p>
      )}
    </section>
  );
}

export function WalletLedgerPanel({ refreshKey }: { refreshKey: number }) {
  const { t, i18n } = useTranslation("admin");
  const [entries, setEntries] = useState<WalletLedgerEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/wallet/ledger?limit=50")
      .then(async (response) => {
        const data: unknown = await response.json();
        if (!response.ok) throw new Error(getErrorMessage(data, t("walletBilling.loadError")));
        if (!isWalletLedger(data)) throw new Error(t("walletBilling.loadError"));
        if (active) setEntries(data.entries);
      })
      .catch((error: unknown) => {
        if (active) toast.error(error instanceof Error ? error.message : t("walletBilling.loadError"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshKey, t]);

  return (
    <section className="space-y-4">
      <div>
        <h2 className="font-semibold text-foreground">{t("walletBilling.ledgerTitle")}</h2>
        <p className="text-sm text-muted-foreground">{t("walletBilling.ledgerDescription")}</p>
      </div>
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t("walletBilling.loading")}
        </div>
      ) : entries.length ? (
        <div className="space-y-2">
          {entries.map((entry) => (
            <article key={entry.id} className="grid gap-2 rounded-xl border border-border bg-card p-4 text-sm sm:grid-cols-4">
              <div>
                <p className="font-medium text-foreground">{entry.eventType}</p>
                <p className="text-xs text-muted-foreground">
                  {entry.merchant?.name || entry.merchant?.email || entry.merchant?.userId}
                </p>
              </div>
              <div>
                <p className="text-foreground">{formatBdt(entry.amountBdt, i18n.language)}</p>
                <p className="text-xs text-muted-foreground">
                  {entry.usage ? `${entry.usage.provider}/${entry.usage.modelId} · ${entry.usage.costSource}` : entry.description}
                </p>
              </div>
              <div className="text-xs text-muted-foreground">
                <p>{t("walletBilling.availableAfter", { amount: formatBdt(entry.availableBalanceAfterBdt, i18n.language) })}</p>
                <p>{t("walletBilling.reservedAfter", { amount: formatBdt(entry.reservedBalanceAfterBdt, i18n.language) })}</p>
              </div>
              <p className="text-xs text-muted-foreground sm:text-right">
                {new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" })
                  .format(new Date(entry.createdAt))}
              </p>
            </article>
          ))}
        </div>
      ) : (
        <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
          {t("walletBilling.empty")}
        </p>
      )}
    </section>
  );
}
