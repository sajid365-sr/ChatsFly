import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  db: {
    chatbot: { create: vi.fn() },
  },
  getAndSyncUser: vi.fn(),
  resolveModelForPlan: vi.fn(),
  toDeniedResponse: vi.fn(),
  canUseInternalModels: vi.fn(),
  isInternalOnlyModelId: vi.fn(),
  canCreateChatbot: vi.fn(),
  getActiveWorkspace: vi.fn(),
  compilePrompt: vi.fn(),
  ensureBusinessTableSchemas: vi.fn(),
}));

vi.mock("@/lib/core/db", () => ({ db: mocks.db }));
vi.mock("@/lib/core/auth", () => ({ getAndSyncUser: mocks.getAndSyncUser }));
vi.mock("@/lib/ai/chat-models", () => ({
  DEFAULT_CHAT_MODEL: { model: "openai/gpt-4o-mini", provider: "openrouter" },
  resolveModelForPlan: mocks.resolveModelForPlan,
  isInternalOnlyModelId: mocks.isInternalOnlyModelId,
}));
vi.mock("@/lib/ai/plan-model-access", () => ({ toDeniedResponse: mocks.toDeniedResponse }));
vi.mock("@/lib/core/internal-access", () => ({ canUseInternalModels: mocks.canUseInternalModels }));
vi.mock("@/lib/domain/usage-limit", () => ({ canCreateChatbot: mocks.canCreateChatbot }));
vi.mock("@/lib/core/workspace-server", () => ({ getActiveWorkspace: mocks.getActiveWorkspace }));
vi.mock("@/lib/ai/prompt-assembler", () => ({ compilePrompt: mocks.compilePrompt }));
vi.mock("@/lib/domain/business-zone", () => ({
  ensureBusinessTableSchemas: mocks.ensureBusinessTableSchemas,
}));

import { POST } from "./route";

describe("POST /api/chatbots", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAndSyncUser.mockResolvedValue({ userId: "user-1", plan: "starter", region: "bd" });
    mocks.resolveModelForPlan.mockResolvedValue({
      status: "allowed",
      config: { modelId: "openai/gpt-4o-mini", credits: 3, tier: "standard" },
    });
    mocks.toDeniedResponse.mockReturnValue(null);
    mocks.canUseInternalModels.mockResolvedValue(false);
    mocks.isInternalOnlyModelId.mockResolvedValue(false);
    mocks.canCreateChatbot.mockResolvedValue({ allowed: true });
    mocks.getActiveWorkspace.mockResolvedValue({ workspaceId: "workspace-1", category: "support" });
    mocks.compilePrompt.mockResolvedValue("compiled prompt");
    mocks.ensureBusinessTableSchemas.mockResolvedValue(undefined);
    mocks.db.chatbot.create.mockResolvedValue({ chatbotId: "bot-1" });
  });

  it("persists the resolved model ID for a simple tier selection", async () => {
    const response = await POST(
      new Request("http://localhost/api/chatbots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Support bot", model: "smart", provider: "openrouter" }),
      })
    );

    expect(response.status).toBe(200);
    expect(mocks.resolveModelForPlan).toHaveBeenCalledWith(
      "simple",
      "smart",
      "starter",
      "bd",
      { internal: false }
    );
    expect(mocks.db.chatbot.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          model: "openai/gpt-4o-mini",
          provider: "openrouter",
        }),
      })
    );
  });
});
