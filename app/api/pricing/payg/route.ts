import { NextResponse } from "next/server";

import {
  WALLET_MINIMUM_TOP_UP_BDT,
} from "@/lib/domain/wallet-billing";

export async function GET() {
  return NextResponse.json({
    currency: "BDT",
    minimumTopUpBdt: String(WALLET_MINIMUM_TOP_UP_BDT),
  });
}
