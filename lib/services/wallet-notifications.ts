import "server-only";

import { Prisma } from "@prisma/client";

import { db } from "@/lib/core/db";
import { MailTemplates, sendMail } from "@/lib/services/mail";

export type WalletRefundNotificationStatus =
  | "approved"
  | "rejected"
  | "processing"
  | "completed"
  | "failed";

function isJsonObject(value: Prisma.JsonValue): value is Prisma.JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isEnabled(settings: Prisma.JsonValue, key: "billing_email" | "billing_app") {
  return !isJsonObject(settings) || settings[key] !== false;
}

function getLanguage(region: string): "bn" | "en" {
  return region.toLowerCase() === "bd" ? "bn" : "en";
}

function refundStatusLabel(status: WalletRefundNotificationStatus, language: "bn" | "en") {
  const labels = {
    en: {
      approved: "approved",
      rejected: "rejected",
      processing: "processing",
      completed: "completed",
      failed: "could not be completed",
    },
    bn: {
      approved: "অনুমোদিত",
      rejected: "প্রত্যাখ্যাত",
      processing: "প্রক্রিয়াধীন",
      completed: "সম্পন্ন",
      failed: "সম্পন্ন হয়নি",
    },
  };
  return labels[language][status];
}

async function getUser(userId: string) {
  return db.user.findUnique({
    where: { userId },
    select: {
      name: true,
      email: true,
      region: true,
      notificationSettings: true,
    },
  });
}

export async function notifyWalletTopUpPaid(input: {
  userId: string;
  amountBdt: string;
  reference: string;
}): Promise<void> {
  try {
    const user = await getUser(input.userId);
    if (!user) {
      console.error("[WALLET_TOPUP_NOTIFICATION_ERROR] User not found.", input.userId);
      return;
    }

    const language = getLanguage(user.region);
    if (isEnabled(user.notificationSettings, "billing_app")) {
      try {
        await db.notification.create({
          data: {
            userId: input.userId,
            type: "payment",
            title: language === "bn" ? "Wallet top-up সফল" : "Wallet top-up successful",
            message:
              language === "bn"
                ? `BDT ${input.amountBdt} আপনার Wallet-এ যোগ হয়েছে।`
                : `BDT ${input.amountBdt} has been added to your Wallet.`,
          },
        });
      } catch (error) {
        console.error("[WALLET_TOPUP_APP_NOTIFICATION_ERROR]", error);
      }
    }

    if (isEnabled(user.notificationSettings, "billing_email")) {
      const result = await sendMail({
        to: user.email,
        subject:
          language === "bn"
            ? "ChatsFly Wallet top-up সফল"
            : "ChatsFly Wallet top-up successful",
        html: MailTemplates.walletTopUpReceipt({
          name: user.name,
          amountBdt: input.amountBdt,
          reference: input.reference,
          language,
        }),
      });
      if (!result.success) {
        console.error("[WALLET_TOPUP_EMAIL_ERROR]", result.error);
      }
    }
  } catch (error) {
    console.error("[WALLET_TOPUP_NOTIFICATION_ERROR]", error);
  }
}

export function isWalletRefundNotificationStatus(
  status: string,
): status is WalletRefundNotificationStatus {
  return ["approved", "rejected", "processing", "completed", "failed"].includes(status);
}

export async function notifyWalletRefundStatus(input: {
  userId: string;
  amountBdt: string;
  status: WalletRefundNotificationStatus;
  adminNote?: string | null;
}): Promise<void> {
  try {
    const user = await getUser(input.userId);
    if (!user) {
      console.error("[WALLET_REFUND_NOTIFICATION_ERROR] User not found.", input.userId);
      return;
    }

    const language = getLanguage(user.region);
    if (isEnabled(user.notificationSettings, "billing_app")) {
      try {
        await db.notification.create({
          data: {
            userId: input.userId,
            type: "payment",
            title:
              language === "bn"
                ? "Wallet refund update"
                : "Wallet refund update",
            message:
              language === "bn"
                ? `BDT ${input.amountBdt} Wallet refund request ${refundStatusLabel(input.status, language)} হয়েছে।`
                : `Your BDT ${input.amountBdt} Wallet refund request is ${refundStatusLabel(input.status, language)}.`,
          },
        });
      } catch (error) {
        console.error("[WALLET_REFUND_APP_NOTIFICATION_ERROR]", error);
      }
    }

    if (isEnabled(user.notificationSettings, "billing_email")) {
      const result = await sendMail({
        to: user.email,
        subject:
          language === "bn"
            ? "ChatsFly Wallet refund update"
            : "ChatsFly Wallet refund update",
        html: MailTemplates.walletRefundUpdate({
          name: user.name,
          amountBdt: input.amountBdt,
          status: input.status,
          adminNote: input.adminNote,
          language,
        }),
      });
      if (!result.success) {
        console.error("[WALLET_REFUND_EMAIL_ERROR]", result.error);
      }
    }
  } catch (error) {
    console.error("[WALLET_REFUND_NOTIFICATION_ERROR]", error);
  }
}
