import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";

import { getAndSyncUser } from "@/lib/core/auth";
import { db } from "@/lib/core/db";
import { WALLET_USAGE_WINDOW_DAYS } from "@/lib/domain/wallet-alert-policy";

export async function GET() {
  try {
    const user = await getAndSyncUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const wallet = await db.walletAccount.findUnique({
      where: { userId: user.userId },
      select: {
        id: true,
        status: true,
        availableBalanceBdt: true,
        reservedBdt: true,
      },
    });
    if (!wallet) {
      return NextResponse.json({
        status: "active",
        availableBalanceBdt: "0.00000000",
        reservedBdt: "0.00000000",
        usageSpendBdt: "0.00000000",
        dailyAverageBdt: "0.00",
        runwayDays: null,
        usageWindowDays: WALLET_USAGE_WINDOW_DAYS,
        dailyUsage: [],
        recentUsage: [],
      });
    }

    const windowStart = new Date(
      Date.now() - WALLET_USAGE_WINDOW_DAYS * 24 * 60 * 60 * 1000,
    );
    const [usageTotals, dailyUsage, recentUsage] = await Promise.all([
      db.walletUsageSettlement.aggregate({
        where: {
          walletAccountId: wallet.id,
          status: "settled",
          createdAt: { gte: windowStart },
        },
        _sum: { billedAmountBdt: true },
      }),
      db.$queryRaw<Array<{ day: Date; billedAmountBdt: string }>>(Prisma.sql`
        SELECT
          date_trunc('day', "createdAt") AS "day",
          COALESCE(SUM("billedAmountBdt"), 0)::text AS "billedAmountBdt"
        FROM "billing"."WalletUsageSettlement"
        WHERE "walletAccountId" = ${wallet.id}
          AND "status" = 'settled'
          AND "createdAt" >= ${windowStart}
        GROUP BY date_trunc('day', "createdAt")
        ORDER BY "day" ASC
      `),
      db.walletUsageSettlement.findMany({
        where: {
          walletAccountId: wallet.id,
          status: "settled",
          createdAt: { gte: windowStart },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 20,
        select: {
          id: true,
          provider: true,
          modelId: true,
          inputTokens: true,
          outputTokens: true,
          billedAmountBdt: true,
          costSource: true,
          createdAt: true,
        },
      }),
    ]);

    const usageSpend = usageTotals._sum.billedAmountBdt ?? new Prisma.Decimal(0);
    const firstUsageDay = dailyUsage[0]?.day;
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const observedDays = firstUsageDay
      ? Math.min(
          WALLET_USAGE_WINDOW_DAYS,
          Math.max(1, Math.floor((today.getTime() - firstUsageDay.getTime()) / 86_400_000) + 1),
        )
      : 0;
    const dailyAverage = observedDays > 0
      ? usageSpend.div(observedDays)
      : new Prisma.Decimal(0);

    return NextResponse.json({
      status: wallet.status,
      availableBalanceBdt: wallet.availableBalanceBdt.toFixed(8),
      reservedBdt: wallet.reservedBdt.toFixed(8),
      usageSpendBdt: usageSpend.toFixed(8),
      dailyAverageBdt: dailyAverage.toFixed(8),
      observedDays,
      runwayDays: dailyAverage.gt(0)
        ? wallet.availableBalanceBdt.div(dailyAverage).toDecimalPlaces(1).toNumber()
        : null,
      usageWindowDays: WALLET_USAGE_WINDOW_DAYS,
      dailyUsage: dailyUsage.map((day) => ({
        day: day.day.toISOString(),
        billedAmountBdt: day.billedAmountBdt,
      })),
      recentUsage: recentUsage.map((entry) => ({
        id: entry.id,
        provider: entry.provider,
        modelId: entry.modelId,
        inputTokens: entry.inputTokens,
        outputTokens: entry.outputTokens,
        billedAmountBdt: entry.billedAmountBdt.toFixed(8),
        costSource: entry.costSource,
        createdAt: entry.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error("[WALLET_USAGE_GET]", error);
    return NextResponse.json({ error: "Wallet usage could not be loaded." }, { status: 500 });
  }
}
