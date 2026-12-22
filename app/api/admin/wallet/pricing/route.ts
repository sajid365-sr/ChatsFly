import { NextResponse } from "next/server";
import { z } from "zod";

import {
  createWalletPricingSnapshot,
  WALLET_DEFAULT_FX_RATE_BDT_PER_USD,
  WALLET_DEFAULT_MARKUP_PERCENT,
} from "@/lib/domain/wallet-billing";
import { requireAdminApi } from "@/lib/core/admin-auth";
import { db } from "@/lib/core/db";

const PricingSchema = z.object({
  fxRateBdtPerUsd: z.string().regex(/^\d+(?:\.\d{1,6})?$/),
  markupPercent: z.string().regex(/^\d+(?:\.\d{1,4})?$/),
  effectiveAt: z.string().datetime().optional(),
  reason: z.string().trim().min(10).max(1000),
});

export async function GET() {
  try {
    const admin = await requireAdminApi();
    if (admin instanceof NextResponse) return admin;

    const now = new Date();
    const revisions = await db.walletPricingRevision.findMany({
      orderBy: [{ effectiveAt: "desc" }, { createdAt: "desc" }],
      take: 50,
    });
    const current =
      revisions.find((revision) => revision.effectiveAt <= now) ?? null;

    return NextResponse.json({
      current: {
        fxRateBdtPerUsd:
          current?.fxRateBdtPerUsd.toFixed(6) ?? WALLET_DEFAULT_FX_RATE_BDT_PER_USD,
        markupPercent:
          current?.markupPercent.toFixed(4) ?? WALLET_DEFAULT_MARKUP_PERCENT,
        effectiveAt: current?.effectiveAt.toISOString() ?? null,
      },
      revisions: revisions.map((revision) => ({
        id: revision.id,
        fxRateBdtPerUsd: revision.fxRateBdtPerUsd.toFixed(6),
        markupPercent: revision.markupPercent.toFixed(4),
        effectiveAt: revision.effectiveAt.toISOString(),
        changedByUserId: revision.changedByUserId,
        changeReason: revision.changeReason,
        createdAt: revision.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error("[ADMIN_WALLET_PRICING_GET]", error);
    return NextResponse.json({ error: "Wallet pricing could not be loaded." }, { status: 500 });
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
    const parsed = PricingSchema.safeParse(payload);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Wallet pricing revision is invalid.", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const effectiveAt = parsed.data.effectiveAt
      ? new Date(parsed.data.effectiveAt)
      : new Date();
    if (!Number.isFinite(effectiveAt.getTime()) || effectiveAt < new Date(Date.now() - 1000)) {
      return NextResponse.json(
        { error: "Pricing revisions must be effective now or in the future." },
        { status: 400 }
      );
    }

    let snapshot;
    try {
      snapshot = createWalletPricingSnapshot({
        fxRateBdtPerUsd: parsed.data.fxRateBdtPerUsd,
        markupPercent: parsed.data.markupPercent,
      });
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : "Pricing values are invalid." },
        { status: 400 }
      );
    }

    const revision = await db.walletPricingRevision.create({
      data: {
        fxRateBdtPerUsd: snapshot.fxRateBdtPerUsd,
        markupPercent: snapshot.markupPercent,
        effectiveAt,
        changedByUserId: admin.userId,
        changeReason: parsed.data.reason,
      },
    });
    return NextResponse.json(
      {
        id: revision.id,
        fxRateBdtPerUsd: revision.fxRateBdtPerUsd.toFixed(6),
        markupPercent: revision.markupPercent.toFixed(4),
        effectiveAt: revision.effectiveAt.toISOString(),
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[ADMIN_WALLET_PRICING_POST]", error);
    return NextResponse.json({ error: "Wallet pricing revision could not be saved." }, { status: 500 });
  }
}
