import { unstable_cache } from "next/cache";
import "server-only";

import { getCreditCostByTier, type ModelTier } from "@/lib/domain/credit-config";
import { isActiveModel } from "@/lib/domain/model-catalog";
import { db } from "@/lib/core/db";
import { getCreditRules, resolveReplyCredits } from "@/lib/ai/credit-resolver";

export type TrustedOpenRouterProvider = "OpenAI" | "Anthropic" | "Google" | "Meta" | "DeepSeek";

export type OpenRouterModel = {
  id: string;
  name?: string;
  canonical_slug?: string;
  created?: number;
  description?: string;
  context_length?: number;
  architecture?: {
    input_modalities?: string[];
    output_modalities?: string[];
    modality?: string;
    tokenizer?: string;
    instruct_type?: string | null;
  };
  pricing?: {
    prompt?: string;
    completion?: string;
    request?: string;
    image?: string;
    web_search?: string;
    internal_reasoning?: string;
    input_cache_read?: string;
    input_cache_write?: string;
  };
  top_provider?: {
    context_length?: number;
    max_completion_tokens?: number | null;
    is_moderated?: boolean;
  };
  supported_parameters?: string[];
  expiration_date?: string | null;
};

export type ChatModelConfig = {
  provider: string;
  providerName: TrustedOpenRouterProvider;
  model: string;
  label: string;
  openRouterModel: string;
  tier: ModelTier;
  credits: number;
  note?: string;
  contextLength?: number;
  created?: number;
  /**
   * Staff-only catalogue row. Execution paths still resolve it (an internal
   * merchant's saved bot must keep answering), but merchant-facing lists and
   * tier-preset fallbacks must exclude it.
   */
  isInternalOnly?: boolean;
};

export type ResolvedModelConfig = {
  /** Exact active OpenRouter model identifier sent to n8n / OpenRouter. */
  modelId: string;
  /** Base credit cost per reply (economy=1, standard=3, premium=5). */
  credits: number;
  /** Credit tier used for billing. */
  tier: ModelTier;
};

export type DynamicTierKey = "fast" | "smart" | "genius";

/**
 * Fast / Smart / Genius কার্ডে দেখানোর জন্য পূর্ণ ছবি।
 *
 * `ResolvedModelConfig`-এর সাথে `effectiveCredits` যোগ হয়েছে — admin-এর
 * টেস্ট-চ্যাট গুণক প্রয়োগের **পর** যা সত্যিই কাটা হবে। ড্যাশবোর্ডে এই সংখ্যাটাই
 * দেখাতে হবে, নাহলে আবার কার্ডে এক মান আর বিলে আরেক মান হয়ে যাবে।
 */
export type TierOption = ResolvedModelConfig & {
  /** base × test-chat multiplier — বিল থেকে হুবহু একই ফাংশনে গণনা করা। */
  effectiveCredits: number;
};

export type OpenRouterModelPayload = {
  models: ChatModelConfig[];
  grouped: Record<TrustedOpenRouterProvider, ChatModelConfig[]>;
  tiers: Record<DynamicTierKey, TierOption>;
  /**
   * admin-নির্ধারিত টেস্ট-চ্যাট গুণক। `tiers`-এর `effectiveCredits`-ই
   * সাধারণত যথেষ্ট, কিন্তু `tiers` কোনো কারণে বাদ পড়লে ক্লায়েন্ট এই
   * সংখ্যাটা দিয়ে নিজেই সঠিক মান বের করতে পারে — অনুমান করতে হয় না।
   */
  testChatMultiplier: number;
};

const REVALIDATE_12_HOURS = 60 * 60 * 12;

const PROVIDER_ORDER: TrustedOpenRouterProvider[] = ["OpenAI", "Anthropic", "Google", "Meta", "DeepSeek"];

const DATED_SNAPSHOT_PATTERN = /-(?:\d{4}-\d{2}-\d{2}|\d{8})(?=$|:)/;
const UNWANTED_MODEL_PATTERN = /\b(batch|experimental|experiment|preview|beta|alpha|test|free|trial)\b|:free/i;

