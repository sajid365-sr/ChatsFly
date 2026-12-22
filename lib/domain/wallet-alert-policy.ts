export const WALLET_USAGE_WINDOW_DAYS = 30;
export const WALLET_LOW_BALANCE_RUNWAY_DAYS = 5;

const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;

export function getWalletUsageObservedDays(firstUsageAt: Date | null, now: Date): number {
  if (!firstUsageAt) return 0;

  const firstUsageDay = Date.UTC(
    firstUsageAt.getUTCFullYear(),
    firstUsageAt.getUTCMonth(),
    firstUsageAt.getUTCDate(),
  );
  const currentDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  return Math.min(
    WALLET_USAGE_WINDOW_DAYS,
    Math.max(1, Math.floor((currentDay - firstUsageDay) / DAY_IN_MILLISECONDS) + 1),
  );
}

export function isWalletLowBalance(balance: number, dailyAverage: number): boolean {
  return (
    Number.isFinite(balance) &&
    Number.isFinite(dailyAverage) &&
    dailyAverage > 0 &&
    balance <= dailyAverage * WALLET_LOW_BALANCE_RUNWAY_DAYS
  );
}
