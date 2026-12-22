"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Loader2, RefreshCw, ShieldAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { WalletAccountsPanel, WalletLedgerPanel } from "./_components/WalletAdminPanels";

interface WalletRefundRequest {
  id: string;
  status: string;
  reason: string;
  adminNote: string | null;
  failureReason: string | null;
  amountRequestedBdt: string;
  amountApprovedBdt: string | null;
  executionMode: string | null;
  externalReference: string | null;
  requestedAt: string;
  completedAt: string | null;
  requester: { userId: string; name: string; email: string } | null;
  fundingLot: { fundedBdt: string; spentBdt: string; refundedBdt: string };
  payment: { sessionId: string; gateway: string; completedAt: string | null } | null;
}

interface UsageReview {
  id: string;
  status: string;
  costSource: string;
  provider: string;
  modelId: string;
  generationId: string | null;
  reservationId: string;
  providerCostUsd: string;
  billedAmountBdt: string;
  reviewedByUserId: string | null;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  merchant: { userId: string; name: string | null; email: string | null } | null;
}

interface WalletEconomics {
  walletLiabilityBdt: string;
  availableBalanceBdt: string;
  reservedBalanceBdt: string;
  providerCostBdt: string;
  merchantUsageBilledBdt: string;
  grossMarkupBdt: string;
  fundedBdt: string;
  refundedBdt: string;
  refundReservedBdt: string;
  netAdminAdjustmentsBdt: string;
  estimatedUsageSettlements: number;
  usageByCostSource: Array<{
    costSource: string;
    settlementCount: number;
    providerCostBdt: string;
    grossMarkupBdt: string;
    billedAmountBdt: string;
  }>;
  reviewRequired: UsageReview[];
}

interface WalletPricingRevision {
  id: string;
  fxRateBdtPerUsd: string;
  markupPercent: string;
  effectiveAt: string;
  changedByUserId: string | null;
  changeReason: string | null;
  createdAt: string;
}

interface WalletPricing {
  current: {
    fxRateBdtPerUsd: string;
    markupPercent: string;
    effectiveAt: string | null;
  };
  revisions: WalletPricingRevision[];
}

function getErrorMessage(data: unknown, fallback: string): string {
  return typeof data === "object" && data !== null && "error" in data
    ? String(data.error)
    : fallback;
}

function formatBdt(value: string, language: string): string {
  return new Intl.NumberFormat(language, {
    style: "currency",
    currency: "BDT",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value));
}

