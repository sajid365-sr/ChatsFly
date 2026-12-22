ALTER TABLE "billing"."WalletAccount"
  ADD COLUMN "lowBalanceAppAlertAt" TIMESTAMP(3),
  ADD COLUMN "lowBalanceEmailAlertAt" TIMESTAMP(3);
