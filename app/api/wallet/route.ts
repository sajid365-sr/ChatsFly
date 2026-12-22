import { NextResponse } from "next/server";

import { getAndSyncUser } from "@/lib/core/auth";
import { db } from "@/lib/core/db";

export async function GET(req: Request) {
  try {
    const user = await getAndSyncUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const limit = Number(searchParams.get("limit") ?? 20);
    const offset = Number(searchParams.get("offset") ?? 0);
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      !Number.isSafeInteger(offset) ||
      offset < 0
    ) {
      return NextResponse.json({ error: "Invalid Wallet history pagination." }, { status: 400 });
    }

    const wallet = await db.walletAccount.findUnique({
      where: { userId: user.userId },
      include: {
        ledgerEntries: {
          orderBy: { createdAt: "desc" },
          take: limit,
          skip: offset,
          select: {
            id: true,
            eventType: true,
            amountBdt: true,
            availableBalanceAfterBdt: true,
            description: true,
            referenceType: true,
            referenceId: true,
            createdAt: true,
          },
        },
      },
    });
    const total = wallet
      ? await db.walletLedgerEntry.count({
          where: { walletAccountId: wallet.id },
        })
      : 0;

    return NextResponse.json({
      currency: "BDT",
      status: wallet?.status ?? "active",
      availableBalanceBdt: wallet?.availableBalanceBdt.toFixed(8) ?? "0.00000000",
      reservedBdt: wallet?.reservedBdt.toFixed(8) ?? "0.00000000",
      total,
      ledgerEntries: (wallet?.ledgerEntries ?? []).map((entry) => ({
        ...entry,
        amountBdt: entry.amountBdt.toFixed(8),
        availableBalanceAfterBdt: entry.availableBalanceAfterBdt.toFixed(8),
      })),
    });
  } catch (error) {
    console.error("[WALLET_GET]", error);
    return NextResponse.json({ error: "Wallet could not be loaded." }, { status: 500 });
  }
}
