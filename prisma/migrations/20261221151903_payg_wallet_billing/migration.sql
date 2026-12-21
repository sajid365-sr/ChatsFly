-- AlterTable
ALTER TABLE "billing"."PaymentTransaction" ADD COLUMN     "amountBdt" DECIMAL(24,8);

-- CreateTable
CREATE TABLE "billing"."WalletAccount" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'BDT',
    "availableBalanceBdt" DECIMAL(24,8) NOT NULL DEFAULT 0,
    "reservedBdt" DECIMAL(24,8) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WalletAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing"."WalletLedgerEntry" (
    "id" TEXT NOT NULL,
    "walletAccountId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "amountBdt" DECIMAL(24,8) NOT NULL,
    "availableBalanceAfterBdt" DECIMAL(24,8) NOT NULL,
    "reservedBalanceAfterBdt" DECIMAL(24,8) NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "referenceType" TEXT,
    "referenceId" TEXT,
    "actorUserId" TEXT,
    "description" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalletLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing"."WalletFundingLot" (
    "id" TEXT NOT NULL,
    "walletAccountId" TEXT NOT NULL,
    "paymentTransactionId" TEXT,
    "creditLedgerEntryId" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "fundedBdt" DECIMAL(24,8) NOT NULL,
    "spentBdt" DECIMAL(24,8) NOT NULL DEFAULT 0,
    "reservedBdt" DECIMAL(24,8) NOT NULL DEFAULT 0,
    "refundedBdt" DECIMAL(24,8) NOT NULL DEFAULT 0,
    "refundReservedBdt" DECIMAL(24,8) NOT NULL DEFAULT 0,
    "refundable" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalletFundingLot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing"."WalletReservation" (
    "id" TEXT NOT NULL,
    "walletAccountId" TEXT NOT NULL,
    "amountBdt" DECIMAL(24,8) NOT NULL,
    "settledBdt" DECIMAL(24,8) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'reserved',
    "idempotencyKey" TEXT NOT NULL,
    "referenceType" TEXT,
    "referenceId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WalletReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing"."WalletReservationAllocation" (
    "id" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "fundingLotId" TEXT NOT NULL,
    "amountBdt" DECIMAL(24,8) NOT NULL,
    "consumedBdt" DECIMAL(24,8) NOT NULL DEFAULT 0,
    "releasedBdt" DECIMAL(24,8) NOT NULL DEFAULT 0,

    CONSTRAINT "WalletReservationAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing"."WalletUsageSettlement" (
    "id" TEXT NOT NULL,
    "walletAccountId" TEXT NOT NULL,
    "reservationId" TEXT,
    "ledgerEntryId" TEXT,
    "aiUsageLogId" TEXT,
    "workspaceId" TEXT,
    "provider" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "runId" TEXT,
    "generationId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "cachedInputTokens" INTEGER NOT NULL DEFAULT 0,
    "reasoningTokens" INTEGER NOT NULL DEFAULT 0,
    "providerCostUsd" DECIMAL(24,12) NOT NULL,
    "fxRateBdtPerUsd" DECIMAL(14,6) NOT NULL,
    "markupPercent" DECIMAL(7,4) NOT NULL,
    "providerCostBdt" DECIMAL(24,8) NOT NULL,
    "markupBdt" DECIMAL(24,8) NOT NULL,
    "billedAmountBdt" DECIMAL(24,8) NOT NULL,
    "costSource" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'settled',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),

    CONSTRAINT "WalletUsageSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing"."WalletUsageFundingAllocation" (
    "id" TEXT NOT NULL,
    "settlementId" TEXT NOT NULL,
    "fundingLotId" TEXT NOT NULL,
    "amountBdt" DECIMAL(24,8) NOT NULL,

    CONSTRAINT "WalletUsageFundingAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing"."WalletRefundRequest" (
    "id" TEXT NOT NULL,
    "walletAccountId" TEXT NOT NULL,
    "fundingLotId" TEXT NOT NULL,
    "paymentTransactionId" TEXT,
    "refundLedgerEntryId" TEXT,
    "requestedByUserId" TEXT,
    "reviewedByUserId" TEXT,
    "amountRequestedBdt" DECIMAL(24,8) NOT NULL,
    "amountApprovedBdt" DECIMAL(24,8),
    "status" TEXT NOT NULL DEFAULT 'requested',
    "reason" TEXT NOT NULL,
    "adminNote" TEXT,
    "executionMode" TEXT,
    "externalReference" TEXT,
    "evidence" JSONB,
    "failureReason" TEXT,
    "idempotencyKey" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WalletRefundRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing"."WalletPricingRevision" (
    "id" TEXT NOT NULL,
    "fxRateBdtPerUsd" DECIMAL(14,6) NOT NULL,
    "markupPercent" DECIMAL(7,4) NOT NULL,
    "effectiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changedByUserId" TEXT,
    "changeReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalletPricingRevision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WalletAccount_userId_key" ON "billing"."WalletAccount"("userId");

-- CreateIndex
CREATE INDEX "WalletAccount_status_createdAt_idx" ON "billing"."WalletAccount"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WalletLedgerEntry_idempotencyKey_key" ON "billing"."WalletLedgerEntry"("idempotencyKey");

-- CreateIndex
CREATE INDEX "WalletLedgerEntry_walletAccountId_createdAt_idx" ON "billing"."WalletLedgerEntry"("walletAccountId", "createdAt");

-- CreateIndex
CREATE INDEX "WalletLedgerEntry_walletAccountId_eventType_createdAt_idx" ON "billing"."WalletLedgerEntry"("walletAccountId", "eventType", "createdAt");

-- CreateIndex
CREATE INDEX "WalletLedgerEntry_referenceType_referenceId_idx" ON "billing"."WalletLedgerEntry"("referenceType", "referenceId");

-- CreateIndex
CREATE UNIQUE INDEX "WalletFundingLot_paymentTransactionId_key" ON "billing"."WalletFundingLot"("paymentTransactionId");

-- CreateIndex
CREATE UNIQUE INDEX "WalletFundingLot_creditLedgerEntryId_key" ON "billing"."WalletFundingLot"("creditLedgerEntryId");

-- CreateIndex
CREATE INDEX "WalletFundingLot_walletAccountId_createdAt_idx" ON "billing"."WalletFundingLot"("walletAccountId", "createdAt");

-- CreateIndex
CREATE INDEX "WalletFundingLot_walletAccountId_refundable_createdAt_idx" ON "billing"."WalletFundingLot"("walletAccountId", "refundable", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WalletReservation_idempotencyKey_key" ON "billing"."WalletReservation"("idempotencyKey");

-- CreateIndex
CREATE INDEX "WalletReservation_walletAccountId_status_createdAt_idx" ON "billing"."WalletReservation"("walletAccountId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "WalletReservation_status_expiresAt_idx" ON "billing"."WalletReservation"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "WalletReservationAllocation_fundingLotId_idx" ON "billing"."WalletReservationAllocation"("fundingLotId");

-- CreateIndex
CREATE UNIQUE INDEX "WalletReservationAllocation_reservationId_fundingLotId_key" ON "billing"."WalletReservationAllocation"("reservationId", "fundingLotId");

-- CreateIndex
CREATE UNIQUE INDEX "WalletUsageSettlement_ledgerEntryId_key" ON "billing"."WalletUsageSettlement"("ledgerEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "WalletUsageSettlement_idempotencyKey_key" ON "billing"."WalletUsageSettlement"("idempotencyKey");

-- CreateIndex
CREATE INDEX "WalletUsageSettlement_walletAccountId_createdAt_idx" ON "billing"."WalletUsageSettlement"("walletAccountId", "createdAt");

-- CreateIndex
CREATE INDEX "WalletUsageSettlement_workspaceId_createdAt_idx" ON "billing"."WalletUsageSettlement"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "WalletUsageSettlement_costSource_createdAt_idx" ON "billing"."WalletUsageSettlement"("costSource", "createdAt");

-- CreateIndex
CREATE INDEX "WalletUsageSettlement_runId_idx" ON "billing"."WalletUsageSettlement"("runId");

-- CreateIndex
CREATE INDEX "WalletUsageSettlement_generationId_idx" ON "billing"."WalletUsageSettlement"("generationId");

-- CreateIndex
CREATE INDEX "WalletUsageFundingAllocation_fundingLotId_idx" ON "billing"."WalletUsageFundingAllocation"("fundingLotId");

-- CreateIndex
CREATE UNIQUE INDEX "WalletUsageFundingAllocation_settlementId_fundingLotId_key" ON "billing"."WalletUsageFundingAllocation"("settlementId", "fundingLotId");

-- CreateIndex
CREATE UNIQUE INDEX "WalletRefundRequest_refundLedgerEntryId_key" ON "billing"."WalletRefundRequest"("refundLedgerEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "WalletRefundRequest_idempotencyKey_key" ON "billing"."WalletRefundRequest"("idempotencyKey");

-- CreateIndex
CREATE INDEX "WalletRefundRequest_walletAccountId_status_createdAt_idx" ON "billing"."WalletRefundRequest"("walletAccountId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "WalletRefundRequest_fundingLotId_status_idx" ON "billing"."WalletRefundRequest"("fundingLotId", "status");

-- CreateIndex
CREATE INDEX "WalletRefundRequest_paymentTransactionId_idx" ON "billing"."WalletRefundRequest"("paymentTransactionId");

-- CreateIndex
CREATE INDEX "WalletPricingRevision_effectiveAt_idx" ON "billing"."WalletPricingRevision"("effectiveAt");

-- CreateIndex
CREATE INDEX "WalletPricingRevision_createdAt_idx" ON "billing"."WalletPricingRevision"("createdAt");

-- AddForeignKey
ALTER TABLE "billing"."WalletAccount" ADD CONSTRAINT "WalletAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "app_auth"."User"("userId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."WalletLedgerEntry" ADD CONSTRAINT "WalletLedgerEntry_walletAccountId_fkey" FOREIGN KEY ("walletAccountId") REFERENCES "billing"."WalletAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."WalletFundingLot" ADD CONSTRAINT "WalletFundingLot_walletAccountId_fkey" FOREIGN KEY ("walletAccountId") REFERENCES "billing"."WalletAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."WalletFundingLot" ADD CONSTRAINT "WalletFundingLot_paymentTransactionId_fkey" FOREIGN KEY ("paymentTransactionId") REFERENCES "billing"."PaymentTransaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."WalletFundingLot" ADD CONSTRAINT "WalletFundingLot_creditLedgerEntryId_fkey" FOREIGN KEY ("creditLedgerEntryId") REFERENCES "billing"."WalletLedgerEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."WalletReservation" ADD CONSTRAINT "WalletReservation_walletAccountId_fkey" FOREIGN KEY ("walletAccountId") REFERENCES "billing"."WalletAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."WalletReservationAllocation" ADD CONSTRAINT "WalletReservationAllocation_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "billing"."WalletReservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."WalletReservationAllocation" ADD CONSTRAINT "WalletReservationAllocation_fundingLotId_fkey" FOREIGN KEY ("fundingLotId") REFERENCES "billing"."WalletFundingLot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."WalletUsageSettlement" ADD CONSTRAINT "WalletUsageSettlement_walletAccountId_fkey" FOREIGN KEY ("walletAccountId") REFERENCES "billing"."WalletAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."WalletUsageSettlement" ADD CONSTRAINT "WalletUsageSettlement_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "billing"."WalletReservation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."WalletUsageSettlement" ADD CONSTRAINT "WalletUsageSettlement_ledgerEntryId_fkey" FOREIGN KEY ("ledgerEntryId") REFERENCES "billing"."WalletLedgerEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."WalletUsageSettlement" ADD CONSTRAINT "WalletUsageSettlement_aiUsageLogId_fkey" FOREIGN KEY ("aiUsageLogId") REFERENCES "billing"."AIUsageLog"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."WalletUsageFundingAllocation" ADD CONSTRAINT "WalletUsageFundingAllocation_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "billing"."WalletUsageSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."WalletUsageFundingAllocation" ADD CONSTRAINT "WalletUsageFundingAllocation_fundingLotId_fkey" FOREIGN KEY ("fundingLotId") REFERENCES "billing"."WalletFundingLot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."WalletRefundRequest" ADD CONSTRAINT "WalletRefundRequest_walletAccountId_fkey" FOREIGN KEY ("walletAccountId") REFERENCES "billing"."WalletAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."WalletRefundRequest" ADD CONSTRAINT "WalletRefundRequest_fundingLotId_fkey" FOREIGN KEY ("fundingLotId") REFERENCES "billing"."WalletFundingLot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."WalletRefundRequest" ADD CONSTRAINT "WalletRefundRequest_paymentTransactionId_fkey" FOREIGN KEY ("paymentTransactionId") REFERENCES "billing"."PaymentTransaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."WalletRefundRequest" ADD CONSTRAINT "WalletRefundRequest_refundLedgerEntryId_fkey" FOREIGN KEY ("refundLedgerEntryId") REFERENCES "billing"."WalletLedgerEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Keep monetary invariants enforced even for writes outside the application service.
ALTER TABLE "billing"."PaymentTransaction"
  ADD CONSTRAINT "PaymentTransaction_amountBdt_nonnegative_check"
  CHECK ("amountBdt" IS NULL OR "amountBdt" >= 0);

ALTER TABLE "billing"."WalletAccount"
  ADD CONSTRAINT "WalletAccount_bdt_currency_check"
  CHECK ("currency" = 'BDT'),
  ADD CONSTRAINT "WalletAccount_balances_nonnegative_check"
  CHECK ("availableBalanceBdt" >= 0 AND "reservedBdt" >= 0);

ALTER TABLE "billing"."WalletLedgerEntry"
  ADD CONSTRAINT "WalletLedgerEntry_balances_nonnegative_check"
  CHECK ("availableBalanceAfterBdt" >= 0 AND "reservedBalanceAfterBdt" >= 0);

ALTER TABLE "billing"."WalletFundingLot"
  ADD CONSTRAINT "WalletFundingLot_amounts_within_funding_check"
  CHECK (
    "fundedBdt" > 0
    AND "spentBdt" >= 0
    AND "reservedBdt" >= 0
    AND "refundedBdt" >= 0
    AND "refundReservedBdt" >= 0
    AND "spentBdt" + "reservedBdt" + "refundedBdt" + "refundReservedBdt" <= "fundedBdt"
  ),
  ADD CONSTRAINT "WalletFundingLot_nonrefundable_has_no_refund_check"
  CHECK ("refundable" OR ("refundedBdt" = 0 AND "refundReservedBdt" = 0));

ALTER TABLE "billing"."WalletReservation"
  ADD CONSTRAINT "WalletReservation_amounts_valid_check"
  CHECK ("amountBdt" > 0 AND "settledBdt" >= 0 AND "settledBdt" <= "amountBdt");

ALTER TABLE "billing"."WalletReservationAllocation"
  ADD CONSTRAINT "WalletReservationAllocation_amounts_valid_check"
  CHECK (
    "amountBdt" > 0
    AND "consumedBdt" >= 0
    AND "releasedBdt" >= 0
    AND "consumedBdt" + "releasedBdt" <= "amountBdt"
  );

ALTER TABLE "billing"."WalletUsageFundingAllocation"
  ADD CONSTRAINT "WalletUsageFundingAllocation_amount_positive_check"
  CHECK ("amountBdt" > 0);

ALTER TABLE "billing"."WalletUsageSettlement"
  ADD CONSTRAINT "WalletUsageSettlement_amounts_valid_check"
  CHECK (
    "inputTokens" >= 0
    AND "outputTokens" >= 0
    AND "cachedInputTokens" >= 0
    AND "reasoningTokens" >= 0
    AND "providerCostUsd" >= 0
    AND "fxRateBdtPerUsd" > 0
    AND "markupPercent" BETWEEN 0 AND 100
    AND "providerCostBdt" >= 0
    AND "markupBdt" >= 0
    AND "billedAmountBdt" = "providerCostBdt" + "markupBdt"
  );

ALTER TABLE "billing"."WalletRefundRequest"
  ADD CONSTRAINT "WalletRefundRequest_amounts_valid_check"
  CHECK (
    "amountRequestedBdt" > 0
    AND (
      "amountApprovedBdt" IS NULL
      OR ("amountApprovedBdt" >= 0 AND "amountApprovedBdt" <= "amountRequestedBdt")
    )
  );

ALTER TABLE "billing"."WalletPricingRevision"
  ADD CONSTRAINT "WalletPricingRevision_values_valid_check"
  CHECK ("fxRateBdtPerUsd" > 0 AND "markupPercent" BETWEEN 0 AND 100);
