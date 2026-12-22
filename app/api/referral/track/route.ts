import { NextResponse } from "next/server";

export async function POST() {
  return NextResponse.json(
    { error: "Referral tracking has been retired.", code: "REFERRALS_RETIRED" },
    { status: 410 },
  );
}
