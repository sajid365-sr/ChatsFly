import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { getAndSyncUser } from "@/lib/core/auth";
import { DEFAULT_CHAT_MODEL, normalizeChatModel, resolveModelForPlan, isInternalOnlyModelId } from "@/lib/ai/chat-models";
import { toDeniedResponse } from "@/lib/ai/plan-model-access";
import { canUseInternalModels } from "@/lib/core/internal-access";
import type { Region } from "@/lib/core/region";
import { canCreateChatbot } from "@/lib/domain/usage-limit";
import { getActiveWorkspace } from "@/lib/core/workspace-server";
import { compilePrompt } from "@/lib/ai/prompt-assembler";
import { buildPublicIntegrationConfig } from "@/lib/domain/integration-config";
import { ensureBusinessTableSchemas } from "@/lib/domain/business-zone";

const SIMPLE_TIER_KEYS = new Set(["fast", "smart", "genius"]);

export async function GET() {
  try {
    const user = await getAndSyncUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Show the owner's active workspace plus any workspaces that have invited
    // this user as an active team member, so assigned conversations are visible.
    const workspace = await getActiveWorkspace(user.userId);
    const memberships = await db.workspaceMember.findMany({
      where: { userId: user.userId, status: "active" },
      select: { workspaceId: true },
    });
    const workspaceIds = Array.from(
      new Set([workspace.workspaceId, ...memberships.map((membership) => membership.workspaceId)])
    );

    const chatbots = await db.chatbot.findMany({
      where: {
        OR: [
          { workspaceId: { in: workspaceIds } },
          { userId: user.userId, workspaceId: null },
        ],
      },
      include: {
        _count: {
          // `sessions` is what lets the Live Inbox choose the agent that actually
          // has conversations when no agent is open in the URL. Without it the
          // inbox had to guess, and a freshly created test bot (newest by
          // `createdAt`) could make a workspace with real chats look empty.
          select: { sources: true, sessions: true }
        },
        integrations: {
          select: { platform: true, connected: true, status: true, config: true }
        }
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(chatbots.map((chatbot) => ({
      ...chatbot,
      integrations: chatbot.integrations.map((integration) => ({
        ...integration,
        config: buildPublicIntegrationConfig(integration.config),
      })),
    })));
  } catch (error) {
    console.error("[CHATBOTS_GET]", error);
    return NextResponse.json({ error: "Internal Error" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const user = await getAndSyncUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const {
      name,
      model = DEFAULT_CHAT_MODEL.model,
      provider = DEFAULT_CHAT_MODEL.provider,
      rawPrompt,
      promptMode = "simple",
    } = body;
    const shouldStoreSimpleTier = promptMode === "simple" && SIMPLE_TIER_KEYS.has(model);
    const selectedModel = shouldStoreSimpleTier ? null : await normalizeChatModel(provider, model);

    if (!name) {
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    }

    // ── Plan gate ────────────────────────────────────────────────────────────
    // ⚠️ এখানে না থাকলে কেউ সরাসরি API কল করে Starter plan-এ থেকেও Pro মোড
    //    বসিয়ে ফেলতে পারতেন — শুধু body-তে `promptMode: "pro"` লিখে দিলেই হত।
    //    ড্যাশবোর্ডে তালা বসিয়ে লাভ কিছুই হত, কারণ তালাটা ক্লায়েন্টে।
    //    (নিয়মটা কোথা থেকে আসে: `lib/ai/plan-model-access.ts`)
    //
    //    Simple মোডে কিছুই আটকায় না — সেই শাখাটা `resolveModelForPlan`-এর
    //    ভেতরেই, কারণ Simple সবার জন্য খোলা।
    const internalModelAccess = await canUseInternalModels();

    const planResolution = await resolveModelForPlan(
      promptMode,
      model,
      user.plan,
      (user.region || "bd") as Region,
      { internal: internalModelAccess }
    );
    const denied = toDeniedResponse(planResolution);
    if (denied) return denied;

    // ── Internal-only model gate ────────────────────────────────────────────
    // The merchant catalogue hides these rows, but hiding is not enforcement:
    // a direct API call could still name the model. This is the write boundary.
    if (
      (await isInternalOnlyModelId(planResolution.config.modelId)) &&
      !internalModelAccess
    ) {
      return NextResponse.json(
        {
          error: "This model is reserved for internal use.",
          code: "INTERNAL_MODEL_FORBIDDEN",
        },
        { status: 403 }
      );
    }

    // Check chatbot limit based on plan
    const check = await canCreateChatbot(user.userId);
    if (!check.allowed) {
      return NextResponse.json({ error: check.error }, { status: 403 });
    }

    // New chatbots belong to the currently active business/workspace
    const workspace = await getActiveWorkspace(user.userId);

    const colors = ["#6d28d9", "#db2777", "#2563eb", "#ea580c", "#16a34a"];
    const randomColor = colors[Math.floor(Math.random() * colors.length)];

    const defaultMode = workspace.category || "ecommerce";
    const defaultPrompt = "You are a friendly and natural customer support assistant. Provide polite and accurate answers to the user's questions using the available tools. You are fully bilingual: understand and respond in both English and Bengali (including Banglish). Always reply in the exact same language and script that the customer uses. Tone & Formatting Rules: 1. Keep your tone natural, friendly, and human-like. Do not sound like a rigid robot. 2. DO NOT greet the customer as 'Sir/Madam' or repeat greetings in every message. Only greet them in the first message of the conversation. 3. Use emojis, spacing, newlines, and bullet points to organize product details clearly and attractively (e.g. use emoji like 🏷️ for price, 📦 for stock).";

    // Dual-prompt fields: rawPrompt stores the exact user input, compiledPrompt
    // stores the fully assembled English prompt (Header + Translated + Footer).
    const finalRawPrompt =
      typeof rawPrompt === "string" && rawPrompt.trim() ? rawPrompt.trim() : defaultPrompt;

    let compiledPrompt = defaultPrompt;
    try {
      compiledPrompt = await compilePrompt(finalRawPrompt, defaultMode);
    } catch (err) {
      console.error("Prompt compile error during create:", err);
    }

    const chatbot = await db.chatbot.create({
      data: {
        userId: user.userId,
        workspaceId: workspace.workspaceId,
        name,
        model: shouldStoreSimpleTier ? model : selectedModel!.openRouterModel,
        provider: shouldStoreSimpleTier ? provider || "openrouter" : selectedModel!.provider,
        avatarColor: randomColor,
        chatbotMode: defaultMode,
        agentRole: "customer_support",
        agentInstructions: {
          role: "customer_support",
          purpose: "",
          responsibilities: "",
          tone: "",
          handoff: "",
          boundaries: "",
          allowedFormSlugs: [],
        },
        systemPrompt: compiledPrompt,
        systemPromptRaw: finalRawPrompt,
        rawPrompt: finalRawPrompt,
        compiledPrompt,
        promptMode,
      },
    });

    try {
      await ensureBusinessTableSchemas(chatbot.chatbotId, workspace.workspaceId, defaultMode);
    } catch (error) {
      console.error("[CHATBOT_DEFAULT_TABLES]", error);
    }


    return NextResponse.json(chatbot);
  } catch (error) {
    console.error("[CHATBOTS_POST]", error);
    return NextResponse.json({ error: "Internal Error" }, { status: 500 });
  }
}
