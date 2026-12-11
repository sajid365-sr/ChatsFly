import { beforeEach, describe, expect, it, vi } from "vitest";

const { buildDynamicTierMap, getTrustedOpenRouterModels } = vi.hoisted(() => ({
  buildDynamicTierMap: vi.fn(),
  getTrustedOpenRouterModels: vi.fn(),
}));

vi.mock("@/lib/ai/openrouter-service", () => ({
  buildDynamicTierMap,
  getTrustedOpenRouterModels,
  isInternalOnlyModelId: vi.fn(),
}));

import { resolveModelForPlan } from "./chat-models";

describe("resolveModelForPlan", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getTrustedOpenRouterModels.mockResolvedValue([]);
    buildDynamicTierMap.mockResolvedValue({
      fast: { modelId: "deepseek/deepseek-v4-flash", credits: 1, tier: "economy" },
      smart: { modelId: "google/gemini-2.5-flash", credits: 3, tier: "standard" },
      genius: {
        modelId: "meta-llama/llama-3.3-70b-instruct",
        credits: 5,
        tier: "premium",
      },
    });
  });

  it("resolves a stored Genius tier to its configured OpenRouter model ID", async () => {
    const result = await resolveModelForPlan("simple", "genius", "starter", "bd");

    expect(result.status).toBe("allowed");
    expect(result.config.modelId).toBe("meta-llama/llama-3.3-70b-instruct");
  });
});
