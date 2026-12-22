import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { db } from "@/lib/core/db";
import {
  releaseWalletUsage,
  reserveWalletUsage,
  settleWalletUsage,
  WalletNotAvailableError,
} from "@/lib/services/wallet-usage-billing";
import { adjustWalletBalance, setWalletStatus } from "@/lib/services/admin-wallet";
import { creditVerifiedWalletTopUp } from "@/lib/services/wallet-topups";
import { processWalletLowBalanceAlerts } from "@/lib/services/wallet-alerts";
import {
  requestWalletRefund,
  reviewWalletRefund,
} from "@/lib/services/wallet-refunds";
import { WalletInsufficientBalanceError } from "@/lib/domain/wallet-billing";

interface WalletFixture {
  userId: string;
  walletAccountId: string;
  prefix: string;
}

async function createPaidTestTopUp(userId: string, prefix: string) {
  const sessionId = `${Date.now()}${Math.floor(Math.random() * 1_000_000)
    .toString()
    .padStart(6, "0")}`;
  const payment = await db.paymentTransaction.create({
    data: {
      sessionId,
      userId,
      packageId: "wallet_topup_bdt",
      amount: 50,
      amountBdt: "50.00",
      currency: "BDT",
      gateway: "eps",
      kind: "wallet_topup",
      paymentStatus: "initiated",
      status: "pending",
    },
  });
  await creditVerifiedWalletTopUp({
    sessionId,
    verifiedAmountBdt: "50.00",
  });
  return { payment, sessionId, prefix };
}

const databaseTests = describe.skipIf(process.env.PAYG_DATABASE_TESTS !== "1");