const CURATED_MODEL_LABELS: Record<string, string> = {
  "openai/gpt-4o": "GPT-4o",
  "openai/gpt-4o-mini": "GPT-4o Mini",
  "openai/o1": "OpenAI o1",
  "openai/o1-mini": "OpenAI o1 Mini",
  "openai/o3-mini": "OpenAI o3 Mini",
  "anthropic/claude-3.5-sonnet": "Claude 3.5 Sonnet",
  "anthropic/claude-3.5-haiku": "Claude 3.5 Haiku",
  "anthropic/claude-3-opus": "Claude 3 Opus",
  "google/gemini-2.0-flash-001": "Gemini 2.0 Flash",
  "google/gemini-1.5-pro": "Gemini 1.5 Pro",
  "google/gemini-1.5-flash": "Gemini 1.5 Flash",
  "meta-llama/llama-3.3-70b-instruct": "Llama 3.3 70B Instruct",
  "deepseek/deepseek-r1": "DeepSeek R1",
  "deepseek/deepseek-chat": "DeepSeek V3",
};

const CURATED_MODEL_ORDER = Object.keys(CURATED_MODEL_LABELS);

const FALLBACK_MODELS: ChatModelConfig[] = [
  {
    provider: "openrouter",
    providerName: "Google",
    model: "google/gemini-2.0-flash-001",
    label: "Gemini 2.0 Flash",
    openRouterModel: "google/gemini-2.0-flash-001",
    tier: "economy",
    credits: getCreditCostByTier("economy"),
    note: "Fast trusted fallback model",
  },
  {
    provider: "openrouter",
    providerName: "OpenAI",
    model: "openai/gpt-4o-mini",
    label: "GPT-4o Mini",
    openRouterModel: "openai/gpt-4o-mini",
    tier: "economy",
    credits: getCreditCostByTier("economy"),
    note: "Fast OpenAI fallback model",
  },
  {
    provider: "openrouter",
    providerName: "OpenAI",
    model: "openai/o3-mini",
    label: "OpenAI o3 Mini",
    openRouterModel: "openai/o3-mini",
    tier: "premium",
    credits: getCreditCostByTier("premium"),
    note: "Compact reasoning fallback model",
  },
  {
    provider: "openrouter",
    providerName: "Anthropic",
    model: "anthropic/claude-3.5-sonnet",
    label: "Claude 3.5 Sonnet",
    openRouterModel: "anthropic/claude-3.5-sonnet",
    tier: "premium",
    credits: getCreditCostByTier("premium"),
    note: "Balanced Anthropic fallback model",
  },
  {
    provider: "openrouter",
    providerName: "OpenAI",
    model: "openai/gpt-4o",
    label: "GPT-4o",
    openRouterModel: "openai/gpt-4o",
    tier: "premium",
    credits: getCreditCostByTier("premium"),
    note: "High-intelligence fallback model",
  },
  {
    provider: "openrouter",
    providerName: "Meta",
    model: "meta-llama/llama-3.3-70b-instruct",
    label: "Llama 3.3 70B Instruct",
    openRouterModel: "meta-llama/llama-3.3-70b-instruct",
    tier: "standard",
    credits: getCreditCostByTier("standard"),
    note: "Trusted Meta fallback model",
  },
  {
    provider: "openrouter",
    providerName: "DeepSeek",
    model: "deepseek/deepseek-chat",
    label: "DeepSeek V3",
    openRouterModel: "deepseek/deepseek-chat",
    tier: "standard",
    credits: getCreditCostByTier("standard"),
    note: "Efficient DeepSeek fallback model",
  },
  {
    provider: "openrouter",
    providerName: "DeepSeek",
    model: "deepseek/deepseek-r1",
    label: "DeepSeek R1",
    openRouterModel: "deepseek/deepseek-r1",
    tier: "premium",
    credits: getCreditCostByTier("premium"),
    note: "Reasoning DeepSeek fallback model",
  },
];

