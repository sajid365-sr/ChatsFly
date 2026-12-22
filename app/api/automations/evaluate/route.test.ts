import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { findFirst } = vi.hoisted(() => ({ findFirst: vi.fn() }));

vi.mock("@/lib/core/db", () => ({
  db: { chatbot: { findFirst } },
}));

vi.mock("@/lib/automations/run", () => ({
  runEvent: vi.fn(),
}));

import { POST } from "./route";

describe("POST /api/automations/evaluate authentication", () => {
  beforeEach(() => {
    vi.stubEnv("N8N_AUTOMATION_GATEWAY_SECRET", "gateway-secret");
    vi.stubEnv("AUTOMATION_INTERNAL_SECRET", "legacy-secret");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("accepts the renamed gateway header and environment variable", async () => {
    const request = new Request("http://localhost/api/automations/evaluate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-automation-gateway-secret": "gateway-secret",
      },
      body: JSON.stringify({}),
    });

    const response = await POST(request);

    expect(response.status).toBe(400);
  });

  it("rejects the previous header and environment variable", async () => {
    const request = new Request("http://localhost/api/automations/evaluate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-chatsfly-internal": "legacy-secret",
      },
      body: JSON.stringify({}),
    });

    const response = await POST(request);

    expect(response.status).toBe(401);
  });

  it("fails closed when Wallet billing authorization cannot be checked", async () => {
    findFirst.mockRejectedValueOnce(new Error("database unavailable"));
    const request = new Request("http://localhost/api/automations/evaluate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-automation-gateway-secret": "gateway-secret",
      },
      body: JSON.stringify({
        chatbotId: "bot_1",
        sessionId: "session_1",
        message: "Hello",
      }),
    });

    const response = await POST(request);
    const body = await response.json();

    expect(body.quota).toMatchObject({ allowed: false, reason: "error" });
  });
});
