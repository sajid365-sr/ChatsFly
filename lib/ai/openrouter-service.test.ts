import { beforeEach, describe, expect, it, vi } from "vitest";

const { findUnique, resolveReplyCredits } = vi.hoisted(() => ({
  findUnique: vi.fn(),
  resolveReplyCredits: vi.fn(),
}));

vi.mock("@/lib/core/db", () => ({
  db: { platformSetting: { findUnique } },
}));

vi.mock("@/lib/ai/credit-resolver", () => ({
  getCreditRules: vi.fn(),
  resolveReplyCredits,
}));

import { buildDynamicTierMap, type ChatModelConfig } from "./openrouter-service";

describe("buildDynamicTierMap", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findUnique.mockResolvedValue({
      value: {
        quickSetup: {
          fastModel: "google/gemini-2.5-flash",
          smartModel: "google/gemini-2.5-pro",
          geniusModel: "meta-llama/llama-3.3-70b-instruct",
        },
      },
    });
    resolveReplyCredits.mockResolvedValue({
      baseCredits: 5,
      credits: 5,
      tier: "premium",
    });
  });

  it("resolves the Genius tier to the model selected in Admin AI Settings", async () => {
    const models: ChatModelConfig[] = [
      {
        provider: "openrouter",
        providerName: "Google",
        model: "google/gemini-2.5-flash",
        label: "Gemini Flash",
        openRouterModel: "google/gemini-2.5-flash",
        tier: "economy",
        credits: 1,
      },
      {
        provider: "openrouter",
        providerName: "Google",
        model: "google/gemini-2.5-pro",
        label: "Gemini Pro",
        openRouterModel: "google/gemini-2.5-pro",
        tier: "standard",
        credits: 3,
      },
      {
        provider: "openrouter",
        providerName: "Meta",
        model: "meta-llama/llama-3.3-70b-instruct",
        label: "Llama 3.3 70B Instruct",
        openRouterModel: "meta-llama/llama-3.3-70b-instruct",
        tier: "premium",
        credits: 5,
      },
    ];

    const tiers = await buildDynamicTierMap(models);

    expect(tiers.genius.modelId).toBe("meta-llama/llama-3.3-70b-instruct");
  });
});