function getProviderName(modelId: string): TrustedOpenRouterProvider | null {
  if (/^google\/gemini-/i.test(modelId)) return "Google";
  if (/^openai\/(?:gpt-|o1|o3)/i.test(modelId)) return "OpenAI";
  if (/^anthropic\/claude-/i.test(modelId)) return "Anthropic";
  if (/^meta-llama\/llama-3\.3-/i.test(modelId)) return "Meta";
  if (/^deepseek\/deepseek-/i.test(modelId)) return "DeepSeek";
  return null;
}

function normalizeSnapshotId(modelId: string) {
  return modelId.replace(DATED_SNAPSHOT_PATTERN, "");
}

function canonicalizeCuratedModelId(modelId: string): string | null {
  const id = normalizeSnapshotId(modelId.toLowerCase());

  if (id === "openai/gpt-4o" || id === "openai/gpt-4o-mini") return id;
  if (id === "openai/o1" || id === "openai/o1-mini" || id === "openai/o3-mini") return id;

  if (/^anthropic\/claude-3(?:\.|-)?5-sonnet$/.test(id)) return "anthropic/claude-3.5-sonnet";
  if (/^anthropic\/claude-3(?:\.|-)?5-haiku$/.test(id)) return "anthropic/claude-3.5-haiku";
  if (id === "anthropic/claude-3-opus") return id;

  if (id === "google/gemini-2.0-flash-001") return id;
  if (id === "google/gemini-pro-1.5") return "google/gemini-1.5-pro";
  if (id === "google/gemini-flash-1.5") return "google/gemini-1.5-flash";
  if (id === "google/gemini-1.5-pro" || id === "google/gemini-1.5-flash") return id;

  if (id === "meta-llama/llama-3.3-70b-instruct") return id;

  if (id === "deepseek/deepseek-r1") return id;
  if (id === "deepseek/deepseek-chat" || id === "deepseek/deepseek-chat-v3") return "deepseek/deepseek-chat";

  return null;
}

function isUnwantedModelVariant(model: OpenRouterModel): boolean {
  const searchable = `${model.id} ${model.name || ""}`;
  return UNWANTED_MODEL_PATTERN.test(searchable);
}

function sanitizeDisplayName(model: OpenRouterModel, canonicalId: string) {
  const fallback = CURATED_MODEL_LABELS[canonicalId] || canonicalId;
  const rawName = model.name || fallback;

  return rawName
    .replace(/\s*\([^)]*\d{4}[^)]*\)\s*/g, " ")
    .replace(/\s*\[[^\]]*(?:\d{4}|preview|beta|free|experimental)[^\]]*\]\s*/gi, " ")
    .replace(DATED_SNAPSHOT_PATTERN, "")
    .replace(/\s*[:|-]\s*(?:preview|beta|free|experimental|test)\b.*$/i, "")
    .replace(/\s+/g, " ")
    .trim() || fallback;
}

function isActiveTextModel(model: OpenRouterModel): boolean {
  if (!model.id || model.expiration_date) return false;

  const outputModalities = model.architecture?.output_modalities;
  if (Array.isArray(outputModalities) && outputModalities.length > 0) {
    return outputModalities.includes("text");
  }

  return true;
}

export function getDynamicModelTier(modelId: string): ModelTier {
  const id = modelId.toLowerCase();

  if (id.includes("deepseek-r1") || /^openai\/o[13]/.test(id)) {
    return "premium";
  }

  if (
    id.includes("lite") ||
    id.includes("flash") ||
    id.includes("mini") ||
    id.includes("haiku") ||
    id.includes("8b")
  ) {
    return "economy";
  }

  if (
    id.includes("pro") ||
    id.includes("opus") ||
    id.includes("sonnet") ||
    id.includes("reasoning") ||
    id.includes("70b") ||
    id.includes("120b") ||
    id.includes("405b")
  ) {
    return "premium";
  }

  return "standard";
}

