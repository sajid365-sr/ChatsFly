import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "@/lib/core/db";
import { isFeatureEnabled } from "@/lib/core/feature-flags";
import { timingSafeEqualString } from "@/lib/core/timing-safe";
import {
  estimateWalletPromptTokenUpperBound,
  estimateWalletTextTokenUpperBound,
  MAX_WALLET_TOKEN_ENVELOPE,
  resolveWalletUsageCost,
} from "@/lib/domain/wallet-provider-cost";
import { resolveModelPrice } from "@/lib/ai/model-pricing";
import {
  buildOpenRouterRequestBody,
  type OpenRouterMeteredEndpoint,
} from "@/lib/ai/openrouter-request";
import {
  estimateWalletReservationBdt,
  reserveWalletUsage,
  resolveWalletUsageOwner,
  settleWalletUsage,
  type WalletUsageOwner,
} from "@/lib/services/wallet-usage-billing";

export const runtime = "nodejs";

const walletMetadataSchema = z.object({
  chatbotId: z.string().min(1).max(200),
  runId: z.string().min(1).max(128).optional(),
  sessionId: z.string().min(1).max(200).optional(),
  channel: z.string().min(1).max(32).optional(),
}).passthrough();

const chatRequestSchema = z.object({
  model: z.string().min(1).max(200),
  messages: z.array(z.unknown()).min(1),
  metadata: walletMetadataSchema,
  max_tokens: z.number().int().positive().max(MAX_WALLET_TOKEN_ENVELOPE).optional(),
  max_completion_tokens: z.number().int().positive().max(MAX_WALLET_TOKEN_ENVELOPE).optional(),
  stream: z.boolean().optional(),
}).passthrough();

const embeddingRequestSchema = z.object({
  model: z.string().min(1).max(400),
  input: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
}).passthrough();

const MAX_BODY_BYTES = 25 * 1024 * 1024;
const OPENROUTER_API_BASE = "https://openrouter.ai/api/v1";

