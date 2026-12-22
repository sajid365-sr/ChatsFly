import { db } from "@/lib/core/db";

type AccessResult = { allowed: true } | { allowed: false; error: string };

async function accountExists(userId: string): Promise<boolean> {
  return Boolean(await db.user.findUnique({ where: { userId }, select: { userId: true } }));
}

/** Plan-based chatbot, integration, and feature caps have been retired. */
export async function canCreateChatbot(userId: string): Promise<AccessResult> {
  return (await accountExists(userId))
    ? { allowed: true }
    : { allowed: false, error: "User not found" };
}

/** Channels and integrations are available without a subscription tier. */
export async function canAddIntegration(
  userId: string,
  _platform: string,
  _chatbotId: string,
): Promise<AccessResult> {
  return (await accountExists(userId))
    ? { allowed: true }
    : { allowed: false, error: "User not found" };
}

/** E-commerce features are available without a subscription tier. */
export async function canUseEcommerce(userId: string): Promise<AccessResult> {
  return (await accountExists(userId))
    ? { allowed: true }
    : { allowed: false, error: "User not found" };
}