function formatNote(model: OpenRouterModel, tier: ModelTier): string {
  const context = model.context_length ? `${Math.round(model.context_length / 1000)}k context` : null;
  const tierLabel = tier === "economy" ? "Fast" : tier === "premium" ? "High intelligence" : "Balanced";
  return [tierLabel, context].filter(Boolean).join(" • ");
}

function toChatModelConfig(model: OpenRouterModel): ChatModelConfig | null {
  const providerName = getProviderName(model.id);
  const canonicalId = canonicalizeCuratedModelId(model.id);
  if (!providerName || !canonicalId || !isActiveTextModel(model) || isUnwantedModelVariant(model)) return null;

  const tier = getDynamicModelTier(canonicalId);
  return {
    provider: "openrouter",
    providerName,
    model: model.id,
    label: sanitizeDisplayName(model, canonicalId),
    openRouterModel: model.id,
    tier,
    credits: getCreditCostByTier(tier),
    note: formatNote(model, tier),
    contextLength: model.context_length,
    created: model.created,
  };
}

function compareModels(a: ChatModelConfig, b: ChatModelConfig): number {
  const aOrder = CURATED_MODEL_ORDER.indexOf(canonicalizeCuratedModelId(a.openRouterModel) || a.openRouterModel);
  const bOrder = CURATED_MODEL_ORDER.indexOf(canonicalizeCuratedModelId(b.openRouterModel) || b.openRouterModel);
  if (aOrder !== bOrder) return aOrder - bOrder;

  return a.label.localeCompare(b.label);
}

function isCleanAlias(model: ChatModelConfig) {
  return !DATED_SNAPSHOT_PATTERN.test(model.openRouterModel);
}

function dedupeCuratedModels(models: ChatModelConfig[]) {
  const byCanonicalId = new Map<string, ChatModelConfig>();

  for (const model of models) {
    const canonicalId = canonicalizeCuratedModelId(model.openRouterModel);
    if (!canonicalId) continue;

    const existing = byCanonicalId.get(canonicalId);
    if (!existing) {
      byCanonicalId.set(canonicalId, model);
      continue;
    }

    const preferCurrent =
      (isCleanAlias(model) && !isCleanAlias(existing)) ||
      ((model.created || 0) > (existing.created || 0) && isCleanAlias(model) === isCleanAlias(existing));

    if (preferCurrent) {
      byCanonicalId.set(canonicalId, model);
    }
  }

  return Array.from(byCanonicalId.values()).sort(compareModels);
}

async function fetchOpenRouterModels(): Promise<ChatModelConfig[]> {
  const response = await fetch("https://openrouter.ai/api/v1/models", {
    headers: {
      Accept: "application/json",
    },
    next: { revalidate: REVALIDATE_12_HOURS },
  });

  if (!response.ok) {
    throw new Error(`OpenRouter models request failed: ${response.status}`);
  }

  const payload = (await response.json()) as { data?: OpenRouterModel[] };
  const models = Array.isArray(payload.data) ? payload.data : [];
  const seen = new Set<string>();

  return dedupeCuratedModels(models
    .map(toChatModelConfig)
    .filter((model): model is ChatModelConfig => {
      if (!model || seen.has(model.openRouterModel)) return false;
      seen.add(model.openRouterModel);
      return true;
    }));
}

const getCachedOpenRouterModels = unstable_cache(
  fetchOpenRouterModels,
  ["openrouter-live-curated-models-v2"],
  { revalidate: REVALIDATE_12_HOURS }
);

/**
 * admin-নির্ধারিত active মডেলের তালিকা।
 *
 * ⚠️ দুইটা আলাদা উত্তর আছে, আর গুলিয়ে ফেলা যাবে না:
 *
 *      `null` → **কোনো কনফিগারেশনই নেই** (row নেই, বা পুরনো row-তে `models`
 *               ফিল্ডটাই নেই)। কলকারী চাইলে bootstrap করতে পারে।
 *      `[]`   → কনফিগারেশন **আছে**, আর সেটা খালি। এটা সত্যিকারের উত্তর —
 *               admin ইচ্ছে করেই সব বন্ধ রেখেছেন। এর উপর bootstrap চাপালে
 *               ঠিক সেই লিকটাই ফিরে আসে যেটা বন্ধ করা হচ্ছে।
 *
 * আগে খালি লিস্টেও `null` ফেরত আসত, তাই `getTrustedOpenRouterModels` খালি
 * ক্যাটালগকে "কিছুই সেট করা নেই" ভেবে পুরো OpenRouter লাইভ তালিকা ঢুকিয়ে দিত।
 */
