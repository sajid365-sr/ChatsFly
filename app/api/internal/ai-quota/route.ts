import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "@/lib/core/db";
import { isFeatureEnabled } from "@/lib/core/feature-flags";
import { QUOTA_REPLY_TEXT } from "@/lib/ai/quota-answer";
import { timingSafeEqualString } from "@/lib/core/timing-safe";

/** Internal preflight: legacy unmetered n8n AI calls must never be allowed. */

const bodySchema = z.object({
  chatbotId: z.string().max(200).optional(),
  sessionId: z.string().max(200).optional(),
  channel: z.string().max(32).optional(),
  isTestChat: z.boolean().optional(),
  billingMode: z.enum(["wallet_gateway"]).optional(),
});

/** n8n `''` পাঠায় যখন কোনো মান না থাকে — খালি মানে "দেওয়া হয়নি", "ভুল" নয়। */
const orUndefined = (value: string | undefined): string | undefined =>
  value && value.trim() ? value : undefined;

export async function POST(req: Request) {
  // ── Auth ────────────────────────────────────────────────────────────────────
  const expectedSecret = process.env.N8N_CALLBACK_SECRET;
  if (!expectedSecret) {
    console.error("[INTERNAL_AI_QUOTA] N8N_CALLBACK_SECRET is not set — endpoint closed");
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }
  if (!timingSafeEqualString(req.headers.get("x-callback-secret"), expectedSecret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const body = parsed.data;
  const chatbotId = orUndefined(body.chatbotId);
  const bot = chatbotId
    ? await db.chatbot.findFirst({
        where: { chatbotId },
        select: { userId: true, workspaceId: true, agentMode: true },
      })
    : null;
  const paygEnabled = bot
    ? await isFeatureEnabled("payg_wallet_billing", {
        userId: bot.userId,
        workspaceId: bot.workspaceId,
      })
    : false;

  // Without either there is nobody to look a balance up for. Allowing is the
  // same fail-open choice the rest of this route makes.
  const sessionId = orUndefined(body.sessionId);
  if (sessionId && chatbotId) {
    const blockedSession = await db.chatSession.findFirst({
      where: { sessionId, chatbotId },
      select: { isAiBlocked: true },
    });
    if (blockedSession?.isAiBlocked) {
      return NextResponse.json({
        allowed: false,
        reason: "ai_blocked",
        replyText: QUOTA_REPLY_TEXT,
      });
    }
  }

  if (chatbotId) {
    if (bot?.agentMode === "practice" && !body.isTestChat && body.channel !== "playground") {
      return NextResponse.json({
        allowed: false,
        reason: "practice_mode",
        replyText: QUOTA_REPLY_TEXT,
      });
    }
  }

  if (!bot) {
    return NextResponse.json({
      allowed: false,
      reason: "no_target",
      replyText: QUOTA_REPLY_TEXT,
    });
  }

  if (!paygEnabled) {
    return NextResponse.json({
      allowed: false,
      reason: "wallet_billing_disabled",
      replyText: QUOTA_REPLY_TEXT,
    });
  }

  if (body.billingMode !== "wallet_gateway") {
    return NextResponse.json({
      allowed: false,
      reason: "wallet_gateway_required",
      replyText: QUOTA_REPLY_TEXT,
    });
  }

  return NextResponse.json({
    allowed: true,
    reason: null,
    replyText: QUOTA_REPLY_TEXT,
  });
}
