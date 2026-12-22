import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { GET } from "./route";

const params = Promise.resolve({ path: ["models"] });

describe("GET /api/internal/ai-gateway/v1/models", () => {
  beforeEach(() => {
    process.env.N8N_CALLBACK_SECRET = "test-wallet-gateway-secret";
  });

  afterEach(() => {
    delete process.env.N8N_CALLBACK_SECRET;
  });

  it("requires the configured bearer secret", async () => {
    const request = new Request("http://localhost/api/internal/ai-gateway/v1/models", {
      headers: { authorization: "Bearer wrong-secret" },
    });

    const response = await GET(request, { params });

    expect(response.status).toBe(401);
  });

  it("returns an OpenAI-compatible model list for credential validation", async () => {
    const request = new Request("http://localhost/api/internal/ai-gateway/v1/models", {
      headers: { authorization: "Bearer test-wallet-gateway-secret" },
    });

    const response = await GET(request, { params });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ object: "list", data: [] });
  });

  it("does not expose other GET endpoints", async () => {
    const request = new Request("http://localhost/api/internal/ai-gateway/v1/private", {
      headers: { authorization: "Bearer test-wallet-gateway-secret" },
    });

    const response = await GET(request, {
      params: Promise.resolve({ path: ["private"] }),
    });

    expect(response.status).toBe(404);
  });
});