export async function getActiveMerchantModelsFromDb(): Promise<ChatModelConfig[] | null> {
  try {
    const setting = (db as any).platformSetting
      ? await (db as any).platformSetting.findUnique({
          where: { key: "ai_credit_rules" },
        })
      : null;

    if (!setting || !setting.value) return null;

    const val = setting.value as Record<string, unknown>;
    // `length === 0` শর্তটা ইচ্ছে করেই নেই — খালি অ্যারে একটা বৈধ উত্তর।
    if (!Array.isArray(val.models)) return null;

    return val.models
      .filter(isActiveModel)
      .map((m: any) => {
        const providerName = getProviderName(m.id) || (m.provider as TrustedOpenRouterProvider) || "OpenAI";
        const tier = (m.tier || "Standard").toLowerCase() as ModelTier;
        return {
          provider: "openrouter",
          providerName,
          model: m.id,
          label: m.name || m.id,
          openRouterModel: m.id,
          tier,
          credits: m.credits || 1,
          note: `${m.tier || "Standard"} • ${m.credits || 1} credit${(m.credits || 1) > 1 ? "s" : ""}`,
          contextLength: m.contextWindow || 128000,
          isInternalOnly: m.isInternalOnly === true,
        };
      });
  } catch (error) {
    console.error("[GET_ACTIVE_MERCHANT_MODELS_DB]", error);
    // ডেটাবেস পড়া গেল না — অর্থাৎ admin-এর পছন্দ অজানা। অজানার জায়গায়
    // লাইভ ক্যাটালগ বসিয়ে দিলে বন্ধ করা মডেলও merchant-এর কাছে চলে যেত,
    // তাই খালি লিস্ট ফেরত দেওয়া হয় (null নয় — null মানে "bootstrap করো")।
    return [];
  }
}

/**
 * Is this exact catalogue model marked staff-only?
 *
 * Used at the *selection* boundaries (chatbot create/update, dashboard test
 * chat) so a merchant cannot pick an internal-only model by calling the API
 * directly. Execution paths stay permissive on purpose: the bot owner was
 * already authorised when the model was saved, and a customer's widget must
 * keep answering with a model that was legitimately configured.
 *
 * Infrastructure errors return `false` (not staff-only): an outage must not
 * turn normal model saves into "reserved for internal use" errors. An unknown
 * id also returns `false` — the normal catalogue/alias resolution has already
 * run and skipped it.
 */
export async function isInternalOnlyModelId(modelId: string): Promise<boolean> {
  const requested = String(modelId ?? "").trim();
  if (!requested) return false;

  try {
    const setting = await db.platformSetting.findUnique({
      where: { key: "ai_credit_rules" },
    });
    const value = setting?.value as Record<string, unknown> | null | undefined;
    if (!Array.isArray(value?.models)) return false;

    const found = (value.models as Array<{ id?: string; isInternalOnly?: boolean }>).find(
      (model) => model?.id === requested
    );
    return found?.isInternalOnly === true;
  } catch (error) {
    console.error("[INTERNAL_ONLY_MODEL_CHECK]", error);
    return false;
  }
}

export async function getTrustedOpenRouterModels(): Promise<ChatModelConfig[]> {
  try {
    const dbActive = await getActiveMerchantModelsFromDb();

    // ⚠️ `dbActive && dbActive.length > 0` ছিল আগে। খালি লিস্টও এখন বৈধ উত্তর,
    //    তাই শুধু `null` (কনফিগারেশনই নেই) হলেই নিচের bootstrap-এ যাওয়া হয়।
    //    বাকি সব ক্ষেত্রে — খালি হলেও — admin-এর সিদ্ধান্তই শেষ কথা।
    if (dbActive) return dbActive;

    const models = await getCachedOpenRouterModels();
    return models.length > 0 ? models : FALLBACK_MODELS;
  } catch (error) {
    console.error("[OPENROUTER_MODELS_FETCH_ERROR]", error);
    return FALLBACK_MODELS;
  }
}

