import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { isFeatureEnabled } from "@/lib/core/feature-flags";
import { timingSafeEqualString } from "@/lib/core/timing-safe";
import { runEvent } from "@/lib/automations/run";
import { evaluateEventSchema } from "@/lib/automations/schema";
import { QUOTA_REPLY_TEXT, type QuotaAnswer } from "@/lib/ai/quota-answer";

/**
 * POST /api/automations/evaluate — the runtime engine's HTTP face.
 *
 * Called by n8n's `Automation Gate` node, which sits immediately after the
 * platform trigger in Core-AI-Brain. It answers **two** questions for this
 * incoming message, and n8n reads both out of the one response:
 *
 *   1. Should the AI reply, should a rule reply, or should a human take over?
 *      (the automation engine)
 *   2. Is Wallet billing enabled and is this call routed through the metered gateway?
 *
 * Why the first one exists at all, given the AI pipeline already works: an
 * incoming message used to always cost a full RAG + LLM round trip. When a
 * canned rule matches, the AI Agent is skipped entirely — which is both faster
 * and free.
 *
 * ── Why the second question lives here (TASK-11) ──────────────────────────────
 * n8n used to ask it in a separate `Quota Check` node against
 * `/api/internal/ai-quota`. n8n runs in Bangladesh and the platform on Vercel
 * with its database in Singapore, so every extra node was another pair of
 * intercontinental round trips on the path between a customer's message and
 * their answer. The two questions are independent reads, so asking them
 * together costs no wall-clock time — the quota guard's two queries disappear
 * under the engine's eight — and it removes a whole hop.
 *
 * `/api/internal/ai-quota` remains a fail-closed preflight for the metered
 * gateway path. Both checks reject calls unless Wallet billing is enabled.
 *
 * Three deliberate choices live in this file rather than in the engine:
 *
 *   - **Shared-secret auth, not a session.** n8n is a server, so the workspace
 *     cannot come from a cookie; it is resolved from the `chatbotId` in the
 *     payload and everything downstream is scoped to it.
 *   - **Delivery is not done here.** The response tells n8n what to send and
 *     n8n's own `Send …` nodes deliver it, so a customer message has exactly
 *     one sender per path. The engine does write the conversation back, though:
 *     n8n's `Save Chat History` runs *after* the AI Agent, so a short-circuited
 *     reply would otherwise never reach the Live Inbox.
 *   - **Automation evaluation may fail open; billing authorization may not.**
 *     An unexpected error here returns a blocked Wallet verdict so n8n cannot
 *     bypass billing by continuing directly to its AI node.
 *
 *     ⚠️ Failing open applies to the **engine's** answer only. The quota verdict
 *     is not allowed to be lost along with it: disabled Wallet billing must still
 *        stop the AI even when the engine itself is broken. The two failures are
 *        caught separately below for exactly that reason.
 */

const GATEWAY_HEADER = "x-automation-gateway-secret";

/**
 * The engine's "nothing to do" verdict — the shape n8n has always received.
 * Kept as one constant so the fail-open paths cannot drift apart.
 */
const CONTINUE_VERDICT = {
  action: "continue",
  messages: [],
  muteAi: false,
  continueWithAi: false,
  runId: null,
} as const;

