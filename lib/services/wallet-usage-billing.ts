import "server-only";

import { Prisma } from "@prisma/client";

import {
  calculateWalletCharge,
  createWalletPricingSnapshot,
  WALLET_DEFAULT_FX_RATE_BDT_PER_USD,
  WALLET_DEFAULT_MARKUP_PERCENT,
  WalletInsufficientBalanceError,
  type WalletDecimalInput,
} from "@/lib/domain/wallet-billing";
import { resolveModelPrice } from "@/lib/ai/model-pricing";
import { db } from "@/lib/core/db";

const DEFAULT_RESERVATION_TTL_MS = 15 * 60 * 1000;

export class WalletNotAvailableError extends Error {
  readonly code = "WALLET_NOT_AVAILABLE";

  constructor() {
    super("Wallet is unavailable or inactive.");
    this.name = "WalletNotAvailableError";
  }
}

export class WalletReservationNotFoundError extends Error {
  readonly code = "WALLET_RESERVATION_NOT_FOUND";

  constructor() {
    super("Wallet reservation was not found for this account.");
    this.name = "WalletReservationNotFoundError";
  }
}

export class WalletReservationConflictError extends Error {
  readonly code = "WALLET_RESERVATION_CONFLICT";

  constructor(message = "Wallet reservation idempotency key was reused with different input.") {
    super(message);
    this.name = "WalletReservationConflictError";
  }
}

export interface ReserveWalletUsageInput {
  userId: string;
  amountBdt: WalletDecimalInput;
  idempotencyKey: string;
  referenceType?: string;
  referenceId?: string;
  expiresAt?: Date;
}

export interface EstimateWalletReservationInput {
  modelId: string;
  promptTokenUpperBound: number;
  completionTokenLimit: number;
}

export interface ResolveWalletOwnerInput {
  userId?: string | null;
  chatbotId?: string | null;
  workspaceId?: string | null;
}

export interface WalletUsageOwner {
  userId: string;
  workspaceId: string | null;
}

export interface ReserveWalletUsageResult {
  reservationId: string;
  amountBdt: Prisma.Decimal;
  status: string;
  duplicate: boolean;
}

export interface SettleWalletUsageInput {
  userId: string;
  reservationId: string;
  provider: string;
  modelId: string;
  providerCostUsd?: WalletDecimalInput;
  costSource: "provider_reported" | "estimated" | "reconciled";
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
  reasoningTokens?: number;
  idempotencyKey: string;
  pricingSnapshot?: {
    fxRateBdtPerUsd: WalletDecimalInput;
    markupPercent: WalletDecimalInput;
  };
  review?: {
    actorUserId: string;
    note: string;
  };
  runId?: string;
  generationId?: string;
  workspaceId?: string;
  aiUsageLogId?: string;
}

export interface SettleWalletUsageResult {
  settlementId: string;
  billedAmountBdt: Prisma.Decimal;
  status: "settled" | "review_required";
  duplicate: boolean;
}

export interface ReleaseWalletUsageResult {
  reservationId: string;
  status: string;
  releasedAmountBdt: Prisma.Decimal;
  duplicate: boolean;
}

type WalletTransaction = Prisma.TransactionClient;

function decimal(value: WalletDecimalInput, label: string, scale = 8): Prisma.Decimal {
  let result: Prisma.Decimal;
  try {
    result = new Prisma.Decimal(value);
  } catch {
    throw new RangeError(`${label} must be a valid decimal amount.`);
  }

  if (!result.isFinite() || result.isNegative() || result.decimalPlaces() > scale) {
    throw new RangeError(
      `${label} must be finite, non-negative and use at most ${scale} decimal places.`,
    );
  }

  return result;
}

function assertNonNegativeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative safe integer.`);
  }
}

function assertIdempotencyKey(value: string): void {
  if (!value.trim() || value.length > 200) {
    throw new RangeError("Idempotency key must contain 1 to 200 characters.");
  }
}

export async function lockWalletAccount(
  tx: WalletTransaction,
  userId: string,
  options: { requireActive?: boolean } = {},
) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "billing"."WalletAccount"
    WHERE "userId" = ${userId}
    FOR UPDATE
  `;
  const walletId = rows[0]?.id;
  if (!walletId) throw new WalletNotAvailableError();

  const wallet = await tx.walletAccount.findUnique({ where: { id: walletId } });
  if (
    !wallet ||
    (options.requireActive && wallet.status !== "active") ||
    wallet.currency !== "BDT"
  ) {
    throw new WalletNotAvailableError();
  }
  return wallet;
}

async function readPricingSnapshot(tx: WalletTransaction) {
  const revision = await tx.walletPricingRevision.findFirst({
    where: { effectiveAt: { lte: new Date() } },
    orderBy: [{ effectiveAt: "desc" }, { createdAt: "desc" }],
    select: { fxRateBdtPerUsd: true, markupPercent: true },
  });

  return createWalletPricingSnapshot({
    fxRateBdtPerUsd: revision?.fxRateBdtPerUsd ?? WALLET_DEFAULT_FX_RATE_BDT_PER_USD,
    markupPercent: revision?.markupPercent ?? WALLET_DEFAULT_MARKUP_PERCENT,
  });
}

async function existingReservation(
  tx: WalletTransaction,
  userId: string,
  idempotencyKey: string,
  amountBdt: Prisma.Decimal,
): Promise<ReserveWalletUsageResult | null> {
  const existing = await tx.walletReservation.findUnique({
    where: { idempotencyKey },
    include: { walletAccount: { select: { userId: true } } },
  });
  if (!existing) return null;
  if (existing.walletAccount.userId !== userId || !existing.amountBdt.equals(amountBdt)) {
    throw new WalletReservationConflictError();
  }

  return {
    reservationId: existing.id,
    amountBdt: existing.amountBdt,
    status: existing.status,
    duplicate: true,
  };
}

export async function reserveWalletUsage(
  input: ReserveWalletUsageInput,
): Promise<ReserveWalletUsageResult> {
  const amountBdt = decimal(input.amountBdt, "Reservation amount");
  if (!amountBdt.gt(0)) throw new RangeError("Reservation amount must be positive.");
  assertIdempotencyKey(input.idempotencyKey);
  const expiresAt = input.expiresAt ?? new Date(Date.now() + DEFAULT_RESERVATION_TTL_MS);
  if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
    throw new RangeError("Reservation expiry must be a future date.");
  }

  return db.$transaction(async (tx) => {
    const existing = await existingReservation(tx, input.userId, input.idempotencyKey, amountBdt);
    if (existing) return existing;

    const wallet = await lockWalletAccount(tx, input.userId, { requireActive: true });
    const afterLock = await existingReservation(tx, input.userId, input.idempotencyKey, amountBdt);
    if (afterLock) return afterLock;
    if (wallet.availableBalanceBdt.lt(amountBdt)) {
      throw new WalletInsufficientBalanceError();
    }

    const fundingLots = await tx.walletFundingLot.findMany({
      where: { walletAccountId: wallet.id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        fundedBdt: true,
        spentBdt: true,
        reservedBdt: true,
        refundedBdt: true,
        refundReservedBdt: true,
      },
    });

    let remaining = amountBdt;
    const allocations: Array<{ fundingLotId: string; amountBdt: Prisma.Decimal }> = [];
    for (const lot of amountBdt.gt(0) ? fundingLots : []) {
      const spendable = lot.fundedBdt
        .minus(lot.spentBdt)
        .minus(lot.reservedBdt)
        .minus(lot.refundedBdt)
        .minus(lot.refundReservedBdt);
      if (!spendable.gt(0)) continue;

      const allocation = Prisma.Decimal.min(spendable, remaining);
      allocations.push({ fundingLotId: lot.id, amountBdt: allocation });
      remaining = remaining.minus(allocation);
      if (!remaining.gt(0)) break;
    }

    if (remaining.gt(0)) {
      throw new Error("Wallet funding lots do not reconcile with the available balance.");
    }

    const nextAvailable = wallet.availableBalanceBdt.minus(amountBdt);
    const nextReserved = wallet.reservedBdt.plus(amountBdt);
    await tx.walletAccount.update({
      where: { id: wallet.id },
      data: { availableBalanceBdt: nextAvailable, reservedBdt: nextReserved },
    });

    const reservation = await tx.walletReservation.create({
      data: {
        walletAccountId: wallet.id,
        amountBdt,
        idempotencyKey: input.idempotencyKey,
        referenceType: input.referenceType ?? "ai_usage",
        referenceId: input.referenceId ?? null,
        expiresAt,
        allocations: {
          create: allocations.map((allocation) => ({
            fundingLotId: allocation.fundingLotId,
            amountBdt: allocation.amountBdt,
          })),
        },
      },
    });

    for (const allocation of allocations) {
      await tx.walletFundingLot.update({
        where: { id: allocation.fundingLotId },
        data: { reservedBdt: { increment: allocation.amountBdt } },
      });
    }

    await tx.walletLedgerEntry.create({
      data: {
        walletAccountId: wallet.id,
        eventType: "usage_reservation",
        amountBdt: new Prisma.Decimal(0),
        availableBalanceAfterBdt: nextAvailable,
        reservedBalanceAfterBdt: nextReserved,
        idempotencyKey: `reserve:${input.idempotencyKey}`,
        referenceType: "wallet_reservation",
        referenceId: reservation.id,
      },
    });

    return {
      reservationId: reservation.id,
      amountBdt,
      status: reservation.status,
      duplicate: false,
    };
  });
}

