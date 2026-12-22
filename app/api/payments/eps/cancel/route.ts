import { NextResponse } from "next/server";

import { getAppEnv } from "@/lib/core/env";
import { db } from "@/lib/core/db";
import { isEpsConfigured, type EpsEnvironment } from "@/lib/services/eps";
import { verifyAndCreditEpsWalletTopUp } from "@/lib/services/eps-wallet-topups";

function getEpsEnvironment(): EpsEnvironment {
  return getAppEnv() === "production" ? "production" : "sandbox";
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const sessionId =
    searchParams.get("tran_id") || searchParams.get("transaction_id");
  const returnUrl = new URL("/dashboard/payment", req.url);
  if (!sessionId) {
    return NextResponse.redirect(returnUrl);
  }

  try {
    const transaction = await db.paymentTransaction.findFirst({
      where: {
        sessionId,
        gateway: "eps",
        kind: "wallet_topup",
      },
      select: { paymentStatus: true },
    });
    if (!transaction) {
      return NextResponse.redirect(returnUrl);
    }

    if (transaction.paymentStatus === "paid") {
      const successUrl = new URL("/dashboard/payment/success", req.url);
      successUrl.searchParams.set("gateway", "eps");
      successUrl.searchParams.set("tran_id", sessionId);
      return NextResponse.redirect(successUrl);
    }

    const environment = getEpsEnvironment();
    if (isEpsConfigured(environment)) {
      const result = await verifyAndCreditEpsWalletTopUp({
        sessionId,
        environment,
      });
      if (result.paymentStatus === "paid") {
        const successUrl = new URL("/dashboard/payment/success", req.url);
        successUrl.searchParams.set("gateway", "eps");
        successUrl.searchParams.set("tran_id", sessionId);
        return NextResponse.redirect(successUrl);
      }
      if (result.paymentStatus === "cancelled") {
        returnUrl.searchParams.set("payment", "cancelled");
      } else if (result.paymentStatus === "failed") {
        returnUrl.searchParams.set("payment", "failed");
      }
    }
  } catch (error) {
    console.error("[EPS_WALLET_TOPUP_CANCEL_VERIFY_ERROR]", error);
    returnUrl.searchParams.set("payment", "pending");
  }

  return NextResponse.redirect(returnUrl);
}
