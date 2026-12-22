ALTER TABLE "billing"."WalletUsageSettlement"
  ADD COLUMN "reviewedByUserId" TEXT,
  ADD COLUMN "reviewNote" TEXT,
  ADD COLUMN "reviewedAt" TIMESTAMP(3);