export async function resolveWalletUsageOwner(
  input: ResolveWalletOwnerInput,
): Promise<WalletUsageOwner> {
  const suppliedUserId = input.userId?.trim() || null;
  const chatbotId = input.chatbotId?.trim() || null;
  const suppliedWorkspaceId = input.workspaceId?.trim() || null;

  if (chatbotId) {
    const chatbot = await db.chatbot.findUnique({
      where: { chatbotId },
      select: { userId: true, workspaceId: true },
    });
    if (!chatbot?.userId) throw new WalletNotAvailableError();
    if (suppliedUserId && suppliedUserId !== chatbot.userId) {
      throw new WalletReservationConflictError("Chatbot owner does not match the supplied user.");
    }
    if (
      suppliedWorkspaceId &&
      chatbot.workspaceId &&
      suppliedWorkspaceId !== chatbot.workspaceId
    ) {
      throw new WalletReservationConflictError("Chatbot does not belong to the supplied workspace.");
    }
    return { userId: chatbot.userId, workspaceId: chatbot.workspaceId };
  }

  if (suppliedWorkspaceId) {
    const workspace = await db.workspace.findUnique({
      where: { workspaceId: suppliedWorkspaceId },
      select: { userId: true },
    });
    if (!workspace?.userId) throw new WalletNotAvailableError();
    if (suppliedUserId && suppliedUserId !== workspace.userId) {
      throw new WalletReservationConflictError("Workspace owner does not match the supplied user.");
    }
    return { userId: workspace.userId, workspaceId: suppliedWorkspaceId };
  }

  if (suppliedUserId) return { userId: suppliedUserId, workspaceId: null };
  throw new WalletNotAvailableError();
}

