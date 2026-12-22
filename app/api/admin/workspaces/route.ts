import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";

import { db } from "@/lib/core/db";
import { requireAdminApi } from "@/lib/core/admin-auth";

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export async function GET(req: Request) {
  try {
    const authResult = await requireAdminApi();
    if (authResult instanceof NextResponse) return authResult;

    const url = new URL(req.url);
    const search = url.searchParams.get("search")?.trim() ?? "";
    const page = Math.max(1, parseInt(url.searchParams.get("page") ?? "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get("limit") ?? "20", 10)));
    const skip = (page - 1) * limit;

    const where: Prisma.WorkspaceWhereInput = search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { user: { email: { contains: search, mode: "insensitive" } } },
            { user: { name: { contains: search, mode: "insensitive" } } },
          ],
        }
      : {};

    const [workspaces, totalCount, settlementAggregates] = await Promise.all([
      db.workspace.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        select: {
          id: true,
          workspaceId: true,
          name: true,
          logoUrl: true,
          createdAt: true,
          user: {
            select: {
              userId: true,
              email: true,
              name: true,
              picture: true,
            },
          },
          _count: { select: { chatbots: true } },
        },
      }),
      db.workspace.count({ where }),
      db.walletUsageSettlement.groupBy({
        by: ["workspaceId"],
        where: { workspaceId: { not: null }, status: "settled" },
        _sum: {
          inputTokens: true,
          outputTokens: true,
          providerCostUsd: true,
          providerCostBdt: true,
          billedAmountBdt: true,
        },
        _count: { id: true },
      }),
    ]);
    const walletAccounts = await db.walletAccount.findMany({
      where: { userId: { in: workspaces.map((workspace) => workspace.user.userId) } },
      select: { userId: true, availableBalanceBdt: true },
    });
    const walletBalanceByUserId = new Map(
      walletAccounts.map((account) => [
        account.userId,
        account.availableBalanceBdt.toNumber(),
      ]),
    );

    const settlementMap = new Map(
      settlementAggregates
        .filter((row) => row.workspaceId !== null)
        .map((row) => [
          row.workspaceId!,
          {
            inputTokens: row._sum.inputTokens ?? 0,
            outputTokens: row._sum.outputTokens ?? 0,
            providerCostUsd: row._sum.providerCostUsd?.toNumber() ?? 0,
            providerCostBdt: row._sum.providerCostBdt?.toNumber() ?? 0,
            billedAmountBdt: row._sum.billedAmountBdt?.toNumber() ?? 0,
            requests: row._count.id,
          },
        ]),
    );

    const items = workspaces.map((workspace) => {
      const usage = settlementMap.get(workspace.workspaceId) ?? {
        inputTokens: 0,
        outputTokens: 0,
        providerCostUsd: 0,
        providerCostBdt: 0,
        billedAmountBdt: 0,
        requests: 0,
      };
      const markupBdt = usage.billedAmountBdt - usage.providerCostBdt;
      const marginPercent =
        usage.billedAmountBdt > 0
          ? Math.round((markupBdt / usage.billedAmountBdt) * 100)
          : null;

      return {
        id: workspace.id,
        workspaceId: workspace.workspaceId,
        name: workspace.name,
        logoUrl: workspace.logoUrl,
        status: "active",
        createdAt: workspace.createdAt,
        owner: {
          userId: workspace.user.userId,
          name: workspace.user.name,
          email: workspace.user.email,
          picture: workspace.user.picture,
          walletBalanceBdt: walletBalanceByUserId.get(workspace.user.userId) ?? 0,
        },
        stats: {
          activeChatbots: workspace._count.chatbots,
          totalRequests: usage.requests,
          totalTokens: usage.inputTokens + usage.outputTokens,
          providerCostUsd: roundMoney(usage.providerCostUsd),
          providerCostBdt: roundMoney(usage.providerCostBdt),
          billedAmountBdt: roundMoney(usage.billedAmountBdt),
          markupBdt: roundMoney(markupBdt),
          marginPercent,
        },
      };
    });

    const totals = items.reduce(
      (acc, item) => {
        acc.billedAmountBdt += item.stats.billedAmountBdt;
        acc.providerCostBdt += item.stats.providerCostBdt;
        acc.providerCostUsd += item.stats.providerCostUsd;
        acc.markupBdt += item.stats.markupBdt;
        return acc;
      },
      { billedAmountBdt: 0, providerCostBdt: 0, providerCostUsd: 0, markupBdt: 0 },
    );

    return NextResponse.json({
      workspaces: items,
      pagination: {
        page,
        limit,
        total: totalCount,
        totalPages: Math.ceil(totalCount / limit),
      },
      kpiSummary: {
        workspacesOnPage: items.length,
        billedAmountBdt: roundMoney(totals.billedAmountBdt),
        providerCostBdt: roundMoney(totals.providerCostBdt),
        providerCostUsd: roundMoney(totals.providerCostUsd),
        markupBdt: roundMoney(totals.markupBdt),
        marginPercent:
          totals.billedAmountBdt > 0
            ? Math.round((totals.markupBdt / totals.billedAmountBdt) * 100)
            : null,
      },
    });
  } catch (error) {
    console.error("[ADMIN_WORKSPACES_GET]", error);
    return NextResponse.json({ error: "Internal Error" }, { status: 500 });
  }
}
