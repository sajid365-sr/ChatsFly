import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/core/admin-auth";
import {
  isEpsAmountMatch,
  isEpsConfigured,
  verifyEpsTransaction,
} from "@/lib/services/eps";

function billingResultUrl(requestUrl: string, result: string): URL {
  const url = new URL("/admin/billing", requestUrl);
  url.searchParams.set("eps_sandbox_result", result);
  return url;
}

export async function GET(req: Request) {
  try {
    const authResult = await requireAdminApi();
    if (authResult instanceof NextResponse) return authResult;

    const requestUrl = new URL(req.url);
    const transactionId = requestUrl.searchParams.get("merchantTransactionId");
    if (!transactionId || !/^\d{10,25}$/.test(transactionId)) {
      return NextResponse.redirect(billingResultUrl(req.url, "error"));
    }

    if (!isEpsConfigured("sandbox")) {
      return NextResponse.redirect(
        billingResultUrl(req.url, "not_configured")
      );
    }

    const verification = await verifyEpsTransaction(transactionId, "sandbox");
    const result =
      verification.status === "complete" &&
      !isEpsAmountMatch(verification.raw.TotalAmount, 1)
        ? "amount_mismatch"
        : verification.status;
    return NextResponse.redirect(billingResultUrl(req.url, result));
  } catch (error) {
    console.error("[ADMIN_EPS_SANDBOX_RETURN]", error);
    return NextResponse.redirect(billingResultUrl(req.url, "error"));
  }
}