export async function estimateWalletReservationBdt(
  input: EstimateWalletReservationInput,
): Promise<Prisma.Decimal> {
  assertNonNegativeInteger(input.promptTokenUpperBound, "Prompt token upper bound");
  assertNonNegativeInteger(input.completionTokenLimit, "Completion token limit");

  const [price, revision] = await Promise.all([
    resolveModelPrice(input.modelId),
    db.walletPricingRevision.findFirst({
      where: { effectiveAt: { lte: new Date() } },
      orderBy: [{ effectiveAt: "desc" }, { createdAt: "desc" }],
      select: { fxRateBdtPerUsd: true, markupPercent: true },
    }),
  ]);
  const pricing = createWalletPricingSnapshot({
    fxRateBdtPerUsd: revision?.fxRateBdtPerUsd ?? WALLET_DEFAULT_FX_RATE_BDT_PER_USD,
    markupPercent: revision?.markupPercent ?? WALLET_DEFAULT_MARKUP_PERCENT,
  });
  const providerCostUsd = new Prisma.Decimal(input.promptTokenUpperBound)
    .mul(new Prisma.Decimal(price.promptPrice))
    .plus(
      new Prisma.Decimal(input.completionTokenLimit).mul(
        new Prisma.Decimal(price.completionPrice),
      ),
    )
    .div(1_000_000);

  const amountBdt = calculateWalletCharge(providerCostUsd, pricing).merchantChargeBdt;
  return amountBdt.gt(0)
    ? amountBdt
    : new Prisma.Decimal("0.00000001");
}

async function existingSettlement(
  tx: WalletTransaction,
  idempotencyKey: string,
  userId: string,
) {
  const existing = await tx.walletUsageSettlement.findUnique({
    where: { idempotencyKey },
    include: {
      walletAccount: { select: { userId: true } },
      reservation: { select: { id: true } },
    },
  });
  if (!existing) return null;
  if (existing.walletAccount.userId !== userId) {
    throw new WalletReservationConflictError("Settlement key is already associated with another account.");
  }
  return existing;
}