export function groupOpenRouterModels(models: ChatModelConfig[]) {
  return PROVIDER_ORDER.reduce((acc, provider) => {
    acc[provider] = models.filter((model) => model.providerName === provider);
    return acc;
  }, {} as Record<TrustedOpenRouterProvider, ChatModelConfig[]>);
}

function pickPreferredModel(models: ChatModelConfig[], preferredIds: string[], fallbackTier: ModelTier) {
  for (const id of preferredIds) {
    const exact = models.find((model) => model.openRouterModel === id);
    if (exact) return exact;
  }

  return (
    models.find((model) => model.tier === fallbackTier) ||
    models.find((model) => model.tier === "standard") ||
    models[0] ||
    FALLBACK_MODELS[0]
  );
}

// ─── Admin-এর Quick Setup Presets ─────────────────────────────────────────────
//
// `/admin/ai-settings`-এর "Quick Setup Presets" কার্ডে admin যে তিনটি মডেল
// বাছেন, সেটাই ড্যাশবোর্ডের Fast / Smart / Genius। আগে এই ফাইল সেই পছন্দ
// **সম্পূর্ণ উপেক্ষা করত** আর নিজের হার্ডকড তালিকা থেকে মডেল বাছত — তাই admin
// panel-এ Fast = Gemini দেখালেও ড্যাশবোর্ডে অন্য মডেল চলত।

const SETTING_KEY = "ai_credit_rules";

export interface QuickSetupPresets {
  fastModel: string;
  smartModel: string;
  geniusModel: string;
}

/**
 * admin-নির্ধারিত preset মডেলগুলো — **প্রতিবার DB থেকেই** পড়া হয়।
 *
 * ⚠️ এখানে **সময়ভিত্তিক** cache ইচ্ছে করেই নেই — আগে ছিল, আর সমস্যাটা ছিল এই:
 *    route handler-প্রতি আলাদা module instance থাকায় admin save-এর পরে
 *    ডাকা reset কেবল নিজের bundle-এ কাজ করত, আর ড্যাশবোর্ড পুরনো preset
 *    ধরে বসে থাকত। (এই ফাংশনটি এক request-এ একবারই ডাকা হয়, তাই সেখানে
 *    request-scoped `React.cache`-এর প্রশ্নই ওঠে না।)
 *
 * কিছুই সেট না থাকলে `null` — তখন পুরনো preferred-id নিয়মে ফিরে যাওয়া হয়।
 */
export async function getQuickSetupPresets(): Promise<QuickSetupPresets | null> {
  try {
    const setting = await db.platformSetting.findUnique({ where: { key: SETTING_KEY } });
    const value = setting?.value as Record<string, unknown> | null | undefined;
    const quickSetup = value?.quickSetup as Record<string, unknown> | undefined;

    const pick = (key: keyof QuickSetupPresets) =>
      typeof quickSetup?.[key] === "string" ? (quickSetup[key] as string).trim() : "";

    const presets = {
      fastModel: pick("fastModel"),
      smartModel: pick("smartModel"),
      geniusModel: pick("geniusModel"),
    };

    return presets.fastModel || presets.smartModel || presets.geniusModel ? presets : null;
  } catch (error) {
    console.error("[OPENROUTER_PRESETS] Failed to read quickSetup:", error);
    return null;
  }
}

