import { NextResponse } from "next/server";

import { getAndSyncUser } from "@/lib/core/auth";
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
  try {
    const user = await getAndSyncUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }

    const sessionId =
      typeof body === "object" &&
      body !== null &&
      !Array.isArray(body) &&
      typeof (body as Record<string, unknown>).tran_id === "string"
        ? (body as Record<string, string>).tran_id
        : null;
    if (!sessionId) {
      return NextResponse.json({ error: "Transaction ID is required." }, { status: 400 });
    }

    const environment = getEpsEnvironment();
    if (!isEpsConfigured(environment)) {
      return NextResponse.json(
        { error: `EPS ${environment} credentials are not configured.` },
        { status: 503 }
      );
    }

    const result = await verifyAndCreditEpsWalletTopUp({
      sessionId,
      userId: user.userId,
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
      payment_status: result.paymentStatus,
      amount_bdt: result.amountBdt,
      wallet_balance_bdt: result.availableBalanceBdt,
      duplicate: result.duplicate ?? false,
    });
  } catch (error) {
    if (error instanceof WalletTopUpNotFoundError) {
      return NextResponse.json({ error: "Transaction not found." }, { status: 404 });
    }
    if (error instanceof WalletTopUpConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("[EPS_WALLET_TOPUP_VERIFY_ERROR]", error);
    return NextResponse.json(
      { error: "EPS payment status could not be verified." },
      { status: 502 }
    );
  }
}
