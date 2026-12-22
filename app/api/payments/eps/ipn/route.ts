import { NextResponse } from "next/server";

import { getAppEnv } from "@/lib/core/env";
import { isEpsConfigured, type EpsEnvironment } from "@/lib/services/eps";
import { verifyAndCreditEpsWalletTopUp } from "@/lib/services/eps-wallet-topups";
import { notifyWalletTopUpPaid } from "@/lib/services/wallet-notifications";
import {
  WalletTopUpConflictError,
  WalletTopUpNotFoundError,
} from "@/lib/services/wallet-topups";

function getEpsEnvironment(): EpsEnvironment {
  return getAppEnv() === "production" ? "production" : "sandbox";
}

export async function POST(req: Request) {
  const environment = getEpsEnvironment();
  if (!isEpsConfigured(environment)) {
    return NextResponse.json(
      { error: `EPS ${environment} credentials are not configured.` },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid IPN body." }, { status: 400 });
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid IPN body." }, { status: 400 });
  }

  const values = body as Record<string, unknown>;
  const sessionId =
    values.merchantTransactionId ??
    values.MerchantTransactionId ??
    values.tran_id;
  if (typeof sessionId !== "string" || !/^\d{10,25}$/.test(sessionId)) {
    return NextResponse.json(
      { error: "Invalid merchant transaction ID." },
      { status: 400 }
    );
  }

  try {
    const result = await verifyAndCreditEpsWalletTopUp({
      sessionId,
      environment,
    });
    if (
      result.paymentStatus === "paid" &&
      !result.duplicate &&
      result.userId &&
      result.amountBdt
    ) {
      await notifyWalletTopUpPaid({
        userId: result.userId,
        amountBdt: result.amountBdt,
        reference: sessionId,
      });
    }
    return NextResponse.json({
      status: "OK",
      payment_status: result.paymentStatus,
      duplicate: result.duplicate ?? false,
    });
  } catch (error) {
    if (error instanceof WalletTopUpNotFoundError) {
      return NextResponse.json({ error: "Transaction not found." }, { status: 404 });
    }
    if (error instanceof WalletTopUpConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("[EPS_WALLET_TOPUP_IPN_ERROR]", error);
    return NextResponse.json(
      { error: "EPS transaction verification failed." },
      { status: 502 }
    );
  }
}
