import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { finalizePayment } from "@/lib/services/payments";
import {
  buildEpsMetadata,
  isEpsAmountMatch,
  isEpsConfigured,
  verifyEpsTransaction,
} from "@/lib/services/eps";

export async function POST(req: Request) {
  if (!isEpsConfigured("production")) {
    return NextResponse.json(
      { error: "EPS production credentials are not configured." },
      { status: 503 }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await req.json();
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return NextResponse.json({ error: "Invalid IPN body." }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid IPN body." }, { status: 400 });
  }

  const transactionId =
    body.merchantTransactionId ??
    body.MerchantTransactionId ??
    body.tran_id;
  if (
    typeof transactionId !== "string" ||
    !/^\d{10,25}$/.test(transactionId)
  ) {
    return NextResponse.json(
      { error: "Invalid merchant transaction ID." },
      { status: 400 }
    );
  }

  try {
    const tx = await db.paymentTransaction.findUnique({
      where: { sessionId: transactionId },
    });
    if (!tx || tx.gateway !== "eps") {
      return NextResponse.json({ error: "Transaction not found." }, { status: 404 });
    }

    if (tx.paymentStatus === "paid") {
      return NextResponse.json({ status: "OK", message: "Already verified." });
    }

    const verification = await verifyEpsTransaction(
      transactionId,
      "production"
    );
    const metadata = {
      ...(typeof tx.metadata === "object" &&
      tx.metadata !== null &&
      !Array.isArray(tx.metadata)
        ? tx.metadata
        : {}),
      ...buildEpsMetadata(verification.raw),
    };

    if (verification.status === "complete") {
      if (!isEpsAmountMatch(verification.raw.TotalAmount, tx.amount)) {
        await db.paymentTransaction.update({
          where: { id: tx.id },
          data: {
            status: "failed",
            paymentStatus: "failed",
            failureReason: "EPS verified an amount that does not match the order.",
            failureCode: "EPS_AMOUNT_MISMATCH",
            metadata,
          },
        });
        return NextResponse.json(
          { error: "Verified transaction amount does not match." },
          { status: 409 }
        );
      }

      await finalizePayment({
        sessionId: transactionId,
        status: "complete",
        paymentStatus: "paid",
        amount: tx.amount,
        currency: tx.currency,
        gateway: "eps",
        metadata: buildEpsMetadata(verification.raw),
      });
      return NextResponse.json({ status: "OK", message: "Payment verified." });
    }

    if (
      verification.status === "failed" ||
      verification.status === "cancelled"
    ) {
      await db.paymentTransaction.update({
        where: { id: tx.id },
        data: {
          status: verification.status,
          paymentStatus: verification.status,
          metadata,
        },
      });
    }

    return NextResponse.json({
      status: "OK",
      message: "Transaction status checked.",
    });
  } catch (error) {
    console.error("[EPS_IPN_VERIFY_ERROR]", error);
    return NextResponse.json({ error: "EPS transaction verification failed." }, { status: 502 });
  }
}