export async function POST(req: Request) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const parsed = evaluateEventSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const event = parsed.data;

    const bot = await db.chatbot.findFirst({
      where: { chatbotId: event.chatbotId },
      select: { chatbotId: true, userId: true, workspaceId: true, agentMode: true },
    });
    const paygEnabled = bot
      ? await isFeatureEnabled("payg_wallet_billing", {
          userId: bot.userId,
          workspaceId: bot.workspaceId,
        })
      : false;
    const walletQuota: QuotaAnswer = !paygEnabled
      ? {
          allowed: false,
          reason: "wallet_billing_disabled",
          replyText: QUOTA_REPLY_TEXT,
        }
      : event.billingMode === "wallet_gateway"
        ? { allowed: true, reason: null, replyText: QUOTA_REPLY_TEXT }
        : {
            allowed: false,
            reason: "wallet_gateway_required",
            replyText: QUOTA_REPLY_TEXT,
          };

    // A chatbot with no workspace is a legacy row that predates workspaces and
    // has no rules to evaluate — answering `continue` keeps the AI working
    // rather than breaking a live conversation over a missing scope. There is
    // nobody to read a balance for either, so the quota answer says so rather
    // than pretending it checked.
    if (!bot) {
      return continueResponse({
        allowed: false,
        reason: "no_target",
        replyText: QUOTA_REPLY_TEXT,
      });
    }

    if (!bot.workspaceId) {
      return continueResponse(walletQuota);
    }

    const [run, quota] = await Promise.all([
      // Caught here, not by the outer handler: see the note on failing open in
      // the header. Without this, an engine error would take the quota verdict
      // down with it and let an out-of-credits merchant keep spending.
      runEvent({
        workspaceId: bot.workspaceId,
        chatbotId: bot.chatbotId,
        ownerUserId: bot.userId,
        sessionId: event.sessionId,
        messageText: event.message,
        channel: event.channel ?? null,
        triggerType: event.triggerType,
        payload: event.payload,
        isFirstMessage: event.isFirstMessage,
        // n8n delivers. See the note above.
        deliver: false,
      }).catch((error) => {
        console.error("[AUTOMATIONS_EVALUATE] engine failed, carrying on", error);
        return null;
      }),

      Promise.resolve(walletQuota),
    ]);

    const botIds = Array.from(new Set([bot.chatbotId, (bot as unknown as { id?: string }).id].filter(Boolean) as string[]));

    let isBlocked = run?.context?.isAiBlocked;
    let isAiActive = run?.context?.aiActive;

    if ((isBlocked === undefined || isAiActive === undefined) && event.sessionId) {
      const s = await db.chatSession.findFirst({
        where: { chatbotId: { in: botIds }, sessionId: event.sessionId },
        select: { isAiBlocked: true, isActive: true },
      });
      if (isBlocked === undefined) isBlocked = s?.isAiBlocked ?? false;
      if (isAiActive === undefined) isAiActive = s?.isActive ?? true;
    }

    const isPracticeBlocked = bot.agentMode === "practice" && event.channel !== "playground";
    const isHumanTakeover = isAiActive === false;
    const shouldBlockAi = Boolean(isBlocked) || isPracticeBlocked || isHumanTakeover;

    const blockReason = isBlocked
      ? ("ai_blocked" as const)
      : isPracticeBlocked
      ? ("practice_mode" as const)
      : isHumanTakeover
      ? ("human_takeover" as const)
      : null;

    // Silent drop: when permanently blocked for spam, in practice mode, or human takeover,
    // we deliberately send NO customer-facing refusal copy and consume ZERO AI credits.
    const effectiveQuota = shouldBlockAi
      ? { allowed: false, reason: blockReason!, replyText: { en: "", bn: "" } }
      : quota;

    if (!run || shouldBlockAi) {
      return NextResponse.json({
        action: shouldBlockAi ? "handoff" : "continue",
        messages: [],
        muteAi: Boolean(shouldBlockAi),
        continueWithAi: false,
        isAiBlocked: Boolean(isBlocked),
        runId: run?.runId ?? null,
        quota: effectiveQuota,
      });
    }

    return NextResponse.json({
      action: run.action,
      messages: run.messages,
      muteAi: run.muteAi || Boolean(shouldBlockAi),
      continueWithAi: shouldBlockAi ? false : run.continueWithAi,
      isAiBlocked: Boolean(isBlocked),
      runId: run.runId,
      quota: effectiveQuota,
    });
  } catch (error) {
    console.error("[AUTOMATIONS_EVALUATE]", error);
    return continueResponse({
      allowed: false,
      reason: "error",
      replyText: QUOTA_REPLY_TEXT,
    });
  }
}

function continueResponse(quota: QuotaAnswer) {
  return NextResponse.json({ ...CONTINUE_VERDICT, quota });
}

// ── Auth ──────────────────────────────────────────────────────────────────────

function isAuthorized(req: Request): boolean {
  const expected = process.env.N8N_AUTOMATION_GATEWAY_SECRET;
  if (!expected) {
    // With no secret configured the endpoint stays shut rather than open: an
    // unauthenticated endpoint that can send messages on a merchant's behalf is
    // worse than an automation that does not run.
    console.error("[AUTOMATIONS_EVALUATE] N8N_AUTOMATION_GATEWAY_SECRET is not set");
    return false;
  }

  return timingSafeEqualString(req.headers.get(GATEWAY_HEADER), expected);
}
