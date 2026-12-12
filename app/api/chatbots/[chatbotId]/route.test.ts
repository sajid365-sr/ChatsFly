import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  db: {
    user: { findUnique: vi.fn() },
    chatbot: { update: vi.fn() },
  },
  auth: vi.fn(),
  resolveModelForPlan: vi.fn(),
  toDeniedResponse: vi.fn(),
  canUseInternalModels: vi.fn(),
  isInternalOnlyModelId: vi.fn(),
  normalizeChatModel: vi.fn(),
  compilePrompt: vi.fn(),
  translateToEnglish: vi.fn(),
}));

vi.mock("@/lib/core/db", () => ({ db: mocks.db }));
vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth }));
vi.mock("@/lib/ai/chat-models", () => ({
  normalizeChatModel: mocks.normalizeChatModel,
  resolveModelForPlan: mocks.resolveModelForPlan,
  isInternalOnlyModelId: mocks.isInternalOnlyModelId,
}));
vi.mock("@/lib/ai/plan-model-access", () => ({ toDeniedResponse: mocks.toDeniedResponse }));
vi.mock("@/lib/core/internal-access", () => ({ canUseInternalModels: mocks.canUseInternalModels }));
vi.mock("@/lib/ai/prompt-assembler", () => ({ compilePrompt: mocks.compilePrompt }));
vi.mock("@/lib/ai/translation", () => ({ translateToEnglish: mocks.translateToEnglish }));

import { PUT } from "./route";

describe("PUT /api/chatbots/[chatbotId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ userId: "user-1" });
    mocks.db.user.findUnique.mockResolvedValue({ plan: "starter", region: "bd" });
    mocks.db.chatbot.update.mockResolvedValue({
      chatbotId: "bot-1",
      systemPrompt: "prompt",
      systemPromptRaw: "prompt",
    });
    mocks.resolveModelForPlan.mockResolvedValue({
      status: "allowed",
      config: { modelId: "meta-llama/llama-3.3-70b-instruct", credits: 5, tier: "premium" },
    });
    mocks.toDeniedResponse.mockReturnValue(null);
    mocks.canUseInternalModels.mockResolvedValue(false);
    mocks.isInternalOnlyModelId.mockResolvedValue(false);
  });

  it("replaces a legacy simple tier alias with its resolved model ID", async () => {
    const response = await PUT(
      new Request("http://localhost/api/chatbots/bot-1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "genius", provider: "openrouter", promptMode: "simple" }),
      }),
      { params: Promise.resolve({ chatbotId: "bot-1" }) }
    );

    expect(response.status).toBe(200);
    expect(mocks.resolveModelForPlan).toHaveBeenCalledWith(
      "simple",
      "genius",
      "starter",
      "bd",
      { internal: false }
    );
    expect(mocks.db.chatbot.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          model: "meta-llama/llama-3.3-70b-instruct",
          provider: "openrouter",
        }),
      })
    );
  });
});
