import "server-only";

import { Prisma } from "@prisma/client";

import {
  assertRefundAmountEligible,
  calculateRefundableAmount,
  type WalletDecimalInput,
} from "@/lib/domain/wallet-billing";
import { db } from "@/lib/core/db";
import { lockWalletAccount } from "@/lib/services/wallet-usage-billing";

export class WalletRefundError extends Error {
  constructor(
    message: string,
    readonly code:
      | "NOT_FOUND"
      | "NOT_ELIGIBLE"
      | "CONFLICT"
      | "INSUFFICIENT_BALANCE"
      | "INVALID_INPUT"
  ) {
    super(message);
    this.name = "WalletRefundError";
  }
}

function decimalAmount(value: WalletDecimalInput, label: string): Prisma.Decimal {
  let amount: Prisma.Decimal;
  try {
    amount = new Prisma.Decimal(value);
  } catch {
    throw new WalletRefundError(`${label} is invalid.`, "INVALID_INPUT");
  }
  if (!amount.isFinite() || !amount.gt(0) || !amount.equals(amount.toDecimalPlaces(2))) {
    throw new WalletRefundError(
      `${label} must be positive and use at most paisa precision.`,
      "INVALID_INPUT"
    );
  }
  return amount.toDecimalPlaces(2);
}

function assertActiveTopUp(
  lot: {
    refundable: boolean;
    paymentTransaction: {
      kind: string;
      paymentStatus: string;
      grantedKind: string | null;
      currency: string;
    } | null;
  }
): void {
  if (
    !lot.refundable ||
    lot.paymentTransaction?.kind !== "wallet_topup" ||
    lot.paymentTransaction.paymentStatus !== "paid" ||
    lot.paymentTransaction.grantedKind !== "wallet_topup" ||
    lot.paymentTransaction.currency.toUpperCase() !== "BDT"
  ) {
    throw new WalletRefundError(
      "Only verified EPS Wallet top-ups can be refunded.",
      "NOT_ELIGIBLE"
    );
  }
}

function refundableAmount(lot: {
  fundedBdt: Prisma.Decimal;
  spentBdt: Prisma.Decimal;
  reservedBdt: Prisma.Decimal;
  refundedBdt: Prisma.Decimal;
  refundReservedBdt: Prisma.Decimal;
}): Prisma.Decimal {
  try {
    return calculateRefundableAmount(lot);
  } catch (error) {
    throw new WalletRefundError(
      error instanceof Error ? error.message : "Funding lot is inconsistent.",
      "CONFLICT"
    );
  }
}

