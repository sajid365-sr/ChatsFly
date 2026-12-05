import "server-only";

import {
  getCreditCostByTier,
  MODEL_TIER_MAP,
} from "@/lib/domain/credit-config";
import type { Region } from "@/lib/core/region";
import { checkProModeAccess, type ProModeAccessResult } from "@/lib/ai/plan-model-access";
import {
  buildDynamicTierMap,
  getDynamicModelTier,
  getTrustedOpenRouterModels,
  isInternalOnlyModelId,
  type ChatModelConfig,
  type DynamicTierKey,
  type ResolvedModelConfig,
  type TierOption,
} from "@/lib/ai/openrouter-service";

export type { ChatModelConfig, ResolvedModelConfig, TierOption };
export { isInternalOnlyModelId };

export const LEGACY_CHAT_MODELS: ChatModelConfig[] = [
  {
    provider: "openrouter",
    providerName: "Google",
    model: "google/gemini-2.5-flash",
    label: "Gemini 2.5 Flash",
    openRouterModel: "google/gemini-2.5-flash",
    tier: "economy",
    credits: getCreditCostByTier("economy"),
    note: "Fast and affordable Gemini model",
  },
  {
    provider: "openrouter",
    providerName: "OpenAI",
    model: "openai/gpt-4o-mini",
    label: "GPT-4o Mini",
    openRouterModel: "openai/gpt-4o-mini",
    tier: "economy",
    credits: getCreditCostByTier("economy"),
    note: "Fast, affordable ChatGPT model",
  },
  {
    provider: "openrouter",
    providerName: "Meta",
    model: "meta-llama/llama-3.3-70b-instruct",
    label: "Llama 3.3 70B Instruct",
    openRouterModel: "meta-llama/llama-3.3-70b-instruct",
    tier: "standard",
    credits: getCreditCostByTier("standard"),
    note: "High performance open-source model",
  },
  {
    provider: "openrouter",
    providerName: "OpenAI",
    model: "openai/gpt-4o",
    label: "GPT-4o",
    openRouterModel: "openai/gpt-4o",
    tier: "premium",
    credits: getCreditCostByTier("premium"),
    note: "High intelligence flagship ChatGPT model",
  },
  {
    provider: "openrouter",
    providerName: "Anthropic",
    model: "anthropic/claude-3.5-sonnet",
    label: "Claude 3.5 Sonnet",
    openRouterModel: "anthropic/claude-3.5-sonnet",
    tier: "premium",
    credits: getCreditCostByTier("premium"),
    note: "Top-tier reasoning and coding performance",
  },
];

/**
 * Backward-compatible export for old server imports. Client components should
 * fetch `/api/models/openrouter` instead of importing this server-only module.
 */
export const CHAT_MODELS = LEGACY_CHAT_MODELS;
export const DEFAULT_CHAT_MODEL = LEGACY_CHAT_MODELS[0];

const DEPRECATED_MODEL_ALIASES: Record<string, string> = {
  "google/gemini-3.6-flash": "google/gemini-2.5-flash",
  "google/gemini-flash-1.5-8b": "google/gemini-2.5-flash",
  "google/gemini-flash-1.5": "google/gemini-2.5-flash",
  "google/gemini-2.0-flash-001": "google/gemini-2.5-flash",
  "google/gemini-2.0-flash-lite-001": "google/gemini-2.5-flash",
  "google/gemini-2.5-flash-lite": "google/gemini-2.5-flash",
  "anthropic/claude-3.5-sonnet:beta": "anthropic/claude-3.5-sonnet",
  "anthropic/claude-3.5-sonnet:free": "anthropic/claude-3.5-sonnet",
  "anthropic/claude-3-haiku": "anthropic/claude-3.5-haiku",
  "openai/o1-preview": "openai/gpt-4o",
  "openai/o1-mini": "openai/gpt-4o-mini",
};

function trimModelId(modelId?: string | null) {
  return String(modelId || "").trim();
}

function toResolvedModelConfig(modelId: string): ResolvedModelConfig {
  const tier = MODEL_TIER_MAP[modelId] ?? getDynamicModelTier(modelId);

  return {
    modelId,
    credits: getCreditCostByTier(tier),
    tier,
  };
}

export async function getLiveChatModels(): Promise<ChatModelConfig[]> {
  return getTrustedOpenRouterModels();
}

export async function getDynamicTierMap(): Promise<Record<DynamicTierKey, TierOption>> {
  const models = await getLiveChatModels();
  return buildDynamicTierMap(models);
}

export async function getDefaultResolvedModel(): Promise<ResolvedModelConfig> {
  const tiers = await getDynamicTierMap();
  return tiers.smart || tiers.fast;
}

/**
 * Checks whether a stored OpenRouter model ID is still active. Deprecated or
 * invalid IDs fall back to the current Fast tier model to keep n8n executions
 * from failing at runtime.
 */
export async function getValidatedModelId(storedModelId: string): Promise<string> {
  const models = await getLiveChatModels();
  const activeIds = new Set(models.map((model) => model.openRouterModel));
  const requested = trimModelId(storedModelId);
  const aliased = DEPRECATED_MODEL_ALIASES[requested] || requested;

  if (activeIds.has(aliased)) {
    return aliased;
  }

  const tiers = await buildDynamicTierMap(models);
  return tiers.fast.modelId;
}

