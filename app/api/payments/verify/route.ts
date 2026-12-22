import { NextResponse } from "next/server";

import { POST as verifyWalletTopUp } from "@/app/api/payments/eps/verify/route";

export async function POST(req: Request) {
  try {
    const body: unknown = await req.json();
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }

    const values = body as Record<string, unknown>;
    const tranId =
      typeof values.tran_id === "string"
        ? values.tran_id
        : typeof values.id === "string"
          ? values.id
          : null;
    if (!tranId) {
      return NextResponse.json({ error: "Transaction ID is required." }, { status: 400 });
    }

    return await verifyWalletTopUp(
      new Request(req.url, {
        method: "POST",
        headers: req.headers,
        body: JSON.stringify({ tran_id: tranId }),
      })
    );
  } catch (error) {
    console.error("[PAYMENTS_VERIFY_ERROR]", error);
    return NextResponse.json(
      { error: "Wallet top-up status could not be verified." },
      { status: 500 }
    );
  }
}