interface WalletRequestContext {
  owner: WalletUsageOwner;
  runId: string;
  chatbotId: string;
  sessionId?: string;
  channel: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readBearerToken(request: Request): string | null {
  const authorization = request.headers.get("authorization");
  if (authorization?.startsWith("Bearer ")) return authorization.slice(7).trim();
  return request.headers.get("x-callback-secret");
}

function authorizeGatewayRequest(request: Request): NextResponse | null {
  const expectedSecret = process.env.N8N_CALLBACK_SECRET;
  if (!expectedSecret) {
    console.error("[WALLET_AI_GATEWAY] N8N_CALLBACK_SECRET is not configured.");
    return NextResponse.json(
      { error: { message: "Gateway is not configured." } },
      { status: 503 }
    );
  }
  if (!timingSafeEqualString(readBearerToken(request), expectedSecret)) {
    return NextResponse.json(
      { error: { message: "Unauthorized." } },
      { status: 401 }
    );
  }
  return null;
}

function resolveEmbeddingModelAlias(value: string): { chatbotId: string; modelId: string } | null {
  const parts = value.split("/");
  if (parts.length < 3 || parts[0] !== "chatsfly") return null;
  return {
    chatbotId: parts[1],
    modelId: parts.slice(2).join("/"),
  };
}

async function getWalletContext(
  chatbotId: string,
  values: { runId?: string; sessionId?: string; channel?: string },
): Promise<WalletRequestContext> {
  const owner = await resolveWalletUsageOwner({ chatbotId });
  if (!(await isFeatureEnabled("payg_wallet_billing", {
    userId: owner.userId,
    workspaceId: owner.workspaceId,
  }))) {
    throw new WalletBillingDisabledError();
  }
  if (owner.workspaceId) {
    const workspace = await db.workspace.findUnique({
      where: { workspaceId: owner.workspaceId },
      select: { status: true },
    });
    if (!workspace || workspace.status === "suspended") {
      throw new WalletContextError("workspace_suspended");
    }
  }
  return {
    owner,
    runId: values.runId ?? randomUUID(),
    chatbotId,
    ...(values.sessionId ? { sessionId: values.sessionId } : {}),
    channel: values.channel ?? "web",
  };
}

class WalletContextError extends Error {
  constructor(readonly code: "workspace_suspended") {
    super("Workspace is unavailable.");
  }
}

class WalletBillingDisabledError extends Error {}

function getTokenLimit(body: Record<string, unknown>): number | null {
  const value = body.max_tokens ?? body.max_completion_tokens;
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : null;
}

function getUsageCount(usage: unknown, key: string, fallback: number): number {
  if (!isRecord(usage)) return fallback;
  const value = usage[key];
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : fallback;
}

function estimateCompletionTokens(response: unknown): number {
  if (!isRecord(response) || !Array.isArray(response.choices)) return 0;
  const text = response.choices
    .map((choice) => {
      if (!isRecord(choice) || !isRecord(choice.message)) return "";
      const content = choice.message.content;
      const toolCalls = choice.message.tool_calls;
      return [
        typeof content === "string" ? content : "",
        Array.isArray(toolCalls) ? JSON.stringify(toolCalls) : "",
      ].join(" ");
    })
    .join(" ");
  return Math.ceil(text.length / 3);
}

async function createReservation(input: {
  context: WalletRequestContext;
  modelId: string;
  promptTokenUpperBound: number;
  completionTokenLimit: number;
}): Promise<{ reservationId: string; idempotencyKey: string }> {
  const idempotencyKey = `n8n:${input.context.runId}:${randomUUID()}`;
  const amountBdt = await estimateWalletReservationBdt({
    modelId: input.modelId,
    promptTokenUpperBound: input.promptTokenUpperBound,
    completionTokenLimit: input.completionTokenLimit,
  });
  const reservation = await reserveWalletUsage({
    userId: input.context.owner.userId,
    amountBdt,
    idempotencyKey,
    referenceType: "ai_generation",
    referenceId: input.context.runId,
  });
  return { reservationId: reservation.reservationId, idempotencyKey };
}

async function settleProviderResponse(input: {
  context: WalletRequestContext;
  reservation: { reservationId: string; idempotencyKey: string };
  providerResponse: unknown;
  modelId: string;
  promptTokens: number;
  completionTokens: number;
}): Promise<"settled" | "review_required"> {
  const response = isRecord(input.providerResponse) ? input.providerResponse : {};
  const usage = response.usage;
  const generationId = typeof response.id === "string" ? response.id : undefined;
  const price = await resolveModelPrice(input.modelId);
  let cost;
  try {
    cost = resolveWalletUsageCost({
      usage,
      promptTokens: input.promptTokens,
      completionTokens: input.completionTokens,
      promptPriceUsdPerMillion: price.promptPrice,
      completionPriceUsdPerMillion: price.completionPrice,
    });
  } catch (error) {
    await settleWalletUsage({
      userId: input.context.owner.userId,
      reservationId: input.reservation.reservationId,
      provider: "openrouter",
      modelId: input.modelId,
      costSource: "estimated",
      inputTokens: input.promptTokens,
      outputTokens: input.completionTokens,
      idempotencyKey: input.reservation.idempotencyKey,
      runId: input.context.runId,
      generationId,
      workspaceId: input.context.owner.workspaceId ?? undefined,
    });
    console.error("[WALLET_AI_GATEWAY] provider returned invalid usage cost", error);
    return "review_required";
  }

  const settled = await settleWalletUsage({
    userId: input.context.owner.userId,
    reservationId: input.reservation.reservationId,
    provider: "openrouter",
    modelId: input.modelId,
    providerCostUsd: cost.providerCostUsd,
    costSource: cost.costSource,
    inputTokens: input.promptTokens,
    outputTokens: input.completionTokens,
    idempotencyKey: input.reservation.idempotencyKey,
    runId: input.context.runId,
    generationId,
    workspaceId: input.context.owner.workspaceId ?? undefined,
  });
  return settled.status;
}

async function holdForReview(input: {
  context: WalletRequestContext;
  reservation: { reservationId: string; idempotencyKey: string };
  modelId: string;
}): Promise<void> {
  await settleWalletUsage({
    userId: input.context.owner.userId,
    reservationId: input.reservation.reservationId,
    provider: "openrouter",
    modelId: input.modelId,
    costSource: "estimated",
    inputTokens: 0,
    outputTokens: 0,
    idempotencyKey: input.reservation.idempotencyKey,
    runId: input.context.runId,
    workspaceId: input.context.owner.workspaceId ?? undefined,
  });
}

async function proxyRequest(input: {
  endpoint: OpenRouterMeteredEndpoint;
  providerBody: Record<string, unknown>;
  context: WalletRequestContext;
  modelId: string;
  promptTokenUpperBound: number;
  completionTokenLimit: number;
}): Promise<Response> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: { message: "AI provider is not configured." } }, { status: 503 });
  }
  const reservation = await createReservation(input);
  const providerBody = buildOpenRouterRequestBody(
    input.endpoint,
    input.providerBody,
    input.modelId,
  );
  let upstream: Response;
  try {
    upstream = await fetch(`${OPENROUTER_API_BASE}/${input.endpoint}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL ?? "https://chatsfly.com",
        "X-Title": "ChatsFly",
      },
      body: JSON.stringify(providerBody),
      signal: AbortSignal.timeout(90_000),
      cache: "no-store",
    });
  } catch (error) {
    await holdForReview({ context: input.context, reservation, modelId: input.modelId });
    console.error("[WALLET_AI_GATEWAY] provider request outcome is unknown", error);
    return NextResponse.json({ error: { message: "Provider outcome requires reconciliation." } }, { status: 502 });
  }

  const rawBody = await upstream.text();
  let providerResponse: unknown;
  try {
    providerResponse = rawBody ? JSON.parse(rawBody) : null;
  } catch (error) {
    await holdForReview({ context: input.context, reservation, modelId: input.modelId });
    console.error("[WALLET_AI_GATEWAY] provider returned an invalid response body", error);
    return NextResponse.json({ error: { message: "Provider response requires reconciliation." } }, { status: 502 });
  }

  if (!upstream.ok) {
    await holdForReview({ context: input.context, reservation, modelId: input.modelId });
    return NextResponse.json(providerResponse ?? { error: { message: "Provider request failed." } }, {
      status: upstream.status,
    });
  }

  const responseRecord = isRecord(providerResponse) ? providerResponse : {};
  const usage = responseRecord.usage;
  const promptTokens = getUsageCount(usage, "prompt_tokens", input.promptTokenUpperBound);
  const completionTokens = getUsageCount(
    usage,
    "completion_tokens",
    estimateCompletionTokens(providerResponse),
  );
  const settlementStatus = await settleProviderResponse({
    context: input.context,
    reservation,
    providerResponse,
    modelId: input.modelId,
    promptTokens,
    completionTokens,
  });
  if (settlementStatus !== "settled") {
    return NextResponse.json({ error: { message: "Wallet settlement requires review." } }, { status: 402 });
  }

  return NextResponse.json(providerResponse);
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const authError = authorizeGatewayRequest(request);
  if (authError) return authError;

  const { path } = await params;
  if (path.join("/") !== "models") {
    return NextResponse.json(
      { error: { message: "Unsupported AI gateway endpoint." } },
      { status: 404 }
    );
  }

  // Model choices are resolved per chatbot; this list is for n8n credential validation.
  return NextResponse.json({ object: "list", data: [] });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const authError = authorizeGatewayRequest(request);
  if (authError) return authError;
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
    return NextResponse.json({ error: { message: "Request body is too large." } }, { status: 413 });
  }

  const { path } = await params;
  const endpoint = path.join("/");
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: { message: "Invalid JSON body." } }, { status: 400 });
  }
  if (!isRecord(rawBody)) {
    return NextResponse.json({ error: { message: "Request body must be an object." } }, { status: 400 });
  }

  if (endpoint === "chat/completions") {
    const parsed = chatRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: { message: "Invalid chat completion request." } }, { status: 400 });
    }
    if (parsed.data.stream === true) {
      return NextResponse.json({ error: { message: "Streaming responses are not supported by wallet billing." } }, { status: 400 });
    }
    const tokenLimit = getTokenLimit(parsed.data);
    const promptTokenUpperBound = estimateWalletPromptTokenUpperBound(parsed.data.messages);
    if (
      tokenLimit === null ||
      promptTokenUpperBound + tokenLimit > MAX_WALLET_TOKEN_ENVELOPE
    ) {
      return NextResponse.json({ error: { message: "A bounded token limit is required." } }, { status: 400 });
    }

    let context: WalletRequestContext;
    try {
      context = await getWalletContext(parsed.data.metadata.chatbotId, {
        runId: parsed.data.metadata.runId,
        sessionId: parsed.data.metadata.sessionId,
        channel: parsed.data.metadata.channel,
      });
    } catch (error) {
      if (error instanceof WalletContextError) {
        return NextResponse.json({ error: { message: "Workspace is unavailable." } }, { status: 403 });
      }
      if (error instanceof WalletBillingDisabledError) {
        return NextResponse.json({ error: { message: "Wallet billing is disabled." } }, { status: 503 });
      }
      console.error("[WALLET_AI_GATEWAY] could not resolve chatbot wallet owner", error);
      return NextResponse.json({ error: { message: "Wallet is unavailable." } }, { status: 402 });
    }

    const providerBody: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(parsed.data)) {
      if (key !== "metadata") providerBody[key] = value;
    }
    return proxyRequest({
      endpoint,
      providerBody,
      context,
      modelId: parsed.data.model,
      promptTokenUpperBound,
      completionTokenLimit: tokenLimit,
    });
  }

  if (endpoint === "embeddings") {
    const parsed = embeddingRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: { message: "Invalid embedding request." } }, { status: 400 });
    }
    const alias = resolveEmbeddingModelAlias(parsed.data.model);
    if (!alias?.chatbotId || !alias.modelId) {
      return NextResponse.json({ error: { message: "A wallet-scoped embedding model is required." } }, { status: 400 });
    }
    const promptTokenUpperBound = estimateWalletTextTokenUpperBound(parsed.data.input);
    if (promptTokenUpperBound > MAX_WALLET_TOKEN_ENVELOPE) {
      return NextResponse.json({ error: { message: "Embedding input exceeds the supported limit." } }, { status: 413 });
    }

    let context: WalletRequestContext;
    try {
      context = await getWalletContext(alias.chatbotId, {});
    } catch (error) {
      if (error instanceof WalletContextError) {
        return NextResponse.json({ error: { message: "Workspace is unavailable." } }, { status: 403 });
      }
      if (error instanceof WalletBillingDisabledError) {
        return NextResponse.json({ error: { message: "Wallet billing is disabled." } }, { status: 503 });
      }
      console.error("[WALLET_AI_GATEWAY] could not resolve embedding wallet owner", error);
      return NextResponse.json({ error: { message: "Wallet is unavailable." } }, { status: 402 });
    }

    return proxyRequest({
      endpoint,
      providerBody: parsed.data,
      context,
      modelId: alias.modelId,
      promptTokenUpperBound,
      completionTokenLimit: 0,
    });
  }

  return NextResponse.json({ error: { message: "Unsupported AI gateway endpoint." } }, { status: 404 });
}
