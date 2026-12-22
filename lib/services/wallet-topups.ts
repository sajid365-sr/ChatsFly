import "server-only";

import { Prisma } from "@prisma/client";

import { db } from "@/lib/core/db";

export class WalletTopUpNotFoundError extends Error {
  constructor() {
    super("Wallet top-up transaction was not found.");
    this.name = "WalletTopUpNotFoundError";
  }
}

export class WalletTopUpConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WalletTopUpConflictError";
  }
}

function toVerifiedAmount(value: string | number | Prisma.Decimal): Prisma.Decimal {
  let amount: Prisma.Decimal;
  try {
    amount = new Prisma.Decimal(value);
  } catch {
    throw new RangeError("Verified EPS amount is invalid.");
  }

  if (!amount.isFinite() || !amount.gt(0)) {
    throw new RangeError("Verified EPS amount must be positive and use paisa precision.");
  }
  const paisaAmount = amount.toDecimalPlaces(2);
  if (!amount.equals(paisaAmount)) {
    throw new RangeError("Verified EPS amount must be positive and use paisa precision.");
  }

  return paisaAmount;
}

function asJsonObject(value: Prisma.JsonValue | null): Prisma.InputJsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Prisma.InputJsonObject)
    : {};
}

export async function creditVerifiedWalletTopUp(input: {
  sessionId: string;
  verifiedAmountBdt: string | number | Prisma.Decimal;
  verificationMetadata?: Prisma.InputJsonObject;
}) {
  const verifiedAmount = toVerifiedAmount(input.verifiedAmountBdt);

  return db.$transaction(async (tx) => {
    const lockedTransactions = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "billing"."PaymentTransaction"
      WHERE "sessionId" = ${input.sessionId}
      FOR UPDATE
    `;
    if (!lockedTransactions[0]) throw new WalletTopUpNotFoundError();

    const payment = await tx.paymentTransaction.findUnique({
      where: { sessionId: input.sessionId },
    });
    if (!payment) throw new WalletTopUpNotFoundError();

    if (
      payment.gateway !== "eps" ||
      payment.kind !== "wallet_topup" ||
      payment.currency.toUpperCase() !== "BDT" ||
      !payment.amountBdt
    ) {
      throw new WalletTopUpConflictError("Transaction is not a valid EPS Wallet top-up.");
    }

    if (!payment.amountBdt.equals(verifiedAmount)) {
      throw new WalletTopUpConflictError("Verified EPS amount does not match the Wallet top-up.");
    }

    if (payment.paymentStatus === "paid") {
      return {
        credited: false,
        duplicate: true,
        amountBdt: payment.amountBdt.toFixed(2),
      };
    }

    if (payment.status !== "pending" || payment.grantedAt) {
      throw new WalletTopUpConflictError("Wallet top-up is not in a payable state.");
    }

    const wallet = await tx.walletAccount.upsert({
      where: { userId: payment.userId },
      create: { userId: payment.userId },
      update: {},
    });

    await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "billing"."WalletAccount"
      WHERE "id" = ${wallet.id}
      FOR UPDATE
    `;
    const lockedWallet = await tx.walletAccount.findUniqueOrThrow({
      where: { id: wallet.id },
    });
    if (lockedWallet.status !== "active" || lockedWallet.currency !== "BDT") {
      throw new WalletTopUpConflictError("Wallet is not active for BDT funding.");
    }

    const idempotencyKey = `wallet_topup:${payment.id}`;
    const existingLedgerEntry = await tx.walletLedgerEntry.findUnique({
      where: { idempotencyKey },
    });
    if (existingLedgerEntry) {
      throw new WalletTopUpConflictError(
        "Wallet top-up ledger exists without a completed payment."
      );
    }

    const balanceAfter = lockedWallet.availableBalanceBdt.plus(payment.amountBdt);
    const now = new Date();
    const ledgerEntry = await tx.walletLedgerEntry.create({
      data: {
        walletAccountId: lockedWallet.id,
        eventType: "topup",
        amountBdt: payment.amountBdt,
        availableBalanceAfterBdt: balanceAfter,
        reservedBalanceAfterBdt: lockedWallet.reservedBdt,
        idempotencyKey,
        referenceType: "payment_transaction",
        referenceId: payment.id,
        description: "Verified EPS Wallet top-up",
        metadata: { gateway: "eps" },
      },
    });

    await tx.walletFundingLot.create({
      data: {
        walletAccountId: lockedWallet.id,
        paymentTransactionId: payment.id,
        creditLedgerEntryId: ledgerEntry.id,
        sourceType: "eps_topup",
        fundedBdt: payment.amountBdt,
        refundable: true,
      },
    });

    const updatedWallet = await tx.walletAccount.update({
      where: { id: lockedWallet.id },
      data: { availableBalanceBdt: balanceAfter },
      select: { availableBalanceBdt: true },
    });

    await tx.paymentTransaction.update({
      where: { id: payment.id },
      data: {
        status: "complete",
        paymentStatus: "paid",
        completedAt: now,
        grantedAt: now,
        grantedKind: "wallet_topup",
        metadata: {
          ...asJsonObject(payment.metadata),
          ...(input.verificationMetadata ?? {}),
          wallet_topup_credited_at: now.toISOString(),
        },
      },
    });

    return {
      credited: true,
      duplicate: false,
      amountBdt: payment.amountBdt.toFixed(2),
      availableBalanceBdt: updatedWallet.availableBalanceBdt.toFixed(8),
    };
  });
}
