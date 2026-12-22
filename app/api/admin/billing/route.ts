import { NextResponse } from "next/server";

import { requireAdminApi } from "@/lib/core/admin-auth";

export async function POST() {
  const authResult = await requireAdminApi();
  if (authResult instanceof NextResponse) return authResult;

  return NextResponse.json(
    {
      error: "Legacy plan, credit, invoice, and payment actions are retired. Use Wallet Billing.",
      code: "LEGACY_BILLING_RETIRED",
    },
    { status: 410 },
  );
}
