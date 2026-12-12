import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/core/db";
import { isEncryptedSecret } from "@/lib/core/crypto";
import { toPublicIntegration } from "@/lib/domain/integration-config";
import { unsubscribeFacebookPageFromApp } from "@/lib/services/facebook";
import {
  unsubscribeInstagramLoginAccountFromApp,
  unsubscribeInstagramPageFromApp,
} from "@/lib/services/instagram";
import { unsubscribeWhatsAppBusinessAccount } from "@/lib/services/whatsapp";

type IntegrationForRemoval = {
  id: string;
  integrationId: string;
  platform: string;
  config: unknown;
};

function configRecord(config: unknown): Record<string, unknown> {
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    return {};
  }

  return config as Record<string, unknown>;
}

function configString(config: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = config[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }

  return null;
}

function configFlag(config: Record<string, unknown>, key: string): boolean {
  const value = config[key];
  return value === true || (typeof value === "string" && value.trim().length > 0);
}

async function hasOtherConnectedIntegration(
  integrationId: string,
  platforms: string[],
  configPath: string[],
  accountId: string
): Promise<boolean> {
  const otherIntegration = await db.integration.findFirst({
    where: {
      id: { not: integrationId },
      platform: { in: platforms },
      connected: true,
      config: { path: configPath, equals: accountId },
    },
    select: { id: true },
  });

  return Boolean(otherIntegration);
}

async function removeRemoteSubscription(integration: IntegrationForRemoval): Promise<boolean> {
  const config = configRecord(integration.config);

  try {
    if (integration.platform === "facebook" || integration.platform === "n8n_facebook") {
      const pageId = configString(config, "pageId");
      const pageToken = configString(config, "pageToken", "pageAccessToken");
      if (!pageId || !pageToken || isEncryptedSecret(pageToken)) return true;
      if (await hasOtherConnectedIntegration(
        integration.id,
        ["facebook", "n8n_facebook", "instagram"],
        ["pageId"],
        pageId
      )) return false;

      const result = await unsubscribeFacebookPageFromApp(pageId, pageToken);
      return result.success !== true;
    }

    if (integration.platform === "instagram") {
      const connectionSource = configString(config, "connectionSource");
      if (connectionSource === "instagram_login") {
        const accountId = configString(config, "instagramAccountId");
        const accessToken = configString(config, "instagramAccessToken");
        if (!accountId || !accessToken || isEncryptedSecret(accessToken)) return true;
        if (await hasOtherConnectedIntegration(
          integration.id,
          ["instagram"],
          ["instagramAccountId"],
          accountId
        )) return false;

        const result = await unsubscribeInstagramLoginAccountFromApp(accountId, accessToken);
        return result.success !== true;
      }

      const pageId = configString(config, "pageId");
      const pageToken = configString(config, "pageAccessToken", "pageToken");
      if (!pageId || !pageToken || isEncryptedSecret(pageToken)) return true;
      if (await hasOtherConnectedIntegration(
        integration.id,
        ["facebook", "n8n_facebook", "instagram"],
        ["pageId"],
        pageId
      )) return false;

      const result = await unsubscribeInstagramPageFromApp(pageId, pageToken);
      return result.success !== true;
    }

    if (integration.platform === "whatsapp" && configFlag(config, "webhookSubscribedAt")) {
      const wabaId = configString(config, "wabaId");
      const accessToken = configString(config, "accessToken");
      if (!wabaId || !accessToken || isEncryptedSecret(accessToken)) return true;
      if (await hasOtherConnectedIntegration(
        integration.id,
        ["whatsapp"],
        ["wabaId"],
        wabaId
      )) return false;

      const result = await unsubscribeWhatsAppBusinessAccount(wabaId, accessToken);
      return result.success !== true;
    }

    return false;
  } catch (error) {
    console.error("[INTEGRATIONS_DELETE] Provider unsubscribe failed", {
      integrationId: integration.integrationId,
      platform: integration.platform,
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return true;
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ integrationId: string }> }
) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { integrationId } = await params;
    const body = await req.json();
    const { chatbotId, config, connected } = body;

    // Check existing integration by integrationId or id
    const existing = await db.integration.findFirst({
      where: {
        OR: [{ integrationId }, { id: integrationId }],
        chatbot: { userId },
      },
    });

    if (!existing) {
      return NextResponse.json({ error: "Integration not found" }, { status: 404 });
    }

    const updatedConfig = config
      ? { ...((existing.config as Record<string, unknown>) || {}), ...config }
      : existing.config;

    const updated = await db.integration.update({
      where: { id: existing.id },
      data: {
        ...(chatbotId ? { chatbotId } : {}),
        ...(connected !== undefined ? { connected } : {}),
        config: updatedConfig,
      },
    });

    return NextResponse.json({ success: true, integration: toPublicIntegration(updated) });
  } catch (error) {
    console.error("[INTEGRATIONS_PATCH]", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ integrationId: string }> }
) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { integrationId } = await params;

    const existing = await db.integration.findFirst({
      where: {
        OR: [{ integrationId }, { id: integrationId }],
        chatbot: { userId },
      },
    });

    if (!existing) {
      return NextResponse.json({ error: "Integration not found" }, { status: 404 });
    }

    const cleanupWarning = await removeRemoteSubscription({
      id: existing.id,
      integrationId: existing.integrationId,
      platform: existing.platform,
      config: existing.config,
    });

    if (cleanupWarning) {
      console.warn("[INTEGRATIONS_DELETE] Local removal will continue without confirmed provider cleanup", {
        integrationId: existing.integrationId,
        platform: existing.platform,
      });
    }

    await db.integration.delete({ where: { id: existing.id } });

    return NextResponse.json({ success: true, integrationId, cleanupWarning });
  } catch (error) {
    console.error("[INTEGRATIONS_DELETE]", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
