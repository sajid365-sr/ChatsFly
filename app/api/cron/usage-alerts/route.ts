import { NextResponse } from "next/server";

import { isFeatureEnabled } from "@/lib/core/feature-flags";
import { timingSafeEqualString } from "@/lib/core/timing-safe";
import { processWalletLowBalanceAlerts } from "@/lib/services/wallet-alerts";

/** Daily Wallet low-balance notification scan. Legacy credit and renewal alerts are retired. */
export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    console.error("[CRON_WALLET_ALERTS] CRON_SECRET is not configured.");
    return NextResponse.json({ error: "Cron is not configured." }, { status: 503 });
  }
  if (!timingSafeEqualString(req.headers.get("authorization"), `Bearer ${cronSecret}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    if (!(await isFeatureEnabled("payg_wallet_billing"))) {
      return NextResponse.json({
        success: true,
        walletBillingEnabled: false,
        scanned: 0,
        appAlerts: 0,
        emailsSent: 0,
      });
    }

    const result = await processWalletLowBalanceAlerts();
    return NextResponse.json({
      success: true,
      walletBillingEnabled: true,
      ...result,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[CRON_WALLET_ALERTS]", error);
    return NextResponse.json({ error: "Internal Error" }, { status: 500 });
  }
}
