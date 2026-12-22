export type OpenRouterMeteredEndpoint = "chat/completions" | "embeddings";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function buildOpenRouterRequestBody(
  endpoint: OpenRouterMeteredEndpoint,
  requestBody: Record<string, unknown>,
  modelId: string,
): Record<string, unknown> {
  const providerBody: Record<string, unknown> = {
    ...requestBody,
    model: modelId,
  };

  if (endpoint === "chat/completions") {
    providerBody.usage = {
      ...(isRecord(requestBody.usage) ? requestBody.usage : {}),
      include: true,
    };
  } else {
    delete providerBody.usage;
  }

  return providerBody;
}
