import { describe, expect, it } from "vitest";

import {
  estimateWalletPromptTokenUpperBound,
  estimateWalletTextTokenUpperBound,
  resolveWalletUsageCost,
} from "./wallet-provider-cost";

const defaultPrices = {
  promptPriceUsdPerMillion: "3",
  completionPriceUsdPerMillion: "15",
};

describe("resolveWalletUsageCost", () => {
  it("uses OpenRouter's provider-reported cost when present", () => {
    const result = resolveWalletUsageCost({
      usage: { cost: "0.00123456789123", prompt_tokens: 100, completion_tokens: 20 },
      promptTokens: 100,
      completionTokens: 20,
      ...defaultPrices,
    });

    expect(result.providerCostUsd.toFixed(12)).toBe("0.001234567891");
    expect(result.costSource).toBe("provider_reported");
  });

  it("accepts a reported zero cost without replacing it with an estimate", () => {
    const result = resolveWalletUsageCost({
      usage: { cost: 0 },
      promptTokens: 100,
      completionTokens: 20,
      ...defaultPrices,
    });

    expect(result.providerCostUsd.toFixed(12)).toBe("0.000000000000");
    expect(result.costSource).toBe("provider_reported");
  });

  it("estimates cost from the model snapshot when provider cost is absent", () => {
    const result = resolveWalletUsageCost({
      usage: { prompt_tokens: 100, completion_tokens: 20 },
      promptTokens: 100,
      completionTokens: 20,
      ...defaultPrices,
    });

    expect(result.providerCostUsd.toFixed(12)).toBe("0.000600000000");
    expect(result.costSource).toBe("estimated");
  });

  it.each([-1, "NaN", {}, null])("rejects malformed provider cost %s", (cost) => {
    expect(() =>
      resolveWalletUsageCost({
        usage: { cost },
        promptTokens: 1,
        completionTokens: 1,
        ...defaultPrices,
      }),
    ).toThrow(RangeError);
  });

  it("rejects invalid token counts and model prices", () => {
    expect(() =>
      resolveWalletUsageCost({
        usage: {},
        promptTokens: 1.5,
        completionTokens: 0,
        ...defaultPrices,
      }),
    ).toThrow(RangeError);

    expect(() =>
      resolveWalletUsageCost({
        usage: {},
        promptTokens: 0,
        completionTokens: 0,
        ...defaultPrices,
        promptPriceUsdPerMillion: "-1",
      }),
    ).toThrow(RangeError);
  });
});

describe("wallet reservation token bounds", () => {
  it("counts text conservatively and bounds image data without counting its base64 payload as text", () => {
    expect(estimateWalletTextTokenUpperBound("123456")).toBe(2);
    expect(
      estimateWalletPromptTokenUpperBound([
        {
          type: "image_url",
          image_url: { url: `data:image/png;base64,${"a".repeat(12_000)}` },
        },
      ]),
    ).toBe(8_192);
  });

  it("reserves the full supported context envelope for file inputs", () => {
    expect(
      estimateWalletPromptTokenUpperBound([{ type: "file", file: { filename: "guide.pdf" } }]),
    ).toBe(128_000);
  });
});
