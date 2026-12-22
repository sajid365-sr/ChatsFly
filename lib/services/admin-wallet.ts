import "server-only";

import { Prisma } from "@prisma/client";

import {
  lockWalletAccount,
  WalletReservationConflictError,
} from "@/lib/services/wallet-usage-billing";
import { db } from "@/lib/core/db";

export class WalletAdminInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WalletAdminInputError";
  }
}

export interface AdjustWalletBalanceInput {
  userId: string;
  amountBdt: string;
  reason: string;
  actorUserId: string;
  idempotencyKey: string;
}

function parseAdjustmentAmount(value: string): Prisma.Decimal {
  let amount: Prisma.Decimal;
  try {
    amount = new Prisma.Decimal(value);
  } catch {
    throw new WalletAdminInputError("Adjustment amount must be a valid decimal.");
  }
  if (
    !amount.isFinite() ||
    amount.isZero() ||
    amount.decimalPlaces() > 8 ||
    amount.abs().gte("10000000000000000")
  ) {
    throw new WalletAdminInputError(
      "Adjustment amount must be non-zero and use at most 8 decimal places.",
    );
  }
  return amount;
}

function assertAdminReason(reason: string): void {
  if (reason.trim().length < 10 || reason.length > 1000) {
    throw new WalletAdminInputError("Admin adjustment reason must contain 10 to 1000 characters.");
  }
}

async function findAdjustment(tx: Prisma.TransactionClient, idempotencyKey: string, userId: string) {
  const entry = await tx.walletLedgerEntry.findUnique({
    where: { idempotencyKey: `admin_adjustment:${idempotencyKey}` },
    include: { walletAccount: { select: { userId: true } } },
  });
  if (!entry) return null;
  if (entry.walletAccount.userId !== userId) {
    throw new WalletReservationConflictError("Adjustment key is already associated with another account.");
  }
  return entry;
}

export async function adjustWalletBalance(input: AdjustWalletBalanceInput) {
  const amount = parseAdjustmentAmount(input.amountBdt);
  assertAdminReason(input.reason);
  if (!input.actorUserId.trim() || !input.idempotencyKey.trim() || input.idempotencyKey.length > 160) {
    throw new WalletAdminInputError("Admin actor and valid idempotency key are required.");
  }

  return db.$transaction(async (tx) => {
    const existing = await findAdjustment(tx, input.idempotencyKey, input.userId);
    if (existing) {
      return { ledgerEntryId: existing.id, availableBalanceBdt: existing.availableBalanceAfterBdt, duplicate: true };
    }

    const wallet = await lockWalletAccount(tx, input.userId);
    const afterLock = await findAdjustment(tx, input.idempotencyKey, input.userId);
    if (afterLock) {
      return { ledgerEntryId: afterLock.id, availableBalanceBdt: afterLock.availableBalanceAfterBdt, duplicate: true };
    }

    const availableAfter = wallet.availableBalanceBdt.plus(amount);
    if (availableAfter.isNegative() || availableAfter.gte("10000000000000000")) {
      throw new WalletAdminInputError(
        "Adjustment must keep available Wallet balance within its valid decimal range.",
      );
    }

    const ledger = await tx.walletLedgerEntry.create({
      data: {
        walletAccountId: wallet.id,
        eventType: "admin_adjustment",
        amountBdt: amount,
        availableBalanceAfterBdt: availableAfter,
        reservedBalanceAfterBdt: wallet.reservedBdt,
        idempotencyKey: `admin_adjustment:${input.idempotencyKey}`,
        referenceType: "admin_adjustment",
        referenceId: input.idempotencyKey,
        actorUserId: input.actorUserId,
        description: input.reason.trim(),
        metadata: { reason: input.reason.trim() },
      },
      select: { id: true },
    });

    if (amount.gt(0)) {
      await tx.walletFundingLot.create({
        data: {
          walletAccountId: wallet.id,
          creditLedgerEntryId: ledger.id,
          sourceType: "admin_adjustment",
          fundedBdt: amount,
          refundable: false,
        },
      });
    } else {
      let remaining = amount.abs();
      const lots = await tx.walletFundingLot.findMany({
        where: { walletAccountId: wallet.id },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      for (const lot of lots) {
        const spendable = lot.fundedBdt
          .minus(lot.spentBdt)
          .minus(lot.reservedBdt)
          .minus(lot.refundedBdt)
          .minus(lot.refundReservedBdt);
        if (!spendable.gt(0)) continue;
        const consumed = Prisma.Decimal.min(spendable, remaining);
        await tx.walletFundingLot.update({
          where: { id: lot.id },
          data: { spentBdt: { increment: consumed } },
        });
        remaining = remaining.minus(consumed);
        if (remaining.isZero()) break;
      }
      if (!remaining.isZero()) {
        throw new Error("Wallet funding lots do not cover the available balance adjustment.");
      }
    }

    const updatedWallet = await tx.walletAccount.update({
      where: { id: wallet.id },
      data: { availableBalanceBdt: availableAfter },
      select: { availableBalanceBdt: true },
    });
    return {
      ledgerEntryId: ledger.id,
      availableBalanceBdt: updatedWallet.availableBalanceBdt,
      duplicate: false,
    };
  });
}

export async function setWalletStatus(
  userId: string,
  status: "active" | "suspended",
  actorUserId: string,
  reason: string,
  idempotencyKey: string,
) {
  assertAdminReason(reason);
  if (!actorUserId.trim() || !idempotencyKey.trim() || idempotencyKey.length > 160) {
    throw new WalletAdminInputError("Admin actor and valid idempotency key are required.");
  }

  return db.$transaction(async (tx) => {
    const idempotency = `wallet_status:${idempotencyKey}`;
    const existing = await tx.walletLedgerEntry.findUnique({
      where: { idempotencyKey: idempotency },
      include: { walletAccount: { select: { userId: true } } },
    });
    if (existing) {
      if (existing.walletAccount.userId !== userId) {
        throw new WalletReservationConflictError("Status key is already associated with another account.");
      }
      return { status, duplicate: true };
    }

    const wallet = await lockWalletAccount(tx, userId);
    const afterLock = await tx.walletLedgerEntry.findUnique({
      where: { idempotencyKey: idempotency },
      include: { walletAccount: { select: { userId: true } } },
    });
    if (afterLock) {
      if (afterLock.walletAccount.userId !== userId) {
        throw new WalletReservationConflictError("Status key is already associated with another account.");
      }
      return { status, duplicate: true };
    }
    if (wallet.status === status) return { status: wallet.status, duplicate: true };

    await tx.walletAccount.update({ where: { id: wallet.id }, data: { status } });
    await tx.walletLedgerEntry.create({
      data: {
        walletAccountId: wallet.id,
        eventType: status === "suspended" ? "wallet_suspended" : "wallet_activated",
        amountBdt: new Prisma.Decimal(0),
        availableBalanceAfterBdt: wallet.availableBalanceBdt,
        reservedBalanceAfterBdt: wallet.reservedBdt,
        idempotencyKey: idempotency,
        referenceType: "wallet_status",
        referenceId: idempotencyKey,
        actorUserId,
        description: reason.trim(),
        metadata: { previousStatus: wallet.status, status, reason: reason.trim() },
      },
    });
    return { status, duplicate: false };
  });
}
