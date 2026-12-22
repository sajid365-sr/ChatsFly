import { describe, expect, it } from "vitest";

import {
  getWalletUsageObservedDays,
  isWalletLowBalance,
  WALLET_LOW_BALANCE_RUNWAY_DAYS,
} from "@/lib/domain/wallet-alert-policy";

describe("Wallet low-balance alert policy", () => {
  it("alerts at the five-day runway boundary, but not above it", () => {
    expect(isWalletLowBalance(50, 10)).toBe(true);
    expect(isWalletLowBalance(50.01, 10)).toBe(false);
    expect(isWalletLowBalance(0, 0)).toBe(false);
    expect(WALLET_LOW_BALANCE_RUNWAY_DAYS).toBe(5);
  });

  it("calculates observed usage days using UTC and caps the window at 30 days", () => {
    const now = new Date("2026-12-21T12:00:00.000Z");
    expect(getWalletUsageObservedDays(new Date("2026-12-19T23:59:00.000Z"), now)).toBe(3);
    expect(getWalletUsageObservedDays(new Date("2026-10-01T00:00:00.000Z"), now)).toBe(30);
    expect(getWalletUsageObservedDays(null, now)).toBe(0);
  });
});
