import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/core/admin-auth";
import {
  createEpsTransactionId,
  initiateEpsCheckout,
  isEpsConfigured,
} from "@/lib/services/eps";

const SANDBOX_TEST_AMOUNT = 1;

export async function POST(req: Request) {
  try {
    const authResult = await requireAdminApi();
    if (authResult instanceof NextResponse) return authResult;

    if (!isEpsConfigured("sandbox")) {
      return NextResponse.json(
        {
          error: "EPS sandbox credentials are not configured.",
          code: "EPS_SANDBOX_NOT_CONFIGURED",
        },
        { status: 503 }
      );
    }

    const merchantTransactionId = createEpsTransactionId();
    const callbackUrl = new URL(
      "/api/admin/billing/eps/sandbox-return",
      new URL(req.url).origin
    );
    callbackUrl.searchParams.set("merchantTransactionId", merchantTransactionId);

    const checkout = await initiateEpsCheckout(
      {
        tranId: merchantTransactionId,
        amount: SANDBOX_TEST_AMOUNT,
        customerName: authResult.user.name || "ChatsFly Admin",
        customerEmail: authResult.user.email,
        customerPhone: "N/A",
        successUrl: callbackUrl.toString(),
        failUrl: callbackUrl.toString(),
        cancelUrl: callbackUrl.toString(),
        productName: "ChatsFly EPS Sandbox Test",
        productCategory: "Test",
      },
      "sandbox"
    );

    return NextResponse.json({
      url: checkout.gatewayUrl,
      merchantTransactionId,
    });
  } catch (error) {
    console.error("[ADMIN_EPS_SANDBOX_CHECKOUT]", error);
    return NextResponse.json(
      { error: "Could not start the EPS sandbox test." },
      { status: 502 }
    );
  }
}
