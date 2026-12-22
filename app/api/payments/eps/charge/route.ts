import { NextResponse } from "next/server";

import { getAndSyncUser } from "@/lib/core/auth";
import { getAppEnv } from "@/lib/core/env";
import { db } from "@/lib/core/db";
import { parseWalletTopUpAmount } from "@/lib/domain/wallet-billing";
import {
  createEpsTransactionId,
  initiateEpsCheckout,
  isEpsConfigured,
  type EpsEnvironment,
} from "@/lib/services/eps";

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

    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json(
        { error: "Enter a valid BDT top-up amount." },
        { status: 400 }
      );
    }

    const requestedAmount = (body as Record<string, unknown>).amount;
    if (typeof requestedAmount !== "string") {
      return NextResponse.json(
        { error: "Enter a valid BDT top-up amount." },
        { status: 400 }
      );
    }

    let amountBdt;
    try {
      amountBdt = parseWalletTopUpAmount(requestedAmount);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid top-up amount.";
      return NextResponse.json({ error: message }, { status: 400 });
    }

    const amountPaisa = amountBdt.mul(100).toNumber();
    if (
      !Number.isSafeInteger(amountPaisa) ||
      !Number.isFinite(amountBdt.toNumber())
    ) {
      return NextResponse.json(
        { error: "The requested amount exceeds the supported EPS amount range." },
        { status: 400 }
      );
    }

    const environment = getEpsEnvironment();
    if (!isEpsConfigured(environment)) {
      return NextResponse.json(
        { error: `EPS ${environment} credentials are not configured.` },
        { status: 503 }
      );
    }

    const origin = new URL(req.url).origin;
    const sessionId = createEpsTransactionId();
    await db.paymentTransaction.create({
      data: {
        sessionId,
        userId: user.userId,
        packageId: "wallet_topup_bdt",
        amount: amountBdt.toNumber(),
        amountBdt,
        currency: "BDT",
        gateway: "eps",
        kind: "wallet_topup",
        paymentStatus: "initiated",
        status: "pending",
        metadata: { purpose: "wallet_topup", environment },
      },
    });

    try {
      const checkout = await initiateEpsCheckout(
        {
          tranId: sessionId,
          amount: amountBdt.toNumber(),
          customerName: user.name || "User",
          customerEmail: user.email,
          customerPhone: "N/A",
          successUrl: `${origin}/dashboard/payment/success?gateway=eps&tran_id=${encodeURIComponent(sessionId)}`,
          failUrl: `${origin}/api/payments/eps/cancel?tran_id=${encodeURIComponent(sessionId)}&reason=fail`,
          cancelUrl: `${origin}/api/payments/eps/cancel?tran_id=${encodeURIComponent(sessionId)}&reason=cancel`,
          productName: "ChatsFly Wallet top-up",
          productCategory: "Wallet",
        },
        environment
      );

      return NextResponse.json({
        url: checkout.gatewayUrl,
        tran_id: sessionId,
        amount: amountBdt.toFixed(2),
        currency: "BDT",
      });
    } catch (error) {
      await db.paymentTransaction.update({
        where: { sessionId },
        data: {
          status: "failed",
          paymentStatus: "failed",
          failureReason:
            error instanceof Error ? error.message : "EPS initialization failed.",
        },
      });
      throw error;
    }
  } catch (error) {
    console.error("[EPS_WALLET_TOPUP_CHARGE_ERROR]", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "EPS checkout failed." },
      { status: 502 }
    );
  }
}