async function lockRefundContext(
  tx: Prisma.TransactionClient,
  requestId: string
) {
  const initial = await tx.walletRefundRequest.findUnique({
    where: { id: requestId },
    select: { walletAccountId: true, fundingLotId: true },
  });
  if (!initial) throw new WalletRefundError("Refund request not found.", "NOT_FOUND");

  await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "billing"."WalletAccount"
    WHERE "id" = ${initial.walletAccountId}
    FOR UPDATE
  `;
  const wallet = await tx.walletAccount.findUniqueOrThrow({
    where: { id: initial.walletAccountId },
  });

  await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "billing"."WalletFundingLot"
    WHERE "id" = ${initial.fundingLotId}
    FOR UPDATE
  `;

  await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "billing"."WalletRefundRequest"
    WHERE "id" = ${requestId}
    FOR UPDATE
  `;

  const request = await tx.walletRefundRequest.findUniqueOrThrow({
    where: { id: requestId },
  });
  const lot = await tx.walletFundingLot.findUniqueOrThrow({
    where: { id: initial.fundingLotId },
    include: { paymentTransaction: true },
  });
  return { wallet, request, lot };
}

export async function listWalletRefundEligibility(userId: string) {
  const wallet = await db.walletAccount.findUnique({
    where: { userId },
    include: {
      fundingLots: {
        where: { refundable: true },
        orderBy: { createdAt: "desc" },
        include: {
          paymentTransaction: {
            select: {
              id: true,
              sessionId: true,
              paymentStatus: true,
              kind: true,
              grantedKind: true,
              currency: true,
              amountBdt: true,
              completedAt: true,
            },
          },
          refundRequests: {
            orderBy: { requestedAt: "desc" },
            select: {
              id: true,
              amountRequestedBdt: true,
              amountApprovedBdt: true,
              status: true,
              reason: true,
              adminNote: true,
              executionMode: true,
              externalReference: true,
              failureReason: true,
              requestedAt: true,
              reviewedAt: true,
              completedAt: true,
            },
          },
        },
      },
    },
  });

  if (!wallet) return [];

  return wallet.fundingLots.map((lot) => {
    const paidTopUp =
      lot.paymentTransaction?.kind === "wallet_topup" &&
      lot.paymentTransaction.paymentStatus === "paid" &&
      lot.paymentTransaction.grantedKind === "wallet_topup";
    return {
      fundingLotId: lot.id,
      transactionId: lot.paymentTransaction?.id ?? null,
      transactionReference: lot.paymentTransaction?.sessionId ?? null,
      fundedBdt: lot.fundedBdt.toFixed(2),
      refundableBdt: paidTopUp ? refundableAmount(lot).toFixed(2) : "0.00",
      completedAt: lot.paymentTransaction?.completedAt?.toISOString() ?? null,
      requests: lot.refundRequests.map((request) => ({
        ...request,
        amountRequestedBdt: request.amountRequestedBdt.toFixed(2),
        amountApprovedBdt: request.amountApprovedBdt?.toFixed(2) ?? null,
        requestedAt: request.requestedAt.toISOString(),
        reviewedAt: request.reviewedAt?.toISOString() ?? null,
        completedAt: request.completedAt?.toISOString() ?? null,
      })),
    };
  });
}

export async function requestWalletRefund(input: {
  userId: string;
  fundingLotId: string;
  amountBdt: WalletDecimalInput;
  reason: string;
  idempotencyKey: string;
}) {
  const amount = decimalAmount(input.amountBdt, "Refund amount");
  const reason = input.reason.trim();
  if (reason.length < 10 || reason.length > 1000) {
    throw new WalletRefundError(
      "Refund reason must contain 10 to 1000 characters.",
      "INVALID_INPUT"
    );
  }
  if (!input.idempotencyKey.trim() || input.idempotencyKey.length > 200) {
    throw new WalletRefundError("Refund idempotency key is invalid.", "INVALID_INPUT");
  }

  return db.$transaction(async (tx) => {
    const wallet = await lockWalletAccount(tx, input.userId, { requireActive: true });
    const duplicate = await tx.walletRefundRequest.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (duplicate) {
      if (
        duplicate.requestedByUserId !== input.userId ||
        duplicate.fundingLotId !== input.fundingLotId ||
        !duplicate.amountRequestedBdt.equals(amount)
      ) {
        throw new WalletRefundError(
          "Refund idempotency key was reused with different input.",
          "CONFLICT"
        );
      }
      return { request: duplicate, duplicate: true };
    }

    await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "billing"."WalletFundingLot"
      WHERE "id" = ${input.fundingLotId}
        AND "walletAccountId" = ${wallet.id}
      FOR UPDATE
    `;
    const lot = await tx.walletFundingLot.findFirst({
      where: { id: input.fundingLotId, walletAccountId: wallet.id },
      include: { paymentTransaction: true },
    });
    if (!lot) throw new WalletRefundError("Funding lot not found.", "NOT_FOUND");
    assertActiveTopUp(lot);

    const activeRequest = await tx.walletRefundRequest.findFirst({
      where: {
        fundingLotId: lot.id,
        status: { in: ["requested", "approved", "processing"] },
      },
      select: { id: true },
    });
    if (activeRequest) {
      throw new WalletRefundError(
        "A refund request is already active for this top-up.",
        "CONFLICT"
      );
    }

    let eligibleAmount: Prisma.Decimal;
    try {
      eligibleAmount = assertRefundAmountEligible(refundableAmount(lot), amount);
    } catch (error) {
      throw new WalletRefundError(
        error instanceof Error ? error.message : "Refund amount is not eligible.",
        "NOT_ELIGIBLE"
      );
    }

    const request = await tx.walletRefundRequest.create({
      data: {
        walletAccountId: wallet.id,
        fundingLotId: lot.id,
        paymentTransactionId: lot.paymentTransactionId,
        requestedByUserId: input.userId,
        amountRequestedBdt: eligibleAmount,
        status: "requested",
        reason,
        idempotencyKey: input.idempotencyKey,
      },
    });
    return { request, duplicate: false };
  });
}