function UsageReviewCard({
  review,
  language,
  onUpdated,
}: {
  review: UsageReview;
  language: string;
  onUpdated: () => void;
}) {
  const { t } = useTranslation("admin");
  const [providerCostUsd, setProviderCostUsd] = useState(review.providerCostUsd);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const act = async (action: "reconcile" | "release") => {
    setBusy(true);
    try {
      const response = await fetch("/api/admin/wallet/economics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          settlementId: review.id,
          reason: reason.trim(),
          ...(action === "reconcile" ? { providerCostUsd: providerCostUsd.trim() } : {}),
        }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(getErrorMessage(data, t("walletBilling.actionFailed")));
      if (
        action === "reconcile" &&
        typeof data === "object" &&
        data !== null &&
        "status" in data &&
        data.status === "review_required"
      ) {
        toast.warning(t("walletBilling.reviewStillRequired"));
      } else {
        toast.success(t("walletBilling.actionSuccess"));
      }
      onUpdated();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("walletBilling.actionFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="space-y-4 rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div className="space-y-1">
          <h3 className="font-semibold text-foreground">
            {review.merchant?.name || review.merchant?.email || t("walletBilling.unknownMerchant")}
          </h3>
          <p className="text-sm text-muted-foreground">
            {review.provider} / {review.modelId}
          </p>
          <p className="text-xs text-muted-foreground">
            {new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" })
              .format(new Date(review.createdAt))}
          </p>
        </div>
        <div className="text-sm sm:text-right">
          <p>{t("walletBilling.reserved", { amount: formatBdt(review.billedAmountBdt, language) })}</p>
          <p className="text-muted-foreground">
            {t("walletBilling.reportedCost", { amount: `$${review.providerCostUsd}` })}
          </p>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          value={providerCostUsd}
          onChange={(event) => setProviderCostUsd(event.target.value)}
          inputMode="decimal"
          placeholder={t("walletBilling.providerCostUsd")}
          aria-label={t("walletBilling.providerCostUsd")}
          disabled={busy}
        />
        <Textarea
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder={t("walletBilling.reviewReason")}
          aria-label={t("walletBilling.reviewReason")}
          className="min-h-10"
          disabled={busy}
        />
      </div>
      {review.reviewNote && (
        <p className="text-xs text-muted-foreground">
          {t("walletBilling.lastReview", {
            note: review.reviewNote,
            date: review.reviewedAt
              ? new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" })
                  .format(new Date(review.reviewedAt))
              : "",
          })}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={busy || !providerCostUsd.trim() || reason.trim().length < 10}
          onClick={() => void act("reconcile")}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : t("walletBilling.reconcile")}
        </Button>
        <Button
          size="sm"
          variant="destructive"
          disabled={busy || reason.trim().length < 10}
          onClick={() => void act("release")}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : t("walletBilling.releaseUnbillable")}
        </Button>
      </div>
    </article>
  );
}

function PricingPanel({
  pricing,
  onUpdated,
}: {
  pricing: WalletPricing;
  onUpdated: () => void;
}) {
  const { t } = useTranslation("admin");
  const [fxRate, setFxRate] = useState(pricing.current.fxRateBdtPerUsd);
  const [markup, setMarkup] = useState(pricing.current.markupPercent);
  const [effectiveAt, setEffectiveAt] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await fetch("/api/admin/wallet/pricing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fxRateBdtPerUsd: fxRate.trim(),
          markupPercent: markup.trim(),
          ...(effectiveAt ? { effectiveAt: new Date(effectiveAt).toISOString() } : {}),
          reason: reason.trim(),
        }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(getErrorMessage(data, t("walletBilling.actionFailed")));
      toast.success(t("walletBilling.pricingSaved"));
      setReason("");
      setEffectiveAt("");
      onUpdated();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("walletBilling.actionFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-5">
      <div>
        <h2 className="font-semibold text-foreground">{t("walletBilling.pricingTitle")}</h2>
        <p className="text-sm text-muted-foreground">{t("walletBilling.pricingDescription")}</p>
      </div>
      <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={(event) => void save(event)}>
        <Input
          value={fxRate}
          onChange={(event) => setFxRate(event.target.value)}
          inputMode="decimal"
          placeholder={t("walletBilling.fxRate")}
          aria-label={t("walletBilling.fxRate")}
          required
        />
        <Input
          value={markup}
          onChange={(event) => setMarkup(event.target.value)}
          inputMode="decimal"
          placeholder={t("walletBilling.markup")}
          aria-label={t("walletBilling.markup")}
          required
        />
        <Input
          type="datetime-local"
          value={effectiveAt}
          onChange={(event) => setEffectiveAt(event.target.value)}
          aria-label={t("walletBilling.effectiveAt")}
        />
        <Input
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder={t("walletBilling.pricingReason")}
          aria-label={t("walletBilling.pricingReason")}
          minLength={10}
          required
        />
        <Button
          type="submit"
          className="sm:col-span-2 lg:col-span-4"
          disabled={busy || !fxRate.trim() || !markup.trim() || reason.trim().length < 10}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : t("walletBilling.savePricing")}
        </Button>
      </form>
      {pricing && pricing.revisions.length > 0 && (
        <div className="space-y-2 border-t border-border pt-4">
          <h3 className="text-sm font-medium text-foreground">{t("walletBilling.pricingHistory")}</h3>
          {pricing.revisions.slice(0, 5).map((revision) => (
            <div key={revision.id} className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
              <span>
                {t("walletBilling.pricingRevision", {
                  rate: revision.fxRateBdtPerUsd,
                  markup: revision.markupPercent,
                  effectiveAt: new Date(revision.effectiveAt).toLocaleString(),
                })}
              </span>
              <span>{revision.changeReason}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function RefundReviewCard({
  request,
  onUpdated,
}: {
  request: WalletRefundRequest;
  onUpdated: () => void;
}) {
  const { t, i18n } = useTranslation("admin");
  const [adminNote, setAdminNote] = useState("");
  const [externalReference, setExternalReference] = useState("");
  const [evidence, setEvidence] = useState("");
  const [busy, setBusy] = useState(false);

  const amount = new Intl.NumberFormat(i18n.language, {
    style: "currency",
    currency: "BDT",
    minimumFractionDigits: 2,
  });

  const act = async (
    action: "approve" | "reject" | "processing" | "complete" | "fail"
  ) => {
    setBusy(true);
    try {
      const response = await fetch("/api/admin/wallet/refunds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: request.id,
          action,
          ...(adminNote.trim() ? { adminNote: adminNote.trim() } : {}),
          ...(action === "complete"
            ? {
                externalReference: externalReference.trim(),
                evidence: evidence.trim(),
              }
            : {}),
        }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof data === "object" && data !== null && "error" in data
            ? String(data.error)
            : t("walletBilling.actionFailed");
        throw new Error(message);
      }
      toast.success(t("walletBilling.actionSuccess"));
      setAdminNote("");
      onUpdated();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("walletBilling.actionFailed"));
    } finally {
      setBusy(false);
    }
  };

  const actionButton = (
    action: "approve" | "reject" | "processing" | "complete" | "fail",
    label: string,
    variant: "default" | "outline" | "destructive" = "outline"
  ) => (
    <Button
      size="sm"
      variant={variant}
      disabled={busy}
      onClick={() => void act(action)}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : label}
    </Button>
  );

  return (
    <article className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold text-foreground">
              {request.requester?.name || request.requester?.email || t("walletBilling.unknownMerchant")}
            </h2>
            <Badge variant="outline">{t(`walletBilling.status.${request.status}`, request.status)}</Badge>
          </div>
          <p className="text-xs text-muted-foreground">{request.requester?.email}</p>
          <p className="text-xs text-muted-foreground">
            {t("walletBilling.requestedAt", {
              date: new Intl.DateTimeFormat(i18n.language, {
                dateStyle: "medium",
                timeStyle: "short",
              }).format(new Date(request.requestedAt)),
            })}
          </p>
        </div>
        <div className="text-left sm:text-right">
          <p className="text-xl font-bold text-foreground">
            {amount.format(Number(request.amountApprovedBdt ?? request.amountRequestedBdt))}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("walletBilling.funded", { amount: amount.format(Number(request.fundingLot.fundedBdt)) })}
          </p>
        </div>
      </div>

      <div className="grid gap-3 rounded-xl bg-muted/30 p-4 text-sm sm:grid-cols-2">
        <p><span className="text-muted-foreground">{t("walletBilling.transaction")}: </span>{request.payment?.sessionId || "—"}</p>
        <p><span className="text-muted-foreground">{t("walletBilling.reason")}: </span>{request.reason}</p>
        {request.adminNote && (
          <p className="sm:col-span-2">
            <span className="text-muted-foreground">{t("walletBilling.adminNote")}: </span>
            {request.adminNote}
          </p>
        )}
        {request.failureReason && (
          <p className="text-destructive sm:col-span-2">{request.failureReason}</p>
        )}
      </div>

      {["requested", "approved", "processing"].includes(request.status) && (
        <div className="space-y-3">
          <Textarea
            value={adminNote}
            onChange={(event) => setAdminNote(event.target.value)}
            placeholder={t("walletBilling.notePlaceholder")}
            aria-label={t("walletBilling.adminNote")}
            className="min-h-20"
          />
          {request.status === "processing" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                value={externalReference}
                onChange={(event) => setExternalReference(event.target.value)}
                placeholder={t("walletBilling.epsReference")}
                aria-label={t("walletBilling.epsReference")}
              />
              <Input
                value={evidence}
                onChange={(event) => setEvidence(event.target.value)}
                placeholder={t("walletBilling.evidence")}
                aria-label={t("walletBilling.evidence")}
              />
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {request.status === "requested" && (
              <>
                {actionButton("approve", t("walletBilling.approve"), "default")}
                {actionButton("reject", t("walletBilling.reject"), "destructive")}
              </>
            )}
            {request.status === "approved" &&
              actionButton("processing", t("walletBilling.markProcessing"), "default")}
            {request.status === "processing" && (
              <>
                {actionButton("complete", t("walletBilling.confirmRefund"), "default")}
                {actionButton("fail", t("walletBilling.markFailed"), "destructive")}
              </>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

export default function AdminWalletBillingPage() {
  const { t, i18n } = useTranslation("admin");
  const [requests, setRequests] = useState<WalletRefundRequest[]>([]);
  const [economics, setEconomics] = useState<WalletEconomics | null>(null);
  const [pricing, setPricing] = useState<WalletPricing | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    const load = async (url: string) => {
      const response = await fetch(url);
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(getErrorMessage(data, t("walletBilling.loadError")));
      return data;
    };
    Promise.all([
      load("/api/admin/wallet/refunds?status=all&limit=100"),
      load("/api/admin/wallet/economics"),
      load("/api/admin/wallet/pricing"),
    ])
      .then(([refundData, economicsData, pricingData]) => {
        if (!active) return;
        if (
          typeof refundData === "object" &&
          refundData !== null &&
          "requests" in refundData &&
          Array.isArray(refundData.requests)
        ) {
          setRequests(refundData.requests as WalletRefundRequest[]);
        }
        setEconomics(economicsData as WalletEconomics);
        setPricing(pricingData as WalletPricing);
      })
      .catch((error: unknown) => {
        if (active) {
          toast.error(error instanceof Error ? error.message : t("walletBilling.loadError"));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshKey, t]);

  const activeRequests = requests.filter((request) =>
    ["requested", "approved", "processing"].includes(request.status)
  );

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm font-medium text-primary">{t("walletBilling.eyebrow")}</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-foreground">
            {t("walletBilling.title")}
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            {t("walletBilling.description")}
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => {
            setLoading(true);
            setRefreshKey((current) => current + 1);
          }}
        >
          <RefreshCw className="mr-2 h-4 w-4" />
          {t("walletBilling.refresh")}
        </Button>
      </header>

      <div className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning/10 p-4 text-sm text-foreground">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
        <p>{t("walletBilling.manualOnly")}</p>
      </div>

      {economics && (
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {([
            ["walletLiability", economics.walletLiabilityBdt],
            ["providerCost", economics.providerCostBdt],
            ["merchantBilled", economics.merchantUsageBilledBdt],
            ["grossMarkup", economics.grossMarkupBdt],
            ["availableBalance", economics.availableBalanceBdt],
            ["reservedBalance", economics.reservedBalanceBdt],
            ["funded", economics.fundedBdt],
            ["refunded", economics.refundedBdt],
            ["refundReserved", economics.refundReservedBdt],
            ["netAdminAdjustments", economics.netAdminAdjustmentsBdt],
          ] as const).map(([label, amount]) => (
            <article key={label} className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">{t(`walletBilling.metrics.${label}`)}</p>
              <p className="mt-1 text-lg font-semibold text-foreground">
                {formatBdt(amount, i18n.language)}
              </p>
            </article>
          ))}
          <p className="text-xs text-muted-foreground sm:col-span-2 xl:col-span-4">
            {t("walletBilling.estimatedSettlements", {
              count: economics.estimatedUsageSettlements,
            })}
          </p>
          <div className="space-y-2 sm:col-span-2 xl:col-span-4">
            <h2 className="text-sm font-semibold text-foreground">
              {t("walletBilling.costSourceBreakdown")}
            </h2>
            {economics.usageByCostSource.length ? (
              economics.usageByCostSource.map((source) => (
                <div
                  key={source.costSource}
                  className="grid gap-2 rounded-lg border border-border bg-card px-4 py-3 text-xs sm:grid-cols-4"
                >
                  <span className="font-medium text-foreground">
                    {t(`walletBilling.costSources.${source.costSource}`, source.costSource)}
                  </span>
                  <span className="text-muted-foreground">
                    {t("walletBilling.settlementCount", { count: source.settlementCount })}
                  </span>
                  <span className="text-muted-foreground">
                    {t("walletBilling.providerCostAmount", { amount: formatBdt(source.providerCostBdt, i18n.language) })}
                  </span>
                  <span className="text-muted-foreground">
                    {t("walletBilling.usageBilled", { amount: formatBdt(source.billedAmountBdt, i18n.language) })}
                  </span>
                </div>
              ))
            ) : (
              <p className="text-xs text-muted-foreground">{t("walletBilling.noSettledUsage")}</p>
            )}
          </div>
        </section>
      )}

      {pricing && (
        <PricingPanel
          pricing={pricing}
          onUpdated={() => {
            setLoading(true);
            setRefreshKey((current) => current + 1);
          }}
        />
      )}

      <section className="space-y-4">
        <h2 className="font-semibold text-foreground">
          {t("walletBilling.reviewQueue", { count: economics?.reviewRequired.length ?? 0 })}
        </h2>
        {economics?.reviewRequired.length ? (
          economics.reviewRequired.map((review) => (
            <UsageReviewCard
              key={review.id}
              review={review}
              language={i18n.language}
              onUpdated={() => {
                setLoading(true);
                setRefreshKey((current) => current + 1);
              }}
            />
          ))
        ) : (
          <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
            {t("walletBilling.noReviews")}
          </p>
        )}
      </section>

      <WalletAccountsPanel
        refreshKey={refreshKey}
        onUpdated={() => {
          setLoading(true);
          setRefreshKey((current) => current + 1);
        }}
      />

      <WalletLedgerPanel refreshKey={refreshKey} />

      <section className="space-y-4">
        <h2 className="font-semibold text-foreground">
          {t("walletBilling.activeRequests", { count: activeRequests.length })}
        </h2>
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("walletBilling.loading")}
          </div>
        ) : activeRequests.length ? (
          activeRequests.map((request) => (
            <RefundReviewCard
              key={request.id}
              request={request}
              onUpdated={() => {
                setLoading(true);
                setRefreshKey((current) => current + 1);
              }}
            />
          ))
        ) : (
          <p className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            {t("walletBilling.empty")}
          </p>
        )}
      </section>

      {!loading && requests.some((request) => !activeRequests.includes(request)) && (
        <section className="space-y-3">
          <h2 className="font-semibold text-foreground">{t("walletBilling.recentResolved")}</h2>
          {requests
            .filter((request) => !activeRequests.includes(request))
            .map((request) => (
              <RefundReviewCard key={request.id} request={request} onUpdated={() => undefined} />
            ))}
        </section>
      )}
    </div>
  );
}