export async function normalizeChatModel(provider?: string, model?: string): Promise<ChatModelConfig> {
  const models = await getLiveChatModels();
  const requestedModel = trimModelId(model);
  const aliasedModel = DEPRECATED_MODEL_ALIASES[requestedModel] || requestedModel;

  const found = models.find(
    (candidate) =>
      candidate.model === aliasedModel ||
      candidate.openRouterModel === aliasedModel ||
      `${candidate.provider}|${candidate.model}` === `${provider}|${requestedModel}`
  );

  if (found) return found;

  const fallbackId = await getValidatedModelId(aliasedModel);
  return models.find((candidate) => candidate.openRouterModel === fallbackId) || DEFAULT_CHAT_MODEL;
}

export async function getOpenRouterModel(provider: string, model: string) {
  return (await normalizeChatModel(provider, model)).openRouterModel;
}

export async function resolveModelConfig(
  promptMode: string,
  selectedTierOrModel: string
): Promise<ResolvedModelConfig> {
  const value = trimModelId(selectedTierOrModel);
  const tiers = await getDynamicTierMap();

  if (promptMode === "simple") {
    if (value === "fast" || value === "smart" || value === "genius") {
      return tiers[value];
    }
    if (!value) {
      return tiers.smart;
    }
  }

  const validatedId = await getValidatedModelId(value || tiers.smart.modelId);
  return toResolvedModelConfig(validatedId);
}
/**
 * অনুরোধটা এই plan-এ চলবে কি না — ফলাফলসহ।
 *
 * `ProModeAccessResult`-এর সাথে কেবল `config` যোগ হয়েছে, তাই রুটে এক লাইনেই
 * দুই কাজ সার যায়:
 * ```ts
 * const resolved = await resolveModelForPlan(bot.promptMode, bot.model, user.plan, region);
 * const denied = toDeniedResponse(resolved);
 * if (denied) return denied;
 * const model = resolved.config.modelId;
 * ```
 *
 * ⚠️ মডেল ঠিক করার কাজটা আগে হয়, নিয়ম দেখা হয় তারপর — ক্রমটা ইচ্ছাকৃত।
 *    `resolveModelConfig` alias-কে অন্য id-তে ঠেলে, আর তখন যা **সত্যিই কল হবে**
 *    ও **সত্যিই বিল হবে** সেটাই `config.modelId`। তাই রুটগুলোকে আর কাঁচা মান
 *    নিয়ে ভাবতে হয় না, আর alias দিয়ে বেড়া টপকানোর পথও থাকে না।
 *
 * ⚠️ নিয়মটা **মোডের**, মডেলের নয়: Simple সবার জন্য খোলা, আর Pro কেবল
 *    Starter-এর উপরের plan-গুলোর। প্রশ্নটা তাই একটাই — `promptMode` কি "pro"?
 *    এখানেই সেটা দেখা হয়, কারণ তিনটি রুটই ঠিক এই ফাংশনটা ডাকে; শর্তটা
 *    caller-দের হাতে ছেড়ে দিলে তিন জায়গায় তিনবার লেখা হত, আর একদিন একটায়
 *    বাদ পড়লে সেই রুটটা নীরব ফাঁক হয়ে যেত।
 *
 * ⚠️ `resolveModelConfig` এমন মডেল পেলে যেটা আর নেই, চুপচাপ Fast-এ নেমে যায়।
 *    কিন্তু "এই plan-এ Pro নেই" একেবারে অন্য কথা — সেখানে নেমে যাওয়া নয়,
 *    থেমে জানানো দরকার। নাহলে merchant ভাবতেন তাঁর পছন্দের মডেল চলছে, অথচ
 *    ভেতরে অন্য একটা চলছিল — এই নীরব প্রতিস্থাপনটাই আসল বাগ।
 *
 * ⚠️ এখানে আটকানো মডেলের বদলে অন্য মডেল **খুঁজে দেওয়া হয় না** — ইচ্ছে করেই।
 *    "তাহলে কোনটা চলবে" সেটা merchant-এর সিদ্ধান্ত, আর চুপচাপ বিকল্প বেছে
 *    দেওয়াই এই বাগটার জন্ম দিয়েছিল।
 */
export async function resolveModelForPlan(
  promptMode: string,
  selectedTierOrModel: string,
  plan: string,
  region: Region,
  options: { internal?: boolean } = {}
): Promise<PlanModelResolution> {
  const config = await resolveModelConfig(promptMode, selectedTierOrModel);

  // Simple মোড কেবল Starter-এর জন্য নয় — **সবার** জন্য খোলা। তাই এখানে
  // plan দেখার কিছু নেই; তালাটা কেবল Pro-র গায়ে।
  //
  // Internal/staff accounts are an explicit entitlement bypass: the owner's
  // role is the authorization, not the plan. The `internal_ai_models` flag is
  // checked by the caller (and can still kill the whole capability).
  if (promptMode !== "pro" || options.internal === true) {
    return { status: "allowed", config };
  }

  return { ...checkProModeAccess(plan, region), config };
}

export type PlanModelResolution = ProModeAccessResult & { config: ResolvedModelConfig };

export async function resolveSimpleTierKey(modelId: string): Promise<DynamicTierKey> {
  const id = await getValidatedModelId(modelId);
  const tiers = await getDynamicTierMap();

  for (const [key, config] of Object.entries(tiers) as Array<[DynamicTierKey, ResolvedModelConfig]>) {
    if (config.modelId === id) return key;
  }

  return "smart";
}

export function getDisplayModelLabel(models: ChatModelConfig[], modelId: string) {
  return models.find((model) => model.openRouterModel === modelId)?.label || modelId;
}