export type WalletRefundAction =
  | "approve"
  | "reject"
  | "processing"
  | "complete"
  | "fail";

export async function reviewWalletRefund(input: {
  requestId: string;
  action: WalletRefundAction;
  adminUserId: string;
  adminNote?: string;
  externalReference?: string;
  evidence?: Prisma.InputJsonValue;
}) {
  const adminNote = input.adminNote?.trim() || null;
  if (["reject", "fail"].includes(input.action) && (!adminNote || adminNote.length < 3)) {
    throw new WalletRefundError(
      "A reason is required to reject or fail a refund.",
      "INVALID_INPUT"
    );
  }
  if (input.action === "complete" && !input.externalReference?.trim()) {
    throw new WalletRefundError(
      "EPS refund reference is required to complete the refund.",
      "INVALID_INPUT"
    );
  }
  if (input.action === "complete" && !input.evidence) {
    throw new WalletRefundError(
      "Evidence of the completed EPS refund is required.",
      "INVALID_INPUT"
    );
  }

  return db.$transaction(async (tx) => {
    const { wallet, request, lot } = await lockRefundContext(tx, input.requestId);
    if (request.status === "completed" || request.status === "rejected" || request.status === "failed") {
      throw new WalletRefundError(`Refund request is already ${request.status}.`, "CONFLICT");
    }

    if (input.action === "reject") {
      if (request.status !== "requested") {
        throw new WalletRefundError("Only a new refund request can be rejected.", "CONFLICT");
      }
      return tx.walletRefundRequest.update({
        where: { id: request.id },
        data: {
          status: "rejected",
          reviewedByUserId: input.adminUserId,
          reviewedAt: new Date(),
          adminNote,
        },
      });
    }

    if (input.action === "approve") {
      if (request.status !== "requested") {
        throw new WalletRefundError("Only a new refund request can be approved.", "CONFLICT");
      }
      assertActiveTopUp(lot);
      const amount = request.amountRequestedBdt;
      try {
        assertRefundAmountEligible(refundableAmount(lot), amount);
      } catch (error) {
        throw new WalletRefundError(
          error instanceof Error ? error.message : "Refund is no longer eligible.",
          "NOT_ELIGIBLE"
        );
      }
      if (wallet.status !== "active" || wallet.availableBalanceBdt.lt(amount)) {
        throw new WalletRefundError(
          "Wallet no longer has enough available balance for this refund.",
          "INSUFFICIENT_BALANCE"
        );
      }

      const availableAfter = wallet.availableBalanceBdt.minus(amount);
      const reservedAfter = wallet.reservedBdt.plus(amount);
      const idempotencyKey = `wallet_refund_reserve:${request.id}`;
      await tx.walletAccount.update({
        where: { id: wallet.id },
        data: {
          availableBalanceBdt: availableAfter,
          reservedBdt: reservedAfter,
        },
      });
      await tx.walletFundingLot.update({
        where: { id: lot.id },
        data: { refundReservedBdt: lot.refundReservedBdt.plus(amount) },
      });
      await tx.walletLedgerEntry.create({
        data: {
          walletAccountId: wallet.id,
          eventType: "refund_reserved",
          amountBdt: "0",
          availableBalanceAfterBdt: availableAfter,
          reservedBalanceAfterBdt: reservedAfter,
          idempotencyKey,
          referenceType: "wallet_refund_request",
          referenceId: request.id,
          actorUserId: input.adminUserId,
          description: "Wallet balance reserved for manual EPS refund",
        },
      });

      return tx.walletRefundRequest.update({
        where: { id: request.id },
        data: {
          status: "approved",
          amountApprovedBdt: amount,
          executionMode: "manual_eps",
          reviewedByUserId: input.adminUserId,
          reviewedAt: new Date(),
          adminNote,
        },
      });
    }

    if (input.action === "processing") {
      if (request.status !== "approved") {
        throw new WalletRefundError("Only an approved refund can be processed.", "CONFLICT");
      }
      return tx.walletRefundRequest.update({
        where: { id: request.id },
        data: { status: "processing", adminNote: adminNote ?? request.adminNote },
      });
    }

    const amount = request.amountApprovedBdt;
    if (!amount || !amount.gt(0)) {
      throw new WalletRefundError("Approved refund amount is missing.", "CONFLICT");
    }

    if (input.action === "complete") {
      if (request.status !== "processing") {
        throw new WalletRefundError(
          "Mark the refund as processing before confirming EPS completion.",
          "CONFLICT"
        );
      }
      if (lot.refundReservedBdt.lt(amount) || wallet.reservedBdt.lt(amount)) {
        throw new WalletRefundError("Reserved refund balance is inconsistent.", "CONFLICT");
      }
      const reservedAfter = wallet.reservedBdt.minus(amount);
      await tx.walletAccount.update({
        where: { id: wallet.id },
        data: { reservedBdt: reservedAfter },
      });
      await tx.walletFundingLot.update({
        where: { id: lot.id },
        data: {
          refundReservedBdt: lot.refundReservedBdt.minus(amount),
          refundedBdt: lot.refundedBdt.plus(amount),
        },
      });
      const ledger = await tx.walletLedgerEntry.create({
        data: {
          walletAccountId: wallet.id,
          eventType: "cash_refund",
          amountBdt: amount.negated(),
          availableBalanceAfterBdt: wallet.availableBalanceBdt,
          reservedBalanceAfterBdt: reservedAfter,
          idempotencyKey: `wallet_refund_complete:${request.id}`,
          referenceType: "wallet_refund_request",
          referenceId: request.id,
          actorUserId: input.adminUserId,
          description: "EPS refund confirmed by administrator",
          metadata: {
            executionMode: "manual_eps",
            externalReference: input.externalReference!.trim(),
          },
        },
      });
      return tx.walletRefundRequest.update({
        where: { id: request.id },
        data: {
          status: "completed",
          refundLedgerEntryId: ledger.id,
          externalReference: input.externalReference!.trim(),
          evidence: input.evidence,
          completedAt: new Date(),
          adminNote: adminNote ?? request.adminNote,
        },
      });
    }

    if (input.action === "fail") {
      if (!["approved", "processing"].includes(request.status)) {
        throw new WalletRefundError("Only an approved or processing refund can fail.", "CONFLICT");
      }
      if (lot.refundReservedBdt.lt(amount) || wallet.reservedBdt.lt(amount)) {
        throw new WalletRefundError("Reserved refund balance is inconsistent.", "CONFLICT");
      }
      const availableAfter = wallet.availableBalanceBdt.plus(amount);
      const reservedAfter = wallet.reservedBdt.minus(amount);
      await tx.walletAccount.update({
        where: { id: wallet.id },
        data: {
          availableBalanceBdt: availableAfter,
          reservedBdt: reservedAfter,
        },
      });
      await tx.walletFundingLot.update({
        where: { id: lot.id },
        data: { refundReservedBdt: lot.refundReservedBdt.minus(amount) },
      });
      const ledger = await tx.walletLedgerEntry.create({
        data: {
          walletAccountId: wallet.id,
          eventType: "refund_release",
          amountBdt: "0",
          availableBalanceAfterBdt: availableAfter,
          reservedBalanceAfterBdt: reservedAfter,
          idempotencyKey: `wallet_refund_release:${request.id}`,
          referenceType: "wallet_refund_request",
          referenceId: request.id,
          actorUserId: input.adminUserId,
          description: "Wallet refund reserve released after EPS refund failure",
          metadata: { reason: adminNote },
        },
      });
      return tx.walletRefundRequest.update({
        where: { id: request.id },
        data: {
          status: "failed",
          refundLedgerEntryId: ledger.id,
          failureReason: adminNote,
          adminNote,
        },
      });
    }

    throw new WalletRefundError("Unsupported refund action.", "INVALID_INPUT");
  });
}
