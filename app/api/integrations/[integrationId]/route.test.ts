import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  db: {
    integration: {
      findFirst: vi.fn(),
      delete: vi.fn(),
    },
  },
  auth: vi.fn(),
  unsubscribeFacebookPageFromApp: vi.fn(),
  unsubscribeInstagramLoginAccountFromApp: vi.fn(),
  unsubscribeInstagramPageFromApp: vi.fn(),
  unsubscribeWhatsAppBusinessAccount: vi.fn(),
}));

vi.mock("@/lib/core/db", () => ({ db: mocks.db }));
vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth }));
vi.mock("@/lib/services/facebook", () => ({
  unsubscribeFacebookPageFromApp: mocks.unsubscribeFacebookPageFromApp,
}));
vi.mock("@/lib/services/instagram", () => ({
  unsubscribeInstagramLoginAccountFromApp: mocks.unsubscribeInstagramLoginAccountFromApp,
  unsubscribeInstagramPageFromApp: mocks.unsubscribeInstagramPageFromApp,
}));
vi.mock("@/lib/services/whatsapp", () => ({
  unsubscribeWhatsAppBusinessAccount: mocks.unsubscribeWhatsAppBusinessAccount,
}));

import { DELETE } from "./route";

const context = { params: Promise.resolve({ integrationId: "int-1" }) };

describe("DELETE /api/integrations/[integrationId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ userId: "user-1" });
    mocks.db.integration.findFirst.mockResolvedValue(null);
    mocks.db.integration.delete.mockResolvedValue({});
    mocks.unsubscribeFacebookPageFromApp.mockResolvedValue({ success: true });
  });

  it("deletes the owned integration after unsubscribing its provider page", async () => {
    mocks.db.integration.findFirst.mockResolvedValueOnce({
      id: "row-1",
      integrationId: "int-1",
      platform: "facebook",
      config: { pageId: "page-1", pageToken: "page-token" },
    });

    const response = await DELETE(
      new Request("http://localhost/api/integrations/int-1", { method: "DELETE" }),
      context
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      integrationId: "int-1",
      cleanupWarning: false,
    });
    expect(mocks.unsubscribeFacebookPageFromApp).toHaveBeenCalledWith("page-1", "page-token");
    expect(mocks.db.integration.delete).toHaveBeenCalledWith({ where: { id: "row-1" } });
  });

  it("still deletes locally and reports a warning when provider cleanup fails", async () => {
    mocks.db.integration.findFirst.mockResolvedValueOnce({
      id: "row-1",
      integrationId: "int-1",
      platform: "facebook",
      config: { pageId: "page-1", pageToken: "page-token" },
    });
    mocks.unsubscribeFacebookPageFromApp.mockRejectedValue(new Error("provider unavailable"));

    const response = await DELETE(
      new Request("http://localhost/api/integrations/int-1", { method: "DELETE" }),
      context
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      integrationId: "int-1",
      cleanupWarning: true,
    });
    expect(mocks.db.integration.delete).toHaveBeenCalledWith({ where: { id: "row-1" } });
  });

  it("keeps a shared provider subscription while another integration uses the same account", async () => {
    mocks.db.integration.findFirst
      .mockResolvedValueOnce({
        id: "row-1",
        integrationId: "int-1",
        platform: "facebook",
        config: { pageId: "page-1", pageToken: "page-token" },
      })
      .mockResolvedValueOnce({ id: "row-2" });

    const response = await DELETE(
      new Request("http://localhost/api/integrations/int-1", { method: "DELETE" }),
      context
    );

    expect(response.status).toBe(200);
    expect(mocks.unsubscribeFacebookPageFromApp).not.toHaveBeenCalled();
    expect(mocks.db.integration.delete).toHaveBeenCalledWith({ where: { id: "row-1" } });
  });

  it("does not delete an integration outside the authenticated user's ownership", async () => {
    mocks.db.integration.findFirst.mockResolvedValue(null);

    const response = await DELETE(
      new Request("http://localhost/api/integrations/int-1", { method: "DELETE" }),
      context
    );

    expect(response.status).toBe(404);
    expect(mocks.db.integration.delete).not.toHaveBeenCalled();
    expect(mocks.unsubscribeFacebookPageFromApp).not.toHaveBeenCalled();
  });
});
