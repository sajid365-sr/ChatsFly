import { NextResponse } from "next/server";
import { getAndSyncUser } from "@/lib/core/auth";
import { db } from "@/lib/core/db";
import { type Region } from "@/lib/core/region";
import { normalizeCycle } from "@/lib/domain/billing-cycle";
import { getPaymentPackage, isPackageAllowedForPlan } from "@/lib/domain/payment-packages";
import { getPlanIfDefined } from "@/lib/domain/plan-config";
import {
  MIN_CHECKOUT_AMOUNT,
  findCoupon,
  normalizeCatalogue,
  resolveCheckoutAmount,
  resolveListPrice,
  resolveTopUpPrice,
  validateCoupon,
  type PricingCatalogue,
} from "@/lib/domain/pricing-catalogue";
import { countCouponRedemptions, getPricingCatalogue } from "@/lib/services/pricing-catalogue";
import {
  createEpsTransactionId,
  initiateEpsCheckout,
  isEpsConfigured,
} from "@/lib/services/eps";

/**
 * EPS (Easy Payment System) Checkout — BD Region
 * ─────────────────────────────────────────────────────────────────────────────
 * UddoktaPay charge route-এর মতো একই নিরাপত্তা নীতি:
 *   - Client থেকে পাঠানো কোনো amount গ্রহণ করা হয় না।
 *   - দাম server-এ পুনরায় গণনা হয় (catalogue + cycle + coupon)।
 *   - MIN_CHECKOUT_AMOUNT floor থাকে।
 *
 * EPS flow:
 *   1. POST এই endpoint-এ → transaction DB-তে তৈরি হয়
 *   2. EPS API-তে init request → gateway URL পাওয়া যায়
 *   3. Merchant সেই URL-এ redirect হয়
 *   4. Payment-এর পর EPS → IPN (encrypted) → /api/payments/eps/ipn
 *   5. EPS → redirect → /dashboard/payment/success?gateway=eps&tran_id=...
 */

async function readCatalogue(): Promise<PricingCatalogue> {
  return normalizeCatalogue(await getPricingCatalogue());
}

export async function POST(req: Request) {
  try {
    const user = await getAndSyncUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!isEpsConfigured("production")) {
      return NextResponse.json(
        { error: "EPS production credentials are not configured." },
        { status: 503 }
      );
    }

    const body = await req.json();
    const { package_id, coupon_code } = body;

    // cycle — অজানা/typo মান মাসিক থাকে
    const cycle = normalizeCycle(body.cycle);

    const paymentPackage = getPaymentPackage(package_id);
    const region = (user.region || "bd") as Region;

    if (!paymentPackage || paymentPackage.currency !== "bdt") {
      return NextResponse.json({ error: "Invalid BDT package" }, { status: 400 });
    }

    // Entitlement gate — টাকা কাটার আগেই আটকানো হয়
    if (!isPackageAllowedForPlan(package_id, user.plan, region)) {
      return NextResponse.json(
        { error: "This package is not available on your current plan." },
        { status: 403 }
      );
    }

    const catalogue = await readCatalogue();
    const isTopUp = paymentPackage.isTopUp === true;
    const scope = isTopUp ? ("topup" as const) : ("plan" as const);

    // List price — catalogue override বা package default
    let listAmount = paymentPackage.amount;

    if (isTopUp) {
      listAmount = resolveTopUpPrice(package_id, paymentPackage.amount, catalogue);
    } else {
      const planConfig = getPlanIfDefined(region, String(paymentPackage.plan));
      if (planConfig) {
        const resolved = resolveListPrice(planConfig, region, cycle, catalogue, "en");
        if (resolved.isCustom) {
          return NextResponse.json(
            { error: "This plan is priced on request — please contact us." },
            { status: 403 }
          );
        }
        listAmount = resolved.amount;
      }
    }

    // Coupon validation
    const coupon =
      typeof coupon_code === "string" && coupon_code.trim()
        ? findCoupon(catalogue, coupon_code)
        : null;

    if (typeof coupon_code === "string" && coupon_code.trim()) {
      const verdict = validateCoupon(coupon, {
        scope,
        redemptions: await countCouponRedemptions(coupon_code),
        now: new Date(),
      });

      if (!verdict.ok) {
        return NextResponse.json(
          { error: couponErrorMessage(verdict.reason) },
          { status: 400 }
        );
      }
    }

    const priced = resolveCheckoutAmount({
      listAmount,
      region,
      scope,
      catalogue,
      coupon,
    });

    if (priced.finalAmount < MIN_CHECKOUT_AMOUNT) {
      return NextResponse.json(
        { error: "Checkout amount too low." },
        { status: 400 }
      );
    }

    const origin = new URL(req.url).origin;

    const tranId = createEpsTransactionId();
    await db.paymentTransaction.create({
      data: {
        sessionId: tranId,
        userId: user.userId,
        packageId: package_id,
        amount: priced.finalAmount,
        currency: paymentPackage.currency,
        gateway: "eps",
        paymentStatus: "initiated",
        status: "pending",
        metadata: {
          plan: paymentPackage.plan,
          cycle,
          listAmount: priced.listAmount,
          discountAmount: priced.discountAmount,
          ...(coupon
            ? { couponCode: coupon.code, discountPercent: coupon.percentOff ?? null }
            : {}),
        },
      },
    });

    let eps: Awaited<ReturnType<typeof initiateEpsCheckout>>;
    try {
      eps = await initiateEpsCheckout({
        tranId,
        amount: priced.finalAmount,
        customerName: user.name || "User",
        customerEmail: user.email,
        customerPhone: "N/A",
        successUrl: `${origin}/dashboard/payment/success?gateway=eps&tran_id=${encodeURIComponent(tranId)}`,
        failUrl: `${origin}/api/payments/eps/cancel?tran_id=${encodeURIComponent(tranId)}&reason=fail`,
        cancelUrl: `${origin}/api/payments/eps/cancel?tran_id=${encodeURIComponent(tranId)}&reason=cancel`,
        productName: paymentPackage.label,
      });
    } catch (error) {
      await db.paymentTransaction.update({
        where: { sessionId: tranId },
        data: {
          status: "failed",
          paymentStatus: "failed",
          failureReason:
            error instanceof Error ? error.message : "EPS initialization failed",
        },
      });
      throw error;
    }

    console.log("[EPS_CHARGE] Transaction created:", tranId);

    return NextResponse.json({
      url: eps.gatewayUrl,
      tran_id: tranId,
      amount: priced.finalAmount,
      discount: priced.discountAmount,
    });
  } catch (error) {
    console.error("[EPS_CHARGE_ERROR]", error);
    const message = error instanceof Error ? error.message : "Internal Error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

function couponErrorMessage(reason: string | undefined): string {
  switch (reason) {
    case "not_found":
      return "That coupon code does not exist.";
    case "inactive":
      return "That coupon code is no longer active.";
    case "expired":
      return "That coupon code has expired.";
    case "limit_reached":
      return "That coupon code has reached its usage limit.";
    case "not_applicable":
      return "That coupon code cannot be used for this purchase.";
    default:
      return "That coupon code could not be applied.";
  }
}
