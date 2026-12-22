import { NextResponse } from "next/server";
import { z } from "zod";

import { isFeatureEnabled } from "@/lib/core/feature-flags";
import { timingSafeEqualString } from "@/lib/core/timing-safe";
import { resolveWalletUsageOwner } from "@/lib/services/wallet-usage-billing";

const bodySchema = z.object({
  billingMode: z.literal("wallet_gateway"),
  userId: z.string().min(1).optional(),
  chatbotId: z.string().min(1).optional(),
  runId: z.string().min(1).max(128).optional(),
  sessionId: z.string().min(1).optional(),
  channel: z.string().min(1).max(32).default("web"),
  modelId: z.string().min(1).max(200),
  promptTokens: z.number().int().min(0).default(0),
  completionTokens: z.number().int().min(0).default(0),
  tokensAreExact: z.boolean().default(false),
});

/** Acknowledge the metered n8n path; never run the retired credit charge. */
export async function POST(req: Request) {
  const expectedSecret = process.env.N8N_CALLBACK_SECRET;
  if (!expectedSecret) {
    console.error("[INTERNAL_AI_USAGE] N8N_CALLBACK_SECRET is not set.");
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }
  if (!timingSafeEqualString(req.headers.get("x-callback-secret"), expectedSecret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const body = parsed.data;
  if (!body.chatbotId && !body.userId) {
    return NextResponse.json({ error: "A billing owner is required." }, { status: 400 });
  }

  try {
    const owner = await resolveWalletUsageOwner({
      userId: body.userId,
      chatbotId: body.chatbotId,
    });
    const enabled = await isFeatureEnabled("payg_wallet_billing", owner);
    if (!enabled) {
      return NextResponse.json(
        { success: false, error: "wallet_billing_disabled" },
        { status: 503 },
      );
    }

    return NextResponse.json({
      success: true,
      billingMode: "wallet_gateway",
      walletMetered: true,
      creditsSpent: 0,
      costUsd: null,
      costBdt: null,
      costSource: "wallet_gateway",
    });
  } catch (error) {
    console.error("[INTERNAL_AI_USAGE]", error);
    return NextResponse.json({ error: "Wallet billing owner could not be verified." }, { status: 400 });
  }
}