export async function settleWalletUsage(
  input: SettleWalletUsageInput,
): Promise<SettleWalletUsageResult> {
  assertIdempotencyKey(input.idempotencyKey);
  if (!input.provider.trim() || !input.modelId.trim()) {
    throw new RangeError("Provider and model identifiers are required.");
  }
  if (
    input.costSource === "reconciled" &&
    (!input.review?.actorUserId.trim() || !input.review.note.trim())
  ) {
    throw new RangeError("Reconciled usage requires an admin actor and review note.");
  }
  const settlementKey = input.generationId
    ? `generation:${input.provider}:${input.generationId}`
    : input.idempotencyKey;
  for (const [label, value] of [
    ["Input token count", input.inputTokens],
    ["Output token count", input.outputTokens],
    ["Cached input token count", input.cachedInputTokens ?? 0],
    ["Reasoning token count", input.reasoningTokens ?? 0],
  ] as const) {
    assertNonNegativeInteger(value, label);
  }

  return db.$transaction(async (tx) => {
    const previous = await existingSettlement(tx, settlementKey, input.userId);
    if (previous?.status === "settled") {
      return {
        settlementId: previous.id,
        billedAmountBdt: previous.billedAmountBdt,
        status: "settled",
        duplicate: true,
      };
    }
    if (previous && previous.reservation?.id !== input.reservationId) {
      throw new WalletReservationConflictError(
        "Settlement key is already associated with another reservation.",
      );
    }

    const reservationReference = await tx.walletReservation.findUnique({
      where: { id: input.reservationId },
      select: { walletAccount: { select: { userId: true } } },
    });
    if (!reservationReference || reservationReference.walletAccount.userId !== input.userId) {
      throw new WalletReservationNotFoundError();
    }

    const wallet = await lockWalletAccount(tx, input.userId);
    const previousAfterLock = await existingSettlement(tx, settlementKey, input.userId);
    if (previousAfterLock?.status === "settled") {
      return {
        settlementId: previousAfterLock.id,
        billedAmountBdt: previousAfterLock.billedAmountBdt,
        status: "settled",
        duplicate: true,
      };
    }
    if (previousAfterLock && previousAfterLock.reservation?.id !== input.reservationId) {
      throw new WalletReservationConflictError(
        "Settlement key is already associated with another reservation.",
      );
    }
    const reservation = await tx.walletReservation.findUnique({
      where: { id: input.reservationId },
      include: { allocations: { orderBy: { id: "asc" } } },
    });
    if (!reservation || reservation.walletAccountId !== wallet.id) {
      throw new WalletReservationNotFoundError();
    }
    if (reservation.status !== "reserved") {
      throw new WalletReservationConflictError("Wallet reservation is no longer active.");
    }

    const pricing = input.pricingSnapshot
      ? createWalletPricingSnapshot(input.pricingSnapshot)
      : await readPricingSnapshot(tx);
    const providerCostUsd = input.providerCostUsd === undefined
      ? new Prisma.Decimal(0)
      : decimal(input.providerCostUsd, "Provider cost", 12);
    const missingCost = input.providerCostUsd === undefined;
    const charge = calculateWalletCharge(providerCostUsd, pricing);
    let reservationAmountBdt = reservation.amountBdt;
    let reservationAllocations = reservation.allocations;
    let availableBeforeSettlement = wallet.availableBalanceBdt;
    let reservedBeforeSettlement = wallet.reservedBdt;
    let exceedsReservation = charge.merchantChargeBdt.gt(reservationAmountBdt);

    if (exceedsReservation) {
      const additionalAmount = charge.merchantChargeBdt.minus(reservationAmountBdt);
      if (wallet.availableBalanceBdt.gte(additionalAmount)) {
        const fundingLots = await tx.walletFundingLot.findMany({
          where: { walletAccountId: wallet.id },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            fundedBdt: true,
            spentBdt: true,
            reservedBdt: true,
            refundedBdt: true,
            refundReservedBdt: true,
          },
        });
        let remaining = additionalAmount;
        const extraAllocations: Array<{ fundingLotId: string; amountBdt: Prisma.Decimal }> = [];
        for (const lot of fundingLots) {
          const spendable = lot.fundedBdt
            .minus(lot.spentBdt)
            .minus(lot.reservedBdt)
            .minus(lot.refundedBdt)
            .minus(lot.refundReservedBdt);
          if (!spendable.gt(0)) continue;

          const amountBdt = Prisma.Decimal.min(spendable, remaining);
          extraAllocations.push({ fundingLotId: lot.id, amountBdt });
          remaining = remaining.minus(amountBdt);
          if (!remaining.gt(0)) break;
        }

        if (remaining.isZero()) {
          availableBeforeSettlement = wallet.availableBalanceBdt.minus(additionalAmount);
          reservedBeforeSettlement = wallet.reservedBdt.plus(additionalAmount);
          reservationAmountBdt = charge.merchantChargeBdt;
          exceedsReservation = false;

          await tx.walletAccount.update({
            where: { id: wallet.id },
            data: {
              availableBalanceBdt: availableBeforeSettlement,
              reservedBdt: reservedBeforeSettlement,
            },
          });
          await tx.walletReservation.update({
            where: { id: reservation.id },
            data: { amountBdt: reservationAmountBdt },
          });

          for (const allocation of extraAllocations) {
            await tx.walletFundingLot.update({
              where: { id: allocation.fundingLotId },
              data: { reservedBdt: { increment: allocation.amountBdt } },
            });
            const existing = reservationAllocations.find(
              (row) => row.fundingLotId === allocation.fundingLotId,
            );
            if (existing) {
              await tx.walletReservationAllocation.update({
                where: { id: existing.id },
                data: { amountBdt: { increment: allocation.amountBdt } },
              });
              reservationAllocations = reservationAllocations.map((row) =>
                row.id === existing.id
                  ? { ...row, amountBdt: row.amountBdt.plus(allocation.amountBdt) }
                  : row,
              );
            } else {
              const created = await tx.walletReservationAllocation.create({
                data: {
                  reservationId: reservation.id,
                  fundingLotId: allocation.fundingLotId,
                  amountBdt: allocation.amountBdt,
                },
              });
              reservationAllocations = [...reservationAllocations, created];
            }
          }
        }
      }
    }

    const status = missingCost || exceedsReservation ? "review_required" : "settled";

    let ledgerEntryId: string | null = null;
    let availableAfter = wallet.availableBalanceBdt;
    let reservedAfter = wallet.reservedBdt;

    if (status === "settled") {
      const released = reservationAmountBdt.minus(charge.merchantChargeBdt);
      availableAfter = availableBeforeSettlement.plus(released);
      reservedAfter = reservedBeforeSettlement.minus(reservationAmountBdt);

      await tx.walletAccount.update({
        where: { id: wallet.id },
        data: { availableBalanceBdt: availableAfter, reservedBdt: reservedAfter },
      });

      let remainingCharge = charge.merchantChargeBdt;
      for (const allocation of reservationAllocations) {
        const consumed = Prisma.Decimal.min(allocation.amountBdt, remainingCharge);
        const releasedAllocation = allocation.amountBdt.minus(consumed);
        remainingCharge = remainingCharge.minus(consumed);

        await tx.walletReservationAllocation.update({
          where: { id: allocation.id },
          data: { consumedBdt: consumed, releasedBdt: releasedAllocation },
        });
        await tx.walletFundingLot.update({
          where: { id: allocation.fundingLotId },
          data: {
            reservedBdt: { decrement: allocation.amountBdt },
            spentBdt: { increment: consumed },
          },
        });
      }

      if (!remainingCharge.isZero()) {
        throw new Error("Reservation funding allocations do not cover the settled charge.");
      }

      await tx.walletReservation.update({
        where: { id: reservation.id },
        data: {
          amountBdt: reservationAmountBdt,
          status: "settled",
          settledBdt: charge.merchantChargeBdt,
        },
      });

      const ledger = await tx.walletLedgerEntry.create({
        data: {
          walletAccountId: wallet.id,
          eventType: "usage_debit",
          amountBdt: charge.merchantChargeBdt.negated(),
          availableBalanceAfterBdt: availableAfter,
          reservedBalanceAfterBdt: reservedAfter,
          idempotencyKey: `settlement:${settlementKey}`,
          referenceType: "wallet_reservation",
          referenceId: reservation.id,
          actorUserId: input.review?.actorUserId,
          description: input.review
            ? `AI usage reconciled by admin: ${input.review.note}`
            : `AI usage: ${input.provider}/${input.modelId}`,
        },
        select: { id: true },
      });
      ledgerEntryId = ledger.id;

    }

    const settlementData = {
      walletAccountId: wallet.id,
      reservationId: reservation.id,
      ledgerEntryId,
      aiUsageLogId: input.aiUsageLogId ?? null,
      workspaceId: input.workspaceId ?? null,
      provider: input.provider,
      modelId: input.modelId,
      runId: input.runId ?? null,
      generationId: input.generationId ?? null,
      idempotencyKey: settlementKey,
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      cachedInputTokens: input.cachedInputTokens ?? 0,
      reasoningTokens: input.reasoningTokens ?? 0,
      providerCostUsd,
      fxRateBdtPerUsd: charge.fxRateBdtPerUsd,
      markupPercent: charge.markupPercent,
      providerCostBdt: charge.providerCostBdt,
      markupBdt: charge.markupBdt,
      billedAmountBdt: charge.merchantChargeBdt,
      costSource: missingCost ? "review_required" : input.costSource,
      status,
      reviewedByUserId:
        input.review?.actorUserId ?? previousAfterLock?.reviewedByUserId ?? null,
      reviewNote: input.review?.note ?? previousAfterLock?.reviewNote ?? null,
      reviewedAt: input.review
        ? new Date()
        : previousAfterLock?.reviewedAt ?? null,
      settledAt: status === "settled" ? new Date() : null,
    };
    const settlement = previousAfterLock
      ? await tx.walletUsageSettlement.update({
          where: { id: previousAfterLock.id },
          data: settlementData,
          select: { id: true },
        })
      : await tx.walletUsageSettlement.create({
          data: settlementData,
          select: { id: true },
        });

    if (status === "settled") {
      let remainingAllocation = charge.merchantChargeBdt;
      for (const allocation of reservationAllocations) {
        const consumed = Prisma.Decimal.min(
          allocation.amountBdt,
          remainingAllocation,
        );
        remainingAllocation = remainingAllocation.minus(consumed);
        if (consumed.gt(0)) {
          await tx.walletUsageFundingAllocation.create({
            data: {
              settlementId: settlement.id,
              fundingLotId: allocation.fundingLotId,
              amountBdt: consumed,
            },
          });
        }
      }
      if (!remainingAllocation.isZero()) {
        throw new Error("Reservation funding allocations do not cover the settled charge.");
      }
    }

    return {
      settlementId: settlement.id,
      billedAmountBdt: charge.merchantChargeBdt,
      status,
      duplicate: false,
    };
  });
}

