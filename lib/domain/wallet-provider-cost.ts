import { Prisma } from "@prisma/client";

import {
  WALLET_USD_SCALE,
  type WalletDecimalInput,
} from "@/lib/domain/wallet-billing";

export type WalletUsageCostSource = "provider_reported" | "estimated";

export interface WalletUsageCostResolution {
  providerCostUsd: Prisma.Decimal;
  costSource: WalletUsageCostSource;
}

export interface ResolveWalletUsageCostInput {
  usage: unknown;
  promptTokens: number;
  completionTokens: number;
  promptPriceUsdPerMillion: WalletDecimalInput;
  completionPriceUsdPerMillion: WalletDecimalInput;
}

export const MAX_WALLET_TOKEN_ENVELOPE = 256_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function estimateWalletPromptTokenUpperBound(input: unknown): number {
  let textLength = 0;
  let mediaTokens = 0;

  const visit = (value: unknown): void => {
    if (typeof value === "string") {
      textLength += value.length;
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (!isRecord(value)) return;

    if (value.type === "file") {
      mediaTokens += 128_000;
      return;
    }
    if (
      value.type === "image" ||
      value.type === "image_url" ||
      value.type === "input_audio" ||
      value.type === "audio"
    ) {
      mediaTokens += 8_192;
      for (const [key, nested] of Object.entries(value)) {
        if (key !== "type" && key !== "image_url" && key !== "data") visit(nested);
      }
      return;
    }
    for (const nested of Object.values(value)) visit(nested);
  };

  visit(input);
  return Math.ceil(textLength / 3) + mediaTokens;
}

export function estimateWalletTextTokenUpperBound(input: string | string[]): number {
  const text = Array.isArray(input) ? input.join("\n") : input;
  return Math.ceil(text.length / 3);
}

function parseCost(value: unknown): Prisma.Decimal | null {
  if (typeof value !== "string" && typeof value !== "number") return null;

  let cost: Prisma.Decimal;
  try {
    cost = new Prisma.Decimal(value);
  } catch {
    throw new RangeError("Provider-reported usage cost is invalid.");
  }

  if (!cost.isFinite() || cost.isNegative()) {
    throw new RangeError("Provider-reported usage cost must be finite and non-negative.");
  }

  return cost.toDecimalPlaces(WALLET_USD_SCALE, Prisma.Decimal.ROUND_HALF_UP);
}

function assertTokenCount(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative safe integer.`);
  }
}

function parsePrice(value: WalletDecimalInput, label: string): Prisma.Decimal {
  let price: Prisma.Decimal;
  try {
    price = new Prisma.Decimal(value);
  } catch {
    throw new RangeError(`${label} must be a valid decimal amount.`);
  }

  if (!price.isFinite() || price.isNegative()) {
    throw new RangeError(`${label} must be finite and non-negative.`);
  }

  return price;
}

export function resolveWalletUsageCost(
  input: ResolveWalletUsageCostInput,
): WalletUsageCostResolution {
  assertTokenCount(input.promptTokens, "Prompt token count");
  assertTokenCount(input.completionTokens, "Completion token count");

  const usage = isRecord(input.usage) ? input.usage : null;
  if (usage && Object.prototype.hasOwnProperty.call(usage, "cost")) {
    const reported = parseCost(usage.cost);
    if (reported === null) {
      throw new RangeError("Provider-reported usage cost is missing or malformed.");
    }

    return {
      providerCostUsd: reported,
      costSource: "provider_reported",
    };
  }

  const promptPrice = parsePrice(input.promptPriceUsdPerMillion, "Prompt token price");
  const completionPrice = parsePrice(input.completionPriceUsdPerMillion, "Completion token price");
  const estimatedCost = new Prisma.Decimal(input.promptTokens)
    .mul(promptPrice)
    .plus(new Prisma.Decimal(input.completionTokens).mul(completionPrice))
    .div(1_000_000)
    .toDecimalPlaces(WALLET_USD_SCALE, Prisma.Decimal.ROUND_HALF_UP);

  return {
    providerCostUsd: estimatedCost,
    costSource: "estimated",
  };
}
