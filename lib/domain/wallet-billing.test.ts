import { describe, expect, it } from "vitest";

import {
  assertRefundAmountEligible,
  assertSufficientWalletBalance,
  calculateRefundableAmount,
  calculateWalletCharge,
  createWalletPricingSnapshot,
  parseWalletTopUpAmount,
  WalletInsufficientBalanceError,
} from "./wallet-billing";

describe("parseWalletTopUpAmount", () => {
  it("accepts the minimum and custom amounts with paisa precision", () => {
    expect(parseWalletTopUpAmount("50").toFixed(2)).toBe("50.00");
    expect(parseWalletTopUpAmount("100.01").toFixed(2)).toBe("100.01");
  });

  it.each(["49.99", "50.001", "-50", "1e2", "NaN", ""])(
    "rejects invalid top-up amount %s",
    (amount) => {
      expect(() => parseWalletTopUpAmount(amount)).toThrow();
    }
  );
});

describe("wallet pricing and charge calculation", () => {
  it("applies the BDT/USD and markup snapshots using exact decimal arithmetic", () => {
    const pricing = createWalletPricingSnapshot({
      fxRateBdtPerUsd: "125",
      markupPercent: "5",
    });

    const charge = calculateWalletCharge("0.001", pricing);

    expect(charge.providerCostBdt.toFixed(8)).toBe("0.12500000");
    expect(charge.markupBdt.toFixed(8)).toBe("0.00625000");
    expect(charge.merchantChargeBdt.toFixed(8)).toBe("0.13125000");
  });

  it("supports the configured markup bounds and rejects invalid settings", () => {
    expect(
      createWalletPricingSnapshot({ fxRateBdtPerUsd: "125", markupPercent: "0" })
        .markupPercent.toFixed(4)
    ).toBe("0.0000");
    expect(
      createWalletPricingSnapshot({ fxRateBdtPerUsd: "125", markupPercent: "100" })
        .markupPercent.toFixed(4)
    ).toBe("100.0000");
    expect(() =>
      createWalletPricingSnapshot({ fxRateBdtPerUsd: "0", markupPercent: "5" })
    ).toThrow(RangeError);
    expect(() =>
      createWalletPricingSnapshot({ fxRateBdtPerUsd: "125", markupPercent: "100.01" })
    ).toThrow(RangeError);
  });

  it("rounds a final charge to the internal BDT ledger precision", () => {
    const pricing = createWalletPricingSnapshot({
      fxRateBdtPerUsd: "125",
      markupPercent: "5",
    });

    expect(calculateWalletCharge("0.000000001", pricing).merchantChargeBdt.toFixed(8))
      .toBe("0.00000013");
  });
});

describe("wallet balance and refund eligibility", () => {
  it("allows a reservation only within the available balance", () => {
    expect(() => assertSufficientWalletBalance("100.00", "100.00")).not.toThrow();
    expect(() => assertSufficientWalletBalance("99.99", "100.00")).toThrow(
      WalletInsufficientBalanceError
    );
    expect(() => assertSufficientWalletBalance("100.00", "0")).toThrow(RangeError);
  });

  it("excludes spent, AI-reserved, refunded and refund-reserved amounts", () => {
    const refundable = calculateRefundableAmount({
      fundedBdt: "100",
      spentBdt: "40",
      reservedBdt: "10",
      refundedBdt: "5",
      refundReservedBdt: "3",
    });

    expect(refundable.toFixed(8)).toBe("42.00000000");
  });

  it("rejects funding state that would exceed the original paid amount", () => {
    expect(() =>
      calculateRefundableAmount({
        fundedBdt: "100",
        spentBdt: "50",
        reservedBdt: "40",
        refundedBdt: "10",
        refundReservedBdt: "1",
      })
    ).toThrow(RangeError);
  });

  it("allows partial and full refunds but rejects requests above the remaining paid balance", () => {
    expect(assertRefundAmountEligible("42", "20.25").toFixed(8)).toBe("20.25000000");
    expect(assertRefundAmountEligible("42", "42").toFixed(8)).toBe("42.00000000");
    expect(() => assertRefundAmountEligible("42", "42.00000001")).toThrow(RangeError);
    expect(() => assertRefundAmountEligible("42", "0")).toThrow(RangeError);
  });
});
