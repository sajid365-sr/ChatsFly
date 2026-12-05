import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/core/db";
import {
  buildEpsMetadata,
  isEpsAmountMatch,
  isEpsConfigured,
  verifyEpsTransaction,
} from "@/lib/services/eps";

/**
 * EPS Cancel / Fail redirect handler
 * ─────────────────────────────────────────────────────────────────────────────
 * EPS payment fail বা cancel হলে এই endpoint-এ redirect করে।
 *
 * Query params (EPS পাঠায়):
 *   - tran_id: আমাদের transaction ID (sessionId)
 *   - reason: "fail" | "cancel"
 */
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const tranId =
      searchParams.get("tran_id") ||
      searchParams.get("transaction_id") ||
      searchParams.get("invoice");
    const { userId } = await auth();

    if (!tranId && !userId) {
      return NextResponse.redirect(
        new URL("/dashboard/payment/history", req.url)
      );
    }

    if (!tranId) {
      return NextResponse.redirect(
        new URL("/dashboard/payment/history", req.url)
      );
    }

    const tx = await db.paymentTransaction.findFirst({
      where: {
        sessionId: tranId,
        ...(userId ? { userId } : {}),
      },
    });

    let resultStatus: "complete" | "failed" | "cancelled" | "pending" = "pending";
    if (
      tx &&
      (tx.status === "pending" || tx.paymentStatus === "initiated") &&
      isEpsConfigured("production")
    ) {
      try {
        const verification = await verifyEpsTransaction(tranId, "production");
        resultStatus = verification.status;
        const metadata = {
          ...(isJsonObject(tx.metadata) ? tx.metadata : {}),
          ...buildEpsMetadata(verification.raw),
        };

        if (
          verification.status === "complete" &&
          isEpsAmountMatch(verification.raw.TotalAmount, tx.amount)
        ) {
          const successUrl = new URL("/dashboard/payment/success", req.url);
          successUrl.searchParams.set("gateway", "eps");
          successUrl.searchParams.set("tran_id", tranId);
          return NextResponse.redirect(successUrl);
        }

        if (
          verification.status === "failed" ||
          verification.status === "cancelled" ||
          (verification.status === "complete" &&
            !isEpsAmountMatch(verification.raw.TotalAmount, tx.amount))
        ) {
          const status =
            verification.status === "complete" ? "failed" : verification.status;
          await db.paymentTransaction.update({
            where: { id: tx.id },
            data: {
              status,
              paymentStatus: status,
              ...(verification.status === "complete"
                ? {
                    failureReason:
                      "EPS verified an amount that does not match the order.",
                    failureCode: "EPS_AMOUNT_MISMATCH",
                  }
                : {}),
              metadata,
            },
          });
          resultStatus = status;
        }
      } catch (verificationError) {
        console.error("[EPS_CANCEL_VERIFY_ERROR]", verificationError);
      }
    }

    const historyUrl = new URL("/dashboard/payment/history", req.url);
    if (resultStatus === "cancelled") {
      historyUrl.searchParams.set("cancelled", "true");
    } else if (resultStatus === "failed") {
      historyUrl.searchParams.set("failed", "true");
    }
    if (tx) {
      console.log("[EPS_CANCEL] Callback checked:", tx.sessionId, resultStatus);
    }

    return NextResponse.redirect(
      historyUrl
    );
  } catch (error) {
    console.error("[EPS_CANCEL_ERROR]", error);
    return NextResponse.redirect(
      new URL("/dashboard/payment/history", req.url)
    );
  }
}

function isJsonObject(
  value: Prisma.JsonValue | null | undefined
): value is Prisma.JsonObject {
  return (
    typeof value === "object" && value !== null && !Array.isArray(value)
  );
}
