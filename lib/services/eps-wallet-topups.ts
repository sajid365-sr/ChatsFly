import "server-only";

import { Prisma } from "@prisma/client";

import { db } from "@/lib/core/db";
import {
  buildEpsMetadata,
  isEpsAmountMatch,
  verifyEpsTransaction,
  type EpsEnvironment,
} from "@/lib/services/eps";
import {
  creditVerifiedWalletTopUp,
  WalletTopUpConflictError,
  WalletTopUpNotFoundError,
} from "@/lib/services/wallet-topups";

export type EpsWalletTopUpStatus = "paid" | "failed" | "cancelled" | "pending";

export interface EpsWalletTopUpVerification {
  paymentStatus: EpsWalletTopUpStatus;
  userId?: string;
  amountBdt?: string;
  availableBalanceBdt?: string;
  duplicate?: boolean;
}

function isJsonObject(value: Prisma.JsonValue | null): value is Prisma.JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function remoteTransactionId(raw: Record<string, unknown>): string | null {
  const value =
    raw.MerchantTransactionId ??
    raw.merchantTransactionId ??
    raw.merchantTransactionID;
  return typeof value === "string" ? value : null;
}

function remoteAmount(raw: Record<string, unknown>): string | number | null {
  const value = raw.TotalAmount ?? raw.totalAmount ?? raw.amount;
  return typeof value === "string" || typeof value === "number" ? value : null;
}

export async function verifyAndCreditEpsWalletTopUp(input: {
  sessionId: string;
  userId?: string;
  environment: EpsEnvironment;
}): Promise<EpsWalletTopUpVerification> {
  const payment = await db.paymentTransaction.findFirst({
    where: {
      sessionId: input.sessionId,
      gateway: "eps",
      kind: "wallet_topup",
      ...(input.userId ? { userId: input.userId } : {}),
    },
  });
  if (!payment) throw new WalletTopUpNotFoundError();

  if (payment.paymentStatus === "paid") {
    const wallet = await db.walletAccount.findUnique({
      where: { userId: payment.userId },
      select: { availableBalanceBdt: true },
    });
    return {
      paymentStatus: "paid",
      userId: payment.userId,
      amountBdt: payment.amountBdt?.toFixed(2),
      availableBalanceBdt: wallet?.availableBalanceBdt.toFixed(8),
      duplicate: true,
    };
  }

  if (payment.paymentStatus === "failed" || payment.paymentStatus === "cancelled") {
    return { paymentStatus: payment.paymentStatus };
  }

  const verification = await verifyEpsTransaction(input.sessionId, input.environment);
  const returnedId = remoteTransactionId(verification.raw);
  if (returnedId !== input.sessionId) {
    throw new WalletTopUpConflictError(
      "EPS verification response did not match the merchant transaction."
    );
  }

  const metadata = {
    ...(isJsonObject(payment.metadata) ? payment.metadata : {}),
    ...buildEpsMetadata(verification.raw),
  } satisfies Prisma.InputJsonObject;

  if (verification.status === "complete") {
    const amount = remoteAmount(verification.raw);
    if (
      !payment.amountBdt ||
      amount === null ||
      !isEpsAmountMatch(amount, payment.amountBdt.toNumber())
    ) {
      await db.paymentTransaction.updateMany({
        where: { id: payment.id, paymentStatus: { not: "paid" } },
        data: {
          status: "failed",
          paymentStatus: "failed",
          failureReason: "EPS verified an amount that does not match the order.",
          failureCode: "EPS_AMOUNT_MISMATCH",
          metadata,
        },
      });
      return { paymentStatus: "failed" };
    }

    const result = await creditVerifiedWalletTopUp({
      sessionId: input.sessionId,
      verifiedAmountBdt: amount,
      verificationMetadata: metadata,
    });
    const wallet = await db.walletAccount.findUnique({
      where: { userId: payment.userId },
      select: { availableBalanceBdt: true },
    });
    return {
      paymentStatus: "paid",
      userId: payment.userId,
      amountBdt: result.amountBdt,
      availableBalanceBdt: wallet?.availableBalanceBdt.toFixed(8),
      duplicate: result.duplicate,
    };
  }

  if (verification.status === "failed" || verification.status === "cancelled") {
    await db.paymentTransaction.updateMany({
      where: { id: payment.id, paymentStatus: { not: "paid" } },
      data: {
        status: verification.status,
        paymentStatus: verification.status,
        metadata,
      },
    });
    return { paymentStatus: verification.status };
  }

  await db.paymentTransaction.updateMany({
    where: { id: payment.id, paymentStatus: { not: "paid" } },
    data: { metadata },
  });
  return { paymentStatus: "pending" };
}
