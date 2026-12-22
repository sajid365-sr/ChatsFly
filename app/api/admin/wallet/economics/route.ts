import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";

import { requireAdminApi } from "@/lib/core/admin-auth";
import { db } from "@/lib/core/db";
import {
  releaseWalletUsage,
  settleWalletUsage,
  WalletReservationConflictError,
  WalletReservationNotFoundError,
} from "@/lib/services/wallet-usage-billing";

const ReviewActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("reconcile"),
    settlementId: z.string().min(1),
    providerCostUsd: z.string().regex(/^\d+(?:\.\d{1,12})?$/),
    reason: z.string().trim().min(10).max(1000),
  }),
  z.object({
    action: z.literal("release"),
    settlementId: z.string().min(1),
    reason: z.string().trim().min(10).max(1000),
  }),
]);

export async function GET() {
  try {
    const admin = await requireAdminApi();
    if (admin instanceof NextResponse) return admin;

    const [
      walletTotals,
      usageTotals,
      usageByCostSource,
      fundingTotals,
      adjustmentTotals,
      reviewRequired,
      estimatedCount,
    ] = await Promise.all([
      db.walletAccount.aggregate({
        _sum: {
          availableBalanceBdt: true,
          reservedBdt: true,
        },
      }),
      db.walletUsageSettlement.aggregate({
        where: { status: "settled" },
        _sum: {
          providerCostBdt: true,
          markupBdt: true,
          billedAmountBdt: true,
        },
      }),
      db.walletUsageSettlement.groupBy({
        by: ["costSource"],
        where: { status: "settled" },
        _count: { _all: true },
        _sum: {
          providerCostBdt: true,
          markupBdt: true,
          billedAmountBdt: true,
        },
      }),
      db.walletFundingLot.aggregate({
        where: { sourceType: "eps_topup" },
        _sum: {
          fundedBdt: true,
          refundedBdt: true,
          refundReservedBdt: true,
        },
      }),
      db.walletLedgerEntry.aggregate({
        where: { eventType: "admin_adjustment" },
        _sum: { amountBdt: true },
      }),
      db.walletUsageSettlement.findMany({
        where: { status: "review_required" },
        orderBy: { createdAt: "asc" },
        take: 100,
        include: {
          walletAccount: {
            select: { user: { select: { userId: true, name: true, email: true } } },
          },
        },
      }),
      db.walletUsageSettlement.count({
        where: { costSource: "estimated", status: "settled" },
      }),
    ]);

    const available = walletTotals._sum.availableBalanceBdt ?? 0;
    const reserved = walletTotals._sum.reservedBdt ?? 0;

    return NextResponse.json({
      walletLiabilityBdt: new Prisma.Decimal(available).plus(reserved).toFixed(8),
      availableBalanceBdt: available.toFixed(8),
      reservedBalanceBdt: reserved.toFixed(8),
      providerCostBdt: usageTotals._sum.providerCostBdt?.toFixed(8) ?? "0.00000000",
      merchantUsageBilledBdt: usageTotals._sum.billedAmountBdt?.toFixed(8) ?? "0.00000000",
      grossMarkupBdt: usageTotals._sum.markupBdt?.toFixed(8) ?? "0.00000000",
      usageByCostSource: usageByCostSource.map((group) => ({
        costSource: group.costSource,
        settlementCount: group._count._all,
        providerCostBdt: group._sum.providerCostBdt?.toFixed(8) ?? "0.00000000",
        grossMarkupBdt: group._sum.markupBdt?.toFixed(8) ?? "0.00000000",
        billedAmountBdt: group._sum.billedAmountBdt?.toFixed(8) ?? "0.00000000",
      })),
      fundedBdt: fundingTotals._sum.fundedBdt?.toFixed(8) ?? "0.00000000",
      refundedBdt: fundingTotals._sum.refundedBdt?.toFixed(8) ?? "0.00000000",
      refundReservedBdt:
        fundingTotals._sum.refundReservedBdt?.toFixed(8) ?? "0.00000000",
      netAdminAdjustmentsBdt:
        adjustmentTotals._sum.amountBdt?.toFixed(8) ?? "0.00000000",
      estimatedUsageSettlements: estimatedCount,
      reviewRequired: reviewRequired.map((settlement) => ({
        id: settlement.id,
        status: settlement.status,
        costSource: settlement.costSource,
        provider: settlement.provider,
        modelId: settlement.modelId,
        generationId: settlement.generationId,
        reservationId: settlement.reservationId,
        providerCostUsd: settlement.providerCostUsd.toFixed(12),
        billedAmountBdt: settlement.billedAmountBdt.toFixed(8),
        reviewedByUserId: settlement.reviewedByUserId,
        reviewNote: settlement.reviewNote,
        reviewedAt: settlement.reviewedAt?.toISOString() ?? null,
        createdAt: settlement.createdAt.toISOString(),
        merchant: settlement.walletAccount.user,
      })),
    });
  } catch (error) {
    console.error("[ADMIN_WALLET_ECONOMICS_GET]", error);
    return NextResponse.json({ error: "Wallet economics could not be loaded." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdminApi();
    if (admin instanceof NextResponse) return admin;

    let payload: unknown;
    try {
      payload = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }

    const parsed = ReviewActionSchema.safeParse(payload);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Review action is invalid.", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const settlement = await db.walletUsageSettlement.findUnique({
      where: { id: parsed.data.settlementId },
      include: {
        walletAccount: { select: { userId: true } },
      },
    });
    if (!settlement) {
      return NextResponse.json({ error: "Usage settlement was not found." }, { status: 404 });
    }
    if (
      settlement.status !== "review_required" ||
      !settlement.reservationId ||
      !settlement.walletAccount.userId
    ) {
      return NextResponse.json(
        { error: "Usage settlement is no longer available for review." },
        { status: 409 },
      );
    }

    if (parsed.data.action === "release") {
      const result = await releaseWalletUsage(
        settlement.walletAccount.userId,
        settlement.reservationId,
        {
          settlementId: settlement.id,
          actorUserId: admin.userId,
          reason: parsed.data.reason,
        },
      );
      return NextResponse.json({ action: parsed.data.action, ...result });
    }

    const result = await settleWalletUsage({
      userId: settlement.walletAccount.userId,
      reservationId: settlement.reservationId,
      provider: settlement.provider,
      modelId: settlement.modelId,
      providerCostUsd: parsed.data.providerCostUsd,
      costSource: "reconciled",
      inputTokens: settlement.inputTokens,
      outputTokens: settlement.outputTokens,
      cachedInputTokens: settlement.cachedInputTokens,
      reasoningTokens: settlement.reasoningTokens,
      idempotencyKey: settlement.idempotencyKey,
      generationId: settlement.generationId ?? undefined,
      runId: settlement.runId ?? undefined,
      workspaceId: settlement.workspaceId ?? undefined,
      aiUsageLogId: settlement.aiUsageLogId ?? undefined,
      pricingSnapshot: {
        fxRateBdtPerUsd: settlement.fxRateBdtPerUsd,
        markupPercent: settlement.markupPercent,
      },
      review: { actorUserId: admin.userId, note: parsed.data.reason },
    });
    return NextResponse.json({ action: parsed.data.action, ...result });
  } catch (error) {
    if (
      error instanceof WalletReservationConflictError ||
      error instanceof WalletReservationNotFoundError
    ) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof RangeError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("[ADMIN_WALLET_ECONOMICS_POST]", error);
    return NextResponse.json({ error: "Wallet review action failed." }, { status: 500 });
  }
}
