import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminApi } from "@/lib/core/admin-auth";
import { db } from "@/lib/core/db";
import { reviewWalletRefund, WalletRefundError } from "@/lib/services/wallet-refunds";
import {
  isWalletRefundNotificationStatus,
  notifyWalletRefundStatus,
} from "@/lib/services/wallet-notifications";

const ReviewSchema = z.object({
  requestId: z.string().min(1),
  action: z.enum(["approve", "reject", "processing", "complete", "fail"]),
  adminNote: z.string().trim().max(1000).optional(),
  externalReference: z.string().trim().min(3).max(200).optional(),
  evidence: z.string().trim().min(3).max(2000).optional(),
}).superRefine((value, context) => {
  if (value.action === "complete") {
    if (!value.externalReference) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["externalReference"],
        message: "EPS refund reference is required.",
      });
    }
    if (!value.evidence) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["evidence"],
        message: "Evidence of the completed refund is required.",
      });
    }
  }
});

function errorResponse(error: unknown) {
  if (error instanceof WalletRefundError) {
    const status =
      error.code === "NOT_FOUND"
        ? 404
        : error.code === "INVALID_INPUT"
          ? 400
          : 409;
    return NextResponse.json({ error: error.message, code: error.code }, { status });
  }
  console.error("[ADMIN_WALLET_REFUND_ERROR]", error);
  return NextResponse.json({ error: "Wallet refund action failed." }, { status: 500 });
}

export async function GET(req: Request) {
  try {
    const admin = await requireAdminApi();
    if (admin instanceof NextResponse) return admin;

    const url = new URL(req.url);
    const status = url.searchParams.get("status");
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") ?? 50)));
    if (!Number.isSafeInteger(page) || !Number.isSafeInteger(limit)) {
      return NextResponse.json({ error: "Invalid pagination." }, { status: 400 });
    }

    const where = status && status !== "all" ? { status } : {};
    const [requests, total] = await Promise.all([
      db.walletRefundRequest.findMany({
        where,
        orderBy: { requestedAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          walletAccount: {
            select: {
              user: { select: { userId: true, name: true, email: true } },
            },
          },
          fundingLot: {
            select: {
              fundedBdt: true,
              spentBdt: true,
              reservedBdt: true,
              refundedBdt: true,
              refundReservedBdt: true,
            },
          },
          paymentTransaction: {
            select: { sessionId: true, gateway: true, completedAt: true },
          },
        },
      }),
      db.walletRefundRequest.count({ where }),
    ]);

    return NextResponse.json({
      page,
      limit,
      total,
      requests: requests.map((request) => ({
        id: request.id,
        status: request.status,
        reason: request.reason,
        adminNote: request.adminNote,
        failureReason: request.failureReason,
        amountRequestedBdt: request.amountRequestedBdt.toFixed(2),
        amountApprovedBdt: request.amountApprovedBdt?.toFixed(2) ?? null,
        executionMode: request.executionMode,
        externalReference: request.externalReference,
        evidence: request.evidence,
        requestedAt: request.requestedAt.toISOString(),
        reviewedAt: request.reviewedAt?.toISOString() ?? null,
        completedAt: request.completedAt?.toISOString() ?? null,
        requester: request.walletAccount.user,
        fundingLot: {
          fundedBdt: request.fundingLot.fundedBdt.toFixed(2),
          spentBdt: request.fundingLot.spentBdt.toFixed(2),
          reservedBdt: request.fundingLot.reservedBdt.toFixed(2),
          refundedBdt: request.fundingLot.refundedBdt.toFixed(2),
          refundReservedBdt: request.fundingLot.refundReservedBdt.toFixed(2),
        },
        payment: request.paymentTransaction,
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
    const parsed = ReviewSchema.safeParse(payload);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Refund action is invalid.", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const result = await reviewWalletRefund({
      requestId: parsed.data.requestId,
      action: parsed.data.action,
      adminUserId: admin.userId,
      adminNote: parsed.data.adminNote,
      externalReference: parsed.data.externalReference,
      evidence: parsed.data.evidence
        ? { manualConfirmation: parsed.data.evidence }
        : undefined,
    });
    if (result.requestedByUserId) {
      if (isWalletRefundNotificationStatus(result.status)) {
        await notifyWalletRefundStatus({
          userId: result.requestedByUserId,
          amountBdt: (result.amountApprovedBdt ?? result.amountRequestedBdt).toFixed(2),
          status: result.status,
          adminNote: result.adminNote,
        });
      } else {
        console.error(
          "[ADMIN_WALLET_REFUND_NOTIFICATION_ERROR] Unsupported refund status.",
          result.status,
        );
      }
    }

    return NextResponse.json({
      success: true,
      requestId: result.id,
      status: result.status,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
