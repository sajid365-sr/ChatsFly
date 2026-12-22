import { NextResponse } from "next/server";

import { POST as chargeWalletTopUp } from "@/app/api/payments/eps/charge/route";

export async function POST(req: Request) {
  try {
    return await chargeWalletTopUp(req);
  } catch (error) {
    console.error("[PAYMENTS_CHARGE_ERROR]", error);
    return NextResponse.json({ error: "Wallet top-up could not be started." }, { status: 500 });
  }
}
