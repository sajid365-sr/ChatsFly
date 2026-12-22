"use client";

import { AccountOverview } from "./_components/AccountOverview";
import { WalletBalanceCard } from "./_components/WalletBalanceCard";
import { DangerZone } from "./_components/DangerZone";
import { BusinessSettings } from "./_components/BusinessSettings";

export default function ProfilePage() {
  return (
    <div className="space-y-6 w-full">
      <AccountOverview />
      <BusinessSettings />
      <WalletBalanceCard />
      <DangerZone />
    </div>
  );
}