databaseTests("Wallet usage billing database integration", () => {
  let fixture: WalletFixture | null = null;

  beforeEach(async () => {
    const prefix = `payg-it-${randomUUID()}`;
    const userId = prefix;
    const walletAccountId = await db.$transaction(async (tx) => {
      await tx.user.create({
        data: {
          userId,
          email: `${prefix}@example.invalid`,
          name: "PAYG integration test",
          notificationSettings: {
            wallet_low_balance_email: false,
            wallet_low_balance_app: true,
          },
        },
      });

      const wallet = await tx.walletAccount.create({
        data: { userId, availableBalanceBdt: "10.00000000" },
        select: { id: true },
      });
      const creditEntry = await tx.walletLedgerEntry.create({
        data: {
          walletAccountId: wallet.id,
          eventType: "test_funding",
          amountBdt: "10.00000000",
          availableBalanceAfterBdt: "10.00000000",
          reservedBalanceAfterBdt: "0",
          idempotencyKey: `${prefix}:funding`,
        },
        select: { id: true },
      });
      await tx.walletFundingLot.create({
        data: {
          walletAccountId: wallet.id,
          creditLedgerEntryId: creditEntry.id,
          sourceType: "test",
          fundedBdt: "10.00000000",
        },
      },
      );
      return wallet.id;
    });
    fixture = { userId, walletAccountId, prefix };
  });

  afterEach(async () => {
    if (!fixture) return;

    const currentFixture = fixture;
    await db.$transaction(async (tx) => {
      const settlementIds = await tx.walletUsageSettlement.findMany({
        where: { walletAccountId: currentFixture.walletAccountId },
        select: { id: true },
      });
      if (settlementIds.length) {
        await tx.walletUsageFundingAllocation.deleteMany({
          where: { settlementId: { in: settlementIds.map(({ id }) => id) } },
        });
      }
      await tx.walletUsageSettlement.deleteMany({
        where: { walletAccountId: currentFixture.walletAccountId },
      });

      const reservations = await tx.walletReservation.findMany({
        where: { walletAccountId: currentFixture.walletAccountId },
        select: { id: true },
      });
      if (reservations.length) {
        await tx.walletReservationAllocation.deleteMany({
          where: { reservationId: { in: reservations.map(({ id }) => id) } },
        });
      }
      await tx.walletReservation.deleteMany({
        where: { walletAccountId: currentFixture.walletAccountId },
      });
      await tx.walletRefundRequest.deleteMany({
        where: { walletAccountId: currentFixture.walletAccountId },
      });
      await tx.walletFundingLot.deleteMany({
        where: { walletAccountId: currentFixture.walletAccountId },
      });
      await tx.walletLedgerEntry.deleteMany({
        where: { walletAccountId: currentFixture.walletAccountId },
      });
      await tx.walletAccount.delete({
        where: { id: currentFixture.walletAccountId },
      });
      await tx.user.delete({ where: { userId: currentFixture.userId } });
    });
    fixture = null;
  });

  it("serializes concurrent reservations without overspending", async () => {
    const { userId, prefix, walletAccountId } = fixture!;
    const results = await Promise.allSettled([
      reserveWalletUsage({ userId, amountBdt: "7", idempotencyKey: `${prefix}:reserve-a` }),
      reserveWalletUsage({ userId, amountBdt: "7", idempotencyKey: `${prefix}:reserve-b` }),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const failure = results.find((result) => result.status === "rejected");
    expect(failure?.status).toBe("rejected");
    if (failure?.status === "rejected") {
      expect(failure.reason).toBeInstanceOf(WalletInsufficientBalanceError);
    }

    const wallet = await db.walletAccount.findUniqueOrThrow({
      where: { id: walletAccountId },
    });
    expect(wallet.availableBalanceBdt.toFixed(2)).toBe("3.00");
    expect(wallet.reservedBdt.toFixed(2)).toBe("7.00");
  });

  it("replays reservation creation idempotently", async () => {
    const { userId, prefix, walletAccountId } = fixture!;
    const input = {
      userId,
      amountBdt: "2",
      idempotencyKey: `${prefix}:reserve`,
    };

    const first = await reserveWalletUsage(input);
    const replay = await reserveWalletUsage(input);
    const wallet = await db.walletAccount.findUniqueOrThrow({
      where: { id: walletAccountId },
    });

    expect(replay).toMatchObject({
      reservationId: first.reservationId,
      duplicate: true,
    });
    expect(wallet.availableBalanceBdt.toFixed(2)).toBe("8.00");
    expect(wallet.reservedBdt.toFixed(2)).toBe("2.00");
  });

  it("credits a verified EPS Wallet top-up exactly once under concurrent replay", async () => {
    const { userId, walletAccountId } = fixture!;
    const sessionId = `${Date.now()}${Math.floor(Math.random() * 1_000_000)
      .toString()
      .padStart(6, "0")}`;
    const payment = await db.paymentTransaction.create({
      data: {
        sessionId,
        userId,
        packageId: "wallet_topup_bdt",
        amount: 50,
        amountBdt: "50.00",
        currency: "BDT",
        gateway: "eps",
        kind: "wallet_topup",
        paymentStatus: "initiated",
        status: "pending",
      },
    });

    const results = await Promise.all([
      creditVerifiedWalletTopUp({
        sessionId,
        verifiedAmountBdt: "50.00",
      }),
      creditVerifiedWalletTopUp({
        sessionId,
        verifiedAmountBdt: "50.00",
      }),
    ]);

    const wallet = await db.walletAccount.findUniqueOrThrow({
      where: { id: walletAccountId },
    });
    const ledgerEntries = await db.walletLedgerEntry.count({
      where: {
        walletAccountId,
        referenceType: "payment_transaction",
        referenceId: payment.id,
      },
    });
    const fundingLot = await db.walletFundingLot.findUnique({
      where: { paymentTransactionId: payment.id },
    });

    expect(results.filter((result) => result.credited)).toHaveLength(1);
    expect(results.filter((result) => result.duplicate)).toHaveLength(1);
    expect(wallet.availableBalanceBdt.toFixed(2)).toBe("60.00");
    expect(ledgerEntries).toBe(1);
    expect(fundingLot?.fundedBdt.toFixed(2)).toBe("50.00");
  });

  it("rejects a verified Wallet top-up amount that differs from the order", async () => {
    const { userId, walletAccountId } = fixture!;
    const sessionId = `${Date.now()}${Math.floor(Math.random() * 1_000_000)
      .toString()
      .padStart(6, "0")}`;
    await db.paymentTransaction.create({
      data: {
        sessionId,
        userId,
        packageId: "wallet_topup_bdt",
        amount: 50,
        amountBdt: "50.00",
        currency: "BDT",
        gateway: "eps",
        kind: "wallet_topup",
        paymentStatus: "initiated",
        status: "pending",
      },
    });

    await expect(
      creditVerifiedWalletTopUp({
        sessionId,
        verifiedAmountBdt: "49.99",
      })
    ).rejects.toThrow("does not match");

    const wallet = await db.walletAccount.findUniqueOrThrow({
      where: { id: walletAccountId },
    });
    expect(wallet.availableBalanceBdt.toFixed(2)).toBe("10.00");
  });

  it("reserves eligible refund funds and completes only after manual EPS evidence", async () => {
    const { userId, prefix, walletAccountId } = fixture!;
    const { payment } = await createPaidTestTopUp(userId, prefix);
    const lot = await db.walletFundingLot.findUniqueOrThrow({
      where: { paymentTransactionId: payment.id },
    });
    const requestInput = {
      userId,
      fundingLotId: lot.id,
      amountBdt: "20.00",
      reason: "I no longer need this unused Wallet balance.",
      idempotencyKey: `${prefix}:refund-request`,
    };

    const requested = await requestWalletRefund(requestInput);
    const replay = await requestWalletRefund(requestInput);
    expect(requested.request.status).toBe("requested");
    expect(replay.duplicate).toBe(true);

    await reviewWalletRefund({
      requestId: requested.request.id,
      action: "approve",
      adminUserId: "admin-test",
    });
    const afterApproval = await db.walletAccount.findUniqueOrThrow({
      where: { id: walletAccountId },
    });
    expect(afterApproval.availableBalanceBdt.toFixed(2)).toBe("40.00");
    expect(afterApproval.reservedBdt.toFixed(2)).toBe("20.00");

    await expect(
      reviewWalletRefund({
        requestId: requested.request.id,
        action: "complete",
        adminUserId: "admin-test",
        externalReference: "eps-refund-123",
        evidence: { manualConfirmation: "EPS portal confirms refund." },
      })
    ).rejects.toThrow("processing");

    await reviewWalletRefund({
      requestId: requested.request.id,
      action: "processing",
      adminUserId: "admin-test",
    });
    const completed = await reviewWalletRefund({
      requestId: requested.request.id,
      action: "complete",
      adminUserId: "admin-test",
      externalReference: "eps-refund-123",
      evidence: { manualConfirmation: "EPS portal confirms refund." },
    });
    const finalWallet = await db.walletAccount.findUniqueOrThrow({
      where: { id: walletAccountId },
    });
    const finalLot = await db.walletFundingLot.findUniqueOrThrow({
      where: { id: lot.id },
    });

    expect(completed.status).toBe("completed");
    expect(finalWallet.availableBalanceBdt.toFixed(2)).toBe("40.00");
    expect(finalWallet.reservedBdt.toFixed(2)).toBe("0.00");
    expect(finalLot.refundedBdt.toFixed(2)).toBe("20.00");
    expect(finalLot.refundReservedBdt.toFixed(2)).toBe("0.00");
  }, 30_000);

  it("restores Wallet funds when the manual EPS refund fails", async () => {
    const { userId, prefix, walletAccountId } = fixture!;
    const { payment } = await createPaidTestTopUp(userId, prefix);
    const lot = await db.walletFundingLot.findUniqueOrThrow({
      where: { paymentTransactionId: payment.id },
    });
    const request = await requestWalletRefund({
      userId,
      fundingLotId: lot.id,
      amountBdt: "15.00",
      reason: "Please refund my unused top-up balance.",
      idempotencyKey: `${prefix}:refund-fail`,
    });

    await reviewWalletRefund({
      requestId: request.request.id,
      action: "approve",
      adminUserId: "admin-test",
    });
    await reviewWalletRefund({
      requestId: request.request.id,
      action: "processing",
      adminUserId: "admin-test",
    });
    await reviewWalletRefund({
      requestId: request.request.id,
      action: "fail",
      adminUserId: "admin-test",
      adminNote: "EPS portal rejected the manual refund.",
    });

    const wallet = await db.walletAccount.findUniqueOrThrow({
      where: { id: walletAccountId },
    });
    const updatedLot = await db.walletFundingLot.findUniqueOrThrow({
      where: { id: lot.id },
    });
    expect(wallet.availableBalanceBdt.toFixed(2)).toBe("60.00");
    expect(wallet.reservedBdt.toFixed(2)).toBe("0.00");
    expect(updatedLot.refundReservedBdt.toFixed(2)).toBe("0.00");
    expect(updatedLot.refundedBdt.toFixed(2)).toBe("0.00");
  }, 30_000);

  it("settles provider-reported cost once and releases the unused reservation", async () => {
    const { userId, prefix, walletAccountId } = fixture!;
    const reservation = await reserveWalletUsage({
      userId,
      amountBdt: "5",
      idempotencyKey: `${prefix}:reserve`,
    });
    const input = {
      userId,
      reservationId: reservation.reservationId,
      provider: "openrouter",
      modelId: "google/gemini-2.5-flash",
      providerCostUsd: "0.000001",
      costSource: "provider_reported" as const,
      inputTokens: 10,
      outputTokens: 2,
      generationId: `${prefix}:generation`,
      idempotencyKey: `${prefix}:settlement`,
    };

    const first = await settleWalletUsage(input);
    const replay = await settleWalletUsage(input);
    const wallet = await db.walletAccount.findUniqueOrThrow({
      where: { id: walletAccountId },
    });
    const settlement = await db.walletUsageSettlement.findUniqueOrThrow({
      where: { id: first.settlementId },
    });

    expect(first.status).toBe("settled");
    expect(first.billedAmountBdt.toNumber()).toBeGreaterThan(0);
    expect(replay).toMatchObject({
      settlementId: first.settlementId,
      status: "settled",
      duplicate: true,
    });
    expect(settlement.costSource).toBe("provider_reported");
    expect(wallet.reservedBdt.toFixed(8)).toBe("0.00000000");
    expect(wallet.availableBalanceBdt.plus(first.billedAmountBdt).toFixed(8)).toBe(
      "10.00000000",
    );
  });

  it("keeps reservations held when provider cost is missing", async () => {
    const { userId, prefix, walletAccountId } = fixture!;
    const reservation = await reserveWalletUsage({
      userId,
      amountBdt: "1",
      idempotencyKey: `${prefix}:reserve`,
    });

    const result = await settleWalletUsage({
      userId,
      reservationId: reservation.reservationId,
      provider: "openrouter",
      modelId: "google/gemini-2.5-flash",
      costSource: "estimated",
      inputTokens: 10,
      outputTokens: 2,
      idempotencyKey: `${prefix}:settlement`,
    });
    const wallet = await db.walletAccount.findUniqueOrThrow({
      where: { id: walletAccountId },
    });

    expect(result.status).toBe("review_required");
    expect(wallet.availableBalanceBdt.toFixed(2)).toBe("9.00");
    expect(wallet.reservedBdt.toFixed(2)).toBe("1.00");
  });

  it("reconciles held usage with its original pricing snapshot and admin audit", async () => {
    const { userId, prefix, walletAccountId } = fixture!;
    const reservation = await reserveWalletUsage({
      userId,
      amountBdt: "1",
      idempotencyKey: `${prefix}:reserve`,
    });
    const held = await settleWalletUsage({
      userId,
      reservationId: reservation.reservationId,
      provider: "openrouter",
      modelId: "google/gemini-2.5-flash",
      costSource: "estimated",
      inputTokens: 10,
      outputTokens: 2,
      idempotencyKey: `${prefix}:settlement`,
    });
    const original = await db.walletUsageSettlement.findUniqueOrThrow({
      where: { id: held.settlementId },
    });

    const reconciled = await settleWalletUsage({
      userId,
      reservationId: reservation.reservationId,
      provider: original.provider,
      modelId: original.modelId,
      providerCostUsd: "0.000002",
      costSource: "reconciled",
      inputTokens: original.inputTokens,
      outputTokens: original.outputTokens,
      idempotencyKey: original.idempotencyKey,
      pricingSnapshot: {
        fxRateBdtPerUsd: original.fxRateBdtPerUsd,
        markupPercent: original.markupPercent,
      },
      review: { actorUserId: "admin-test", note: "Verified provider cost in dashboard." },
    });
    const saved = await db.walletUsageSettlement.findUniqueOrThrow({
      where: { id: held.settlementId },
    });
    const ledger = await db.walletLedgerEntry.findUniqueOrThrow({
      where: { id: saved.ledgerEntryId! },
    });
    const wallet = await db.walletAccount.findUniqueOrThrow({
      where: { id: walletAccountId },
    });

    expect(reconciled.status).toBe("settled");
    expect(saved.costSource).toBe("reconciled");
    expect(saved.reviewedByUserId).toBe("admin-test");
    expect(saved.reviewNote).toBe("Verified provider cost in dashboard.");
    expect(ledger.actorUserId).toBe("admin-test");
    expect(wallet.reservedBdt.toFixed(8)).toBe("0.00000000");
  });

  it("audits admin release of reviewed usage as unbillable", async () => {
    const { userId, prefix, walletAccountId } = fixture!;
    const reservation = await reserveWalletUsage({
      userId,
      amountBdt: "1",
      idempotencyKey: `${prefix}:reserve`,
    });
    const held = await settleWalletUsage({
      userId,
      reservationId: reservation.reservationId,
      provider: "openrouter",
      modelId: "google/gemini-2.5-flash",
      costSource: "estimated",
      inputTokens: 10,
      outputTokens: 2,
      idempotencyKey: `${prefix}:settlement`,
    });

    await releaseWalletUsage(userId, reservation.reservationId, {
      settlementId: held.settlementId,
      actorUserId: "admin-test",
      reason: "Provider dashboard confirms no billable request.",
    });
    const settlement = await db.walletUsageSettlement.findUniqueOrThrow({
      where: { id: held.settlementId },
    });
    const wallet = await db.walletAccount.findUniqueOrThrow({
      where: { id: walletAccountId },
    });

    expect(settlement.status).toBe("released");
    expect(settlement.costSource).toBe("unbillable");
    expect(settlement.reviewedByUserId).toBe("admin-test");
    expect(settlement.reviewNote).toBe("Provider dashboard confirms no billable request.");
    expect(wallet.availableBalanceBdt.toFixed(2)).toBe("10.00");
    expect(wallet.reservedBdt.toFixed(2)).toBe("0.00");
  });

  it("settles explicitly estimated provider cost with estimated provenance", async () => {
    const { userId, prefix } = fixture!;
    const reservation = await reserveWalletUsage({
      userId,
      amountBdt: "2",
      idempotencyKey: `${prefix}:reserve`,
    });

    const result = await settleWalletUsage({
      userId,
      reservationId: reservation.reservationId,
      provider: "openrouter",
      modelId: "google/gemini-2.5-flash",
      providerCostUsd: "0.000002",
      costSource: "estimated",
      inputTokens: 10,
      outputTokens: 2,
      idempotencyKey: `${prefix}:settlement`,
    });
    const settlement = await db.walletUsageSettlement.findUniqueOrThrow({
      where: { id: result.settlementId },
    });

    expect(result.status).toBe("settled");
    expect(settlement.costSource).toBe("estimated");
  });

  it("releases a failed provider attempt only once", async () => {
    const { userId, prefix, walletAccountId } = fixture!;
    const reservation = await reserveWalletUsage({
      userId,
      amountBdt: "2",
      idempotencyKey: `${prefix}:reserve`,
    });

    const first = await releaseWalletUsage(userId, reservation.reservationId);
    const replay = await releaseWalletUsage(userId, reservation.reservationId);
    const wallet = await db.walletAccount.findUniqueOrThrow({
      where: { id: walletAccountId },
    });

    expect(first.duplicate).toBe(false);
    expect(first.releasedAmountBdt.toFixed(2)).toBe("2.00");
    expect(replay.duplicate).toBe(true);
    expect(wallet.availableBalanceBdt.toFixed(2)).toBe("10.00");
    expect(wallet.reservedBdt.toFixed(2)).toBe("0.00");
  });

  it("applies idempotent admin credits and debits with funding attribution", async () => {
    const { userId, prefix, walletAccountId } = fixture!;
    const credit = {
      userId,
      amountBdt: "5.00000000",
      reason: "Goodwill adjustment approved by finance.",
      actorUserId: "admin-test",
      idempotencyKey: `${prefix}:credit`,
    };
    const first = await adjustWalletBalance(credit);
    const replay = await adjustWalletBalance(credit);
    const debit = await adjustWalletBalance({
      ...credit,
      amountBdt: "-4.00000000",
      reason: "Correcting the duplicate goodwill credit.",
      idempotencyKey: `${prefix}:debit`,
    });
    const wallet = await db.walletAccount.findUniqueOrThrow({
      where: { id: walletAccountId },
    });
    const adminLot = await db.walletFundingLot.findFirstOrThrow({
      where: { walletAccountId, sourceType: "admin_adjustment" },
    });

    expect(first.duplicate).toBe(false);
    expect(replay).toMatchObject({ ledgerEntryId: first.ledgerEntryId, duplicate: true });
    expect(debit.duplicate).toBe(false);
    expect(wallet.availableBalanceBdt.toFixed(2)).toBe("11.00");
    expect(adminLot.refundable).toBe(false);
    expect(adminLot.fundedBdt.toFixed(2)).toBe("5.00");
  });

  it("suspends and reactivates Wallet access with audited status changes", async () => {
    const { userId, prefix, walletAccountId } = fixture!;
    await setWalletStatus(
      userId,
      "suspended",
      "admin-test",
      "Investigating suspected account abuse.",
      `${prefix}:suspend`,
    );
    await expect(
      reserveWalletUsage({
        userId,
        amountBdt: "1",
        idempotencyKey: `${prefix}:blocked-reserve`,
      }),
    ).rejects.toBeInstanceOf(WalletNotAvailableError);

    await setWalletStatus(
      userId,
      "active",
      "admin-test",
      "Investigation is complete and access may resume.",
      `${prefix}:activate`,
    );
    const wallet = await db.walletAccount.findUniqueOrThrow({
      where: { id: walletAccountId },
    });
    expect(wallet.status).toBe("active");
  });

  it("rejects reservations above available balance without changing balances", async () => {
    const { userId, prefix, walletAccountId } = fixture!;

    await expect(
      reserveWalletUsage({
        userId,
        amountBdt: "10.00000001",
        idempotencyKey: `${prefix}:too-large`,
      }),
    ).rejects.toBeInstanceOf(WalletInsufficientBalanceError);

    const wallet = await db.walletAccount.findUniqueOrThrow({
      where: { id: walletAccountId },
    });
    expect(wallet.availableBalanceBdt.toFixed(2)).toBe("10.00");
    expect(wallet.reservedBdt.toFixed(2)).toBe("0.00");
  });

  it("sends one low-balance app alert per low-balance period", async () => {
    const { walletAccountId } = fixture!;
    const now = new Date();
    await db.walletUsageSettlement.create({
      data: {
        walletAccountId,
        provider: "openrouter",
        modelId: "test-model",
        idempotencyKey: `${fixture!.prefix}:low-balance-usage`,
        providerCostUsd: "0.01",
        fxRateBdtPerUsd: "100",
        markupPercent: "0",
        providerCostBdt: "1",
        markupBdt: "1",
        billedAmountBdt: "2",
        costSource: "provider_reported",
        createdAt: now,
        settledAt: now,
      },
    });

    const first = await processWalletLowBalanceAlerts({
      now,
      walletAccountIds: [walletAccountId],
    });
    const replay = await processWalletLowBalanceAlerts({
      now,
      walletAccountIds: [walletAccountId],
    });
    const firstPeriodNotifications = await db.notification.count({
      where: { userId: fixture!.userId, type: "usage" },
    });
    expect(first).toMatchObject({ scanned: 1, appAlerts: 1, emailsSent: 0 });
    expect(replay).toMatchObject({ scanned: 1, appAlerts: 0, emailsSent: 0 });
    expect(firstPeriodNotifications).toBe(1);

    await db.walletAccount.update({
      where: { id: walletAccountId },
      data: { availableBalanceBdt: "20" },
    });
    await processWalletLowBalanceAlerts({ now, walletAccountIds: [walletAccountId] });
    const recovered = await db.walletAccount.findUniqueOrThrow({
      where: { id: walletAccountId },
    });
    expect(recovered.lowBalanceAppAlertAt).toBeNull();

    await db.walletAccount.update({
      where: { id: walletAccountId },
      data: { availableBalanceBdt: "10" },
    });
    const afterRecovery = await processWalletLowBalanceAlerts({
      now,
      walletAccountIds: [walletAccountId],
    });
    const secondPeriodNotifications = await db.notification.count({
      where: { userId: fixture!.userId, type: "usage" },
    });
    expect(afterRecovery.appAlerts).toBe(1);
    expect(secondPeriodNotifications).toBe(2);
  });
});