export async function releaseWalletUsage(
  userId: string,
  reservationId: string,
  review?: {
    settlementId: string;
    actorUserId: string;
    reason: string;
  },
): Promise<ReleaseWalletUsageResult> {
  return db.$transaction(async (tx) => {
    const reference = await tx.walletReservation.findUnique({
      where: { id: reservationId },
      select: {
        idempotencyKey: true,
        amountBdt: true,
        status: true,
        walletAccount: { select: { userId: true } },
        allocations: { orderBy: { id: "asc" } },
      },
    });
    if (!reference || reference.walletAccount.userId !== userId) {
      throw new WalletReservationNotFoundError();
    }
    if (review) {
      const settlement = await tx.walletUsageSettlement.findFirst({
        where: {
          id: review.settlementId,
          reservationId,
          status: "review_required",
        },
        select: { id: true },
      });
      if (!settlement || !review.actorUserId.trim() || !review.reason.trim()) {
        throw new WalletReservationConflictError(
          "Wallet usage review is no longer available for release.",
        );
      }
    }
    if (reference.status !== "reserved") {
      return {
        reservationId,
        status: reference.status,
        releasedAmountBdt: new Prisma.Decimal(0),
        duplicate: true,
      };
    }

    const wallet = await lockWalletAccount(tx, userId);
    const availableAfter = wallet.availableBalanceBdt.plus(reference.amountBdt);
    const reservedAfter = wallet.reservedBdt.minus(reference.amountBdt);
    await tx.walletAccount.update({
      where: { id: wallet.id },
      data: { availableBalanceBdt: availableAfter, reservedBdt: reservedAfter },
    });

    for (const allocation of reference.allocations) {
      await tx.walletFundingLot.update({
        where: { id: allocation.fundingLotId },
        data: { reservedBdt: { decrement: allocation.amountBdt } },
      });
      await tx.walletReservationAllocation.update({
        where: { id: allocation.id },
        data: { releasedBdt: allocation.amountBdt },
      });
    }

    await tx.walletReservation.update({
      where: { id: reservationId },
      data: { status: "released" },
    });
    await tx.walletLedgerEntry.create({
      data: {
        walletAccountId: wallet.id,
        eventType: "usage_reservation_release",
        amountBdt: new Prisma.Decimal(0),
        availableBalanceAfterBdt: availableAfter,
        reservedBalanceAfterBdt: reservedAfter,
        idempotencyKey: `release:${reference.idempotencyKey}`,
        referenceType: "wallet_reservation",
        referenceId: reservationId,
        actorUserId: review?.actorUserId,
        description: review
          ? `Reviewed as unbillable: ${review.reason}`
          : undefined,
        metadata: review
          ? { reviewedSettlementId: review.settlementId, reviewReason: review.reason }
          : undefined,
      },
    });
    if (review) {
      await tx.walletUsageSettlement.update({
        where: { id: review.settlementId },
        data: {
          status: "released",
          costSource: "unbillable",
          reviewedByUserId: review.actorUserId,
          reviewNote: review.reason,
          reviewedAt: new Date(),
        },
      });
    }

    return {
      reservationId,
      status: "released",
      releasedAmountBdt: reference.amountBdt,
      duplicate: false,
    };
  });
}