// preset মডেলটি DB-তে নিষ্ক্রিয়/ডিপ্রিকেট হলে কোন ক্রমে খোঁজা হবে
const TIER_FALLBACK_IDS: Record<DynamicTierKey, string[]> = {
  fast: ["google/gemini-2.5-flash", "google/gemini-2.0-flash-001", "openai/gpt-4o-mini"],
  smart: ["openai/gpt-4o", "anthropic/claude-3.5-sonnet", "google/gemini-1.5-pro", "deepseek/deepseek-chat"],
  genius: ["anthropic/claude-sonnet-4", "openai/o1", "openai/o3-mini", "deepseek/deepseek-r1"],
};

const TIER_FALLBACK_TIER: Record<DynamicTierKey, ModelTier> = {
  fast: "economy",
  smart: "standard",
  genius: "premium",
};

/**
 * একই ফাংশন দিয়ে credit গণনা করা হয় যা দিয়ে আসলে কাটা হয়
 * (`resolveReplyCredits`)। এটাই নিশ্চিত করে কার্ডে যা দেখানো হয় আর বিলে যা
 * কাটা হয় তা **কখনো আলাদা হতে পারে না** — admin credit মান বা গুণক যা-ই
 * বদলান, দুটো একসাথে বদলাবে।
 */
async function toTierOption(model: ChatModelConfig): Promise<TierOption> {
  const resolved = await resolveReplyCredits(model.openRouterModel, { isTestChat: true });

  return {
    modelId: model.openRouterModel,
    credits: resolved.baseCredits,
    tier: resolved.tier,
    effectiveCredits: resolved.credits,
  };
}

export async function buildDynamicTierMap(
  models: ChatModelConfig[]
): Promise<Record<DynamicTierKey, TierOption>> {
  // ⚠️ আগে এখানে `models.length > 0 ? models : FALLBACK_MODELS` ছিল — অর্থাৎ
  //    খালি ক্যাটালগকে হার্ডকড তালিকা দিয়ে ঢেকে দেওয়া হত। ওটা সরানো হয়েছে:
  //    merchant route-এ আর খালি লিস্ট আসে না (admin panel কমপক্ষে
  //    `MIN_ACTIVE_MODELS`-টা মডেল অন রাখতে বাধ্য করে), আর ধরলেও সত্যিকারের
  //    খালি উত্তরটা চাপা দেওয়া উচিত নয়।
  // Fast / Smart / Genius are platform-wide presets paid for by every plan, so
  // they must never resolve to a staff-only row. Filtering here protects both
  // the admin-selected preset (validated elsewhere) and the tier fallback.
  const selectable = models.filter((model) => model.isInternalOnly !== true);
  const presets = await getQuickSetupPresets();

  // admin-এর বাছা মডেলই আগে। সেটা তালিকায় না থাকলে (নিষ্ক্রিয়/ডিপ্রিকেট)
  // পুরনো preferred-id নিয়মে ফিরে যাই, যাতে tier কখনো খালি না থাকে।
  const pickTier = (key: DynamicTierKey) => {
    const presetId = presets?.[`${key}Model` as keyof QuickSetupPresets];
    const fromPreset = presetId
      ? selectable.find((model) => model.openRouterModel === presetId)
      : undefined;

    return fromPreset ?? pickPreferredModel(selectable, TIER_FALLBACK_IDS[key], TIER_FALLBACK_TIER[key]);
  };

  const [fast, smart, genius] = await Promise.all([
    toTierOption(pickTier("fast")),
    toTierOption(pickTier("smart")),
    toTierOption(pickTier("genius")),
  ]);

  return { fast, smart, genius };
}

export async function getOpenRouterModelPayload(
  options: { includeInternalOnly?: boolean } = {}
): Promise<OpenRouterModelPayload> {
  const allModels = await getTrustedOpenRouterModels();
  const models = options.includeInternalOnly
    ? allModels
    : allModels.filter((model) => model.isInternalOnly !== true);
  const rules = await getCreditRules();

  return {
    models,
    grouped: groupOpenRouterModels(models),
    // Tiers are platform presets; `buildDynamicTierMap` filters staff-only rows
    // itself, so they stay safe even when the caller saw the internal list.
    tiers: await buildDynamicTierMap(allModels),
    testChatMultiplier: rules.testChatMultiplier,
  };
}
