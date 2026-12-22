import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminApi } from "@/lib/core/admin-auth";
import { db } from "@/lib/core/db";
import {
  adjustWalletBalance,
  setWalletStatus,
  WalletAdminInputError,
} from "@/lib/services/admin-wallet";
import {
  WalletNotAvailableError,
  WalletReservationConflictError,
} from "@/lib/services/wallet-usage-billing";

const WalletActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("adjust"),
    userId: z.string().min(1),
    amountBdt: z.string().regex(/^-?\d+(?:\.\d{1,8})?$/),
    reason: z.string().trim().min(10).max(1000),
    idempotencyKey: z.string().trim().min(1).max(160),
  }),
  z.object({
    action: z.enum(["suspend", "activate"]),
    userId: z.string().min(1),
    reason: z.string().trim().min(10).max(1000),
    idempotencyKey: z.string().trim().min(1).max(160),
  }),
]);

function errorResponse(error: unknown) {
  if (error instanceof WalletAdminInputError) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  if (error instanceof WalletNotAvailableError) {
    return NextResponse.json({ error: error.message }, { status: 404 });
  }
  if (error instanceof WalletReservationConflictError) {
    return NextResponse.json({ error: error.message }, { status: 409 });
  }
  console.error("[ADMIN_WALLET_ACCOUNT_ERROR]", error);
  return NextResponse.json({ error: "Wallet account action failed." }, { status: 500 });
}

export async function GET(req: Request) {
  try {
    const admin = await requireAdminApi();
    if (admin instanceof NextResponse) return admin;

    const url = new URL(req.url);
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") ?? 50)));
    const search = url.searchParams.get("search")?.trim();
    const status = url.searchParams.get("status");
    if (
      !Number.isSafeInteger(page) ||
      !Number.isSafeInteger(limit) ||
      (status && !["active", "suspended"].includes(status))
    ) {
      return NextResponse.json({ error: "Invalid wallet account query." }, { status: 400 });
    }

    const where = {
      ...(status ? { status } : {}),
      ...(search
        ? {
            user: {
              is: {
                OR: [
                  { userId: { contains: search, mode: "insensitive" as const } },
                  { email: { contains: search, mode: "insensitive" as const } },
                  { name: { contains: search, mode: "insensitive" as const } },
                ],
              },
            },
          }
        : {}),
    };
    const [accounts, total] = await Promise.all([
      db.walletAccount.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          user: { select: { userId: true, name: true, email: true } },
        },
      }),
      db.walletAccount.count({ where }),
    ]);

    return NextResponse.json({
      page,
      limit,
      total,
      accounts: accounts.map((account) => ({
        id: account.id,
        userId: account.userId,
        status: account.status,
        availableBalanceBdt: account.availableBalanceBdt.toFixed(8),
        reservedBdt: account.reservedBdt.toFixed(8),
        updatedAt: account.updatedAt.toISOString(),
        merchant: account.user,
      })),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdminApi();
    if (admin instanceof NextResponse) return admin;

    let payload: unknown;
    try {
      payload = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }
    const parsed = WalletActionSchema.safeParse(payload);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Wallet account action is invalid.", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const action = parsed.data;
    if (action.action === "adjust") {
      const result = await adjustWalletBalance({
        userId: action.userId,
        amountBdt: action.amountBdt,
        reason: action.reason,
        actorUserId: admin.userId,
        idempotencyKey: action.idempotencyKey,
      });
      return NextResponse.json({ action: action.action, ...result });
    }

    const result = await setWalletStatus(
      action.userId,
      action.action === "suspend" ? "suspended" : "active",
      admin.userId,
      action.reason,
      action.idempotencyKey,
    );
    return NextResponse.json({ action: action.action, ...result });
  } catch (error) {
    return errorResponse(error);
  }
}
