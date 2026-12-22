import "server-only";

import { Prisma } from "@prisma/client";

import { db } from "@/lib/core/db";
import {
  getWalletUsageObservedDays,
  WALLET_LOW_BALANCE_RUNWAY_DAYS,
  WALLET_USAGE_WINDOW_DAYS,
} from "@/lib/domain/wallet-alert-policy";
import { appUrl, MailTemplates, sendMail } from "@/lib/services/mail";

interface WalletNotificationSettings {
  wallet_low_balance_email?: boolean;
  wallet_low_balance_app?: boolean;
}

function isJsonObject(value: Prisma.JsonValue | null): value is Prisma.JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isEnabled(
  settings: Prisma.JsonValue | null,
  key: keyof WalletNotificationSettings,
): boolean {
  return !isJsonObject(settings) || settings[key] !== false;
}

function getLanguage(region: string): "bn" | "en" {
  return region.toLowerCase() === "bd" ? "bn" : "en";
}

function lowBalanceCopy(language: "bn" | "en", balanceBdt: string) {
  return language === "bn"
    ? {
        title: "Wallet balance কম",
        message: `আপনার Wallet-এ BDT ${balanceBdt} available আছে। AI usage চালু রাখতে top-up করুন।`,
      }
    : {
        title: "Wallet balance is low",
        message: `Your Wallet has BDT ${balanceBdt} available. Top up to keep AI usage running.`,
      };
}

export async function processWalletLowBalanceAlerts(options: {
  now?: Date;
  walletAccountIds?: string[];
} = {}): Promise<{ scanned: number; appAlerts: number; emailsSent: number }> {
  const now = options.now ?? new Date();
  const windowStart = new Date(
    now.getTime() - WALLET_USAGE_WINDOW_DAYS * 24 * 60 * 60 * 1000,
  );
  const walletFilter = options.walletAccountIds
    ? { id: { in: options.walletAccountIds } }
    : {};

  const [wallets, usageSummaries] = await Promise.all([
    db.walletAccount.findMany({
      where: { status: "active", userId: { not: null }, ...walletFilter },
      select: {
        id: true,
        userId: true,
        availableBalanceBdt: true,
        lowBalanceAppAlertAt: true,
        lowBalanceEmailAlertAt: true,
      },
    }),
    db.walletUsageSettlement.groupBy({
      by: ["walletAccountId"],
      where: {
        status: "settled",
        createdAt: { gte: windowStart },
        ...(options.walletAccountIds
          ? { walletAccountId: { in: options.walletAccountIds } }
          : {}),
      },
      _sum: { billedAmountBdt: true },
      _min: { createdAt: true },
    }),
  ]);
  const usageByWallet = new Map(
    usageSummaries.map((summary) => [summary.walletAccountId, summary]),
  );
  let appAlerts = 0;
  let emailsSent = 0;

  for (const wallet of wallets) {
    const summary = usageByWallet.get(wallet.id);
    const totalSpend = summary?._sum.billedAmountBdt ?? new Prisma.Decimal(0);
    const observedDays = getWalletUsageObservedDays(summary?._min.createdAt ?? null, now);
    const dailyAverage =
      observedDays > 0 ? totalSpend.div(observedDays) : new Prisma.Decimal(0);
    const result = await db.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "billing"."WalletAccount"
        WHERE "id" = ${wallet.id}
        FOR UPDATE
      `;
      const current = await tx.walletAccount.findUnique({
        where: { id: wallet.id },
        select: {
          status: true,
          lowBalanceAppAlertAt: true,
          lowBalanceEmailAlertAt: true,
          availableBalanceBdt: true,
          user: {
            select: {
              name: true,
              email: true,
              region: true,
              notificationSettings: true,
            },
          },
        },
      });
      if (!current?.user || !wallet.userId) {
        return { appAlert: false, email: null };
      }

      const isCurrentlyLowBalance =
        current.status === "active" &&
        dailyAverage.gt(0) &&
        current.availableBalanceBdt.lte(
          dailyAverage.mul(WALLET_LOW_BALANCE_RUNWAY_DAYS),
        );
      if (!isCurrentlyLowBalance) {
        if (current.lowBalanceAppAlertAt || current.lowBalanceEmailAlertAt) {
          await tx.walletAccount.update({
            where: { id: wallet.id },
            data: {
              lowBalanceAppAlertAt: null,
              lowBalanceEmailAlertAt: null,
            },
          });
        }
        return { appAlert: false, email: null };
      }

      const shouldCreateAppAlert =
        current.lowBalanceAppAlertAt === null &&
        isEnabled(current.user.notificationSettings, "wallet_low_balance_app");
      const shouldSendEmail =
        current.lowBalanceEmailAlertAt === null &&
        isEnabled(current.user.notificationSettings, "wallet_low_balance_email");
      if (!shouldCreateAppAlert && !shouldSendEmail) {
        return { appAlert: false, email: null };
      }

      const alertAt = new Date();
      const language = getLanguage(current.user.region);
      if (shouldCreateAppAlert) {
        const copy = lowBalanceCopy(language, current.availableBalanceBdt.toFixed(2));
        await tx.notification.create({
          data: {
            userId: wallet.userId,
            type: "usage",
            title: copy.title,
            message: copy.message,
          },
        });
      }

      await tx.walletAccount.update({
        where: { id: wallet.id },
        data: {
          ...(shouldCreateAppAlert ? { lowBalanceAppAlertAt: alertAt } : {}),
          ...(shouldSendEmail ? { lowBalanceEmailAlertAt: alertAt } : {}),
        },
      });

      return {
        appAlert: shouldCreateAppAlert,
        email: shouldSendEmail
          ? {
              claimedAt: alertAt,
              name: current.user.name,
              email: current.user.email,
              language,
              balanceBdt: current.availableBalanceBdt.toFixed(2),
            }
          : null,
      };
    });

    if (result.appAlert) appAlerts += 1;
    if (result.email) {
      try {
        const mail = await sendMail({
          to: result.email.email,
          subject:
            result.email.language === "bn"
              ? "আপনার ChatsFly Wallet balance কম"
              : "Your ChatsFly Wallet balance is low",
          html: MailTemplates.walletLowBalance({
            name: result.email.name,
            balanceBdt: result.email.balanceBdt,
            language: result.email.language,
            topUpUrl: appUrl("/dashboard/payment"),
          }),
        });
        if (mail.success) {
          emailsSent += 1;
        } else {
          await db.walletAccount.updateMany({
            where: {
              id: wallet.id,
              lowBalanceEmailAlertAt: result.email.claimedAt,
            },
            data: { lowBalanceEmailAlertAt: null },
          });
        }
      } catch (error) {
        console.error("[WALLET_LOW_BALANCE_EMAIL_ERROR]", error);
        await db.walletAccount.updateMany({
          where: {
            id: wallet.id,
            lowBalanceEmailAlertAt: result.email.claimedAt,
          },
          data: { lowBalanceEmailAlertAt: null },
        });
      }
    }
  }

  return { scanned: wallets.length, appAlerts, emailsSent };
}
