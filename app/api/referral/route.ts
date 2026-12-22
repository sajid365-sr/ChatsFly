import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json(
    { error: "Referral history is available through account data export.", code: "REFERRALS_RETIRED" },
    { status: 410 },
  );
}
