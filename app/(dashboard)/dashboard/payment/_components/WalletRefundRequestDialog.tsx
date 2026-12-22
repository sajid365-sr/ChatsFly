"use client";

import { useState } from "react";
import { Loader2, Undo2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface WalletRefundRequestDialogProps {
  open: boolean;
  fundingLotId: string | null;
  refundableBdt: string;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

export function WalletRefundRequestDialog({
  open,
  fundingLotId,
  refundableBdt,
  onOpenChange,
  onSuccess,
}: WalletRefundRequestDialogProps) {
  const { t } = useTranslation("payment");
  const [amount, setAmount] = useState(refundableBdt);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const maxAmount = Number(refundableBdt);
  const parsedAmount = Number(amount);
  const validAmount =
    /^\d+(?:\.\d{1,2})?$/.test(amount.trim()) &&
    Number.isFinite(parsedAmount) &&
    parsedAmount > 0 &&
    parsedAmount <= maxAmount;
  const canSubmit = !!fundingLotId && validAmount && reason.trim().length >= 10 && !submitting;

  const close = (next: boolean) => {
    if (!next) {
      setReason("");
      setAmount(refundableBdt);
    }
    onOpenChange(next);
  };

  const submit = async () => {
    if (!canSubmit || !fundingLotId) return;
    setSubmitting(true);
    try {
      const response = await fetch("/api/wallet/refunds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fundingLotId,
          amountBdt: amount.trim(),
          reason: reason.trim(),
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof data === "object" && data !== null && "error" in data
            ? String(data.error)
            : t("walletRefund.error");
        throw new Error(message);
      }
      toast.success(t("walletRefund.success"));
      close(false);
      onSuccess();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("walletRefund.error"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Undo2 className="h-4 w-4 text-primary" />
            {t("walletRefund.title")}
          </DialogTitle>
          <DialogDescription>{t("walletRefund.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="wallet-refund-amount">{t("walletRefund.amount")}</Label>
            <Input
              id="wallet-refund-amount"
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              aria-describedby="wallet-refund-limit"
            />
            <p id="wallet-refund-limit" className="text-xs text-muted-foreground">
              {t("walletRefund.maximum", { amount: refundableBdt })}
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="wallet-refund-reason">{t("walletRefund.reason")}</Label>
            <Textarea
              id="wallet-refund-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={t("walletRefund.reasonPlaceholder")}
              className="min-h-24 resize-none"
            />
          </div>
          <p className="rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
            {t("walletRefund.manualNotice")}
          </p>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)}>
            {t("walletRefund.cancel")}
          </Button>
          <Button onClick={() => void submit()} disabled={!canSubmit}>
            {submitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {t("walletRefund.submitting")}
              </>
            ) : (
              t("walletRefund.submit")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
