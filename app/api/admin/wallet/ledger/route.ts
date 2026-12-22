import { NextResponse } from "next/server";

import { requireAdminApi } from "@/lib/core/admin-auth";
import { db } from "@/lib/core/db";

export async function GET(req: Request) {
  try {
    const admin = await requireAdminApi();
    if (admin instanceof NextResponse) return admin;

    const url = new URL(req.url);
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") ?? 50)));
    const userId = url.searchParams.get("userId")?.trim();
    const eventType = url.searchParams.get("eventType")?.trim();
    if (!Number.isSafeInteger(page) || !Number.isSafeInteger(limit)) {
      return NextResponse.json({ error: "Invalid ledger pagination." }, { status: 400 });
    }

    const where = {
      ...(eventType ? { eventType } : {}),
      ...(userId ? { walletAccount: { is: { userId } } } : {}),
    };
    const [entries, total] = await Promise.all([
      db.walletLedgerEntry.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
        include: {
          walletAccount: {
            select: {
              user: { select: { userId: true, name: true, email: true } },
            },
          },
          usageSettlement: {
            select: { provider: true, modelId: true, costSource: true, status: true },
          },
        },
      }),
      db.walletLedgerEntry.count({ where }),
    ]);

    return NextResponse.json({
      page,
      limit,
      total,
      entries: entries.map((entry) => ({
        id: entry.id,
        eventType: entry.eventType,
        amountBdt: entry.amountBdt.toFixed(8),
        availableBalanceAfterBdt: entry.availableBalanceAfterBdt.toFixed(8),
        reservedBalanceAfterBdt: entry.reservedBalanceAfterBdt.toFixed(8),
        referenceType: entry.referenceType,
        referenceId: entry.referenceId,
        description: entry.description,
        actorUserId: entry.actorUserId,
        createdAt: entry.createdAt.toISOString(),
        merchant: entry.walletAccount.user,
        usage: entry.usageSettlement,
      })),
    });
  } catch (error) {
    console.error("[ADMIN_WALLET_LEDGER_GET]", error);
    return NextResponse.json({ error: "Wallet ledger could not be loaded." }, { status: 500 });
  }
}
