import { NextResponse } from "next/server";
import { z } from "zod";

import { getAndSyncUser } from "@/lib/core/auth";
import { db } from "@/lib/core/db";
import {
  listWalletRefundEligibility,
  requestWalletRefund,
  WalletRefundError,
} from "@/lib/services/wallet-refunds";

const RequestSchema = z.object({
  fundingLotId: z.string().min(1),
  amountBdt: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
  reason: z.string().trim().min(10).max(1000),
  idempotencyKey: z.string().min(1).max(200),
});

function refundError(error: unknown) {
  if (error instanceof WalletRefundError) {
    const status =
      error.code === "NOT_FOUND"
        ? 404
        : error.code === "CONFLICT" || error.code === "INSUFFICIENT_BALANCE" ||
            error.code === "NOT_ELIGIBLE"
          ? 409
          : 400;
    return NextResponse.json({ error: error.message, code: error.code }, { status });
  }
  console.error("[WALLET_REFUND_ERROR]", error);
  return NextResponse.json({ error: "Wallet refund request failed." }, { status: 500 });
}

export async function GET() {
  try {
    const user = await getAndSyncUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    return NextResponse.json({
      fundingLots: await listWalletRefundEligibility(user.userId),
    });
  } catch (error) {
    return refundError(error);
  }
}

export async function POST(req: Request) {
  try {
    const user = await getAndSyncUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let payload: unknown;
    try {
      payload = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }
    const parsed = RequestSchema.safeParse(payload);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Refund request is invalid.", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const result = await requestWalletRefund({
      userId: user.userId,
      ...parsed.data,
    });
    const request = result.request;
    const admins = await db.user.findMany({
      where: { role: { in: ["admin", "super_admin"] } },
      select: { userId: true },
    });
    if (admins.length) {
      try {
        await db.notification.createMany({
          data: admins.map((admin) => ({
            userId: admin.userId,
            type: "payment",
            title: "Wallet refund request",
            message: `${user.name || user.email} requested a Wallet refund of BDT ${request.amountRequestedBdt.toFixed(2)}.`,
          })),
        });
      } catch (error) {
        console.error("[WALLET_REFUND_ADMIN_NOTIFICATION_ERROR]", error);
      }
    }

    return NextResponse.json(
      {
        success: true,
        duplicate: result.duplicate,
        request: {
          id: request.id,
          status: request.status,
          amountRequestedBdt: request.amountRequestedBdt.toFixed(2),
          requestedAt: request.requestedAt.toISOString(),
        },
      },
      { status: result.duplicate ? 200 : 201 }
    );
  } catch (error) {
    return refundError(error);
  }
}
