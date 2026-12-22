import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { getAndSyncUser } from "@/lib/core/auth";

export async function GET() {
  try {
    const user = await getAndSyncUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const transactions = await db.paymentTransaction.findMany({
      where: { userId: user.userId, kind: "wallet_topup" },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(
      transactions.map((transaction) => ({
        ...transaction,
        amount: transaction.amountBdt?.toFixed(2) ?? String(transaction.amount),
        amountBdt: transaction.amountBdt?.toFixed(8) ?? null,
      }))
    );
  } catch (error) {
    console.error("[PAYMENTS_HISTORY_GET]", error);
    return NextResponse.json({ error: "Internal Error" }, { status: 500 });
  }
}
export async function DELETE() {
  return NextResponse.json(
    { error: "Wallet financial history cannot be deleted." },
    { status: 405 }
  );
}
