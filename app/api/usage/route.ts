import { NextResponse } from "next/server";

import { getAndSyncUser } from "@/lib/core/auth";
import { db } from "@/lib/core/db";

export async function GET() {
  try {
    const user = await getAndSyncUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);

    const [chatbots, messagesTotal, monthlyConversations, wallet] = await Promise.all([
      db.chatbot.findMany({
        where: { userId: user.userId },
        select: { chatbotId: true },
      }),
      db.aIUsageLog.count({ where: { userId: user.userId } }),
      db.aIUsageLog.count({
        where: { userId: user.userId, createdAt: { gte: monthStart } },
      }),
      db.walletAccount.findUnique({
        where: { userId: user.userId },
        select: { availableBalanceBdt: true },
      }),
    ]);

    const chatbotIds = chatbots.map(({ chatbotId }) => chatbotId);
    const totalIntegrations = chatbotIds.length
      ? await db.integration.count({
          where: {
            chatbotId: { in: chatbotIds },
            connected: true,
            status: "active",
          },
        })
      : 0;

    return NextResponse.json({
      plan: "payg",
      region: user.region,
      currency: "BDT",
      currencySymbol: "৳",
      ecommerceEnabled: true,
      chatbots_total: chatbots.length,
      messages_total: messagesTotal,
      monthlyConversations,
      totalIntegrations,
      dataRetention: user.dataRetention,
      availableBalanceBdt: wallet?.availableBalanceBdt.toFixed(8) ?? "0.00000000",
    });
  } catch (error) {
    console.error("[USAGE_GET]", error);
    return NextResponse.json({ error: "Internal Error" }, { status: 500 });
  }
}
