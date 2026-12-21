import { Prisma } from "@prisma/client";
import { z } from "zod";

export const WALLET_CURRENCY = "BDT";
export const WALLET_MINIMUM_TOP_UP_BDT = "50";
export const WALLET_DEFAULT_FX_RATE_BDT_PER_USD = "125";
export const WALLET_DEFAULT_MARKUP_PERCENT = "5";
export const WALLET_MAXIMUM_MARKUP_PERCENT = "100";
export const WALLET_BDT_SCALE = 8;
export const WALLET_USD_SCALE = 12;

export type WalletDecimalInput = string | number | Prisma.Decimal;

const walletTopUpAmountSchema = z.string().trim().superRefine((amount, context) => {
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) {
    context.addIssue({
      code: "custom",
      message: "Top-up amount must use BDT precision up to paisa.",
    });
    return;
  }

  if (new Prisma.Decimal(amount).lt(WALLET_MINIMUM_TOP_UP_BDT)) {
    context.addIssue({
      code: "custom",
      message: `Top-up amount must be at least BDT ${WALLET_MINIMUM_TOP_UP_BDT}.`,
    });
  }
});

export interface WalletPricingSnapshotInput {
  fxRateBdtPerUsd: WalletDecimalInput;
  markupPercent: WalletDecimalInput;
}

export interface WalletPricingSnapshot {
  fxRateBdtPerUsd: Prisma.Decimal;
  markupPercent: Prisma.Decimal;
}

export interface WalletCharge {
  providerCostUsd: Prisma.Decimal;
  fxRateBdtPerUsd: Prisma.Decimal;
  markupPercent: Prisma.Decimal;
  providerCostBdt: Prisma.Decimal;
  markupBdt: Prisma.Decimal;
  merchantChargeBdt: Prisma.Decimal;
}

export interface RefundableFundingAmounts {
  fundedBdt: WalletDecimalInput;
  spentBdt: WalletDecimalInput;
  reservedBdt: WalletDecimalInput;
  refundedBdt: WalletDecimalInput;
  refundReservedBdt: WalletDecimalInput;
}

export class WalletInsufficientBalanceError extends Error {
  readonly code = "WALLET_INSUFFICIENT_BALANCE";

  constructor() {
    super("Wallet has insufficient available balance.");
    this.name = "WalletInsufficientBalanceError";
  }
}

function toDecimal(value: WalletDecimalInput, label: string): Prisma.Decimal {
  let decimal: Prisma.Decimal;

  try {
    decimal = new Prisma.Decimal(value);
  } catch {
    throw new RangeError(`${label} must be a valid decimal amount.`);
  }

  if (!decimal.isFinite()) {
    throw new RangeError(`${label} must be finite.`);
  }

  return decimal;
}

export function parseWalletTopUpAmount(amount: string): Prisma.Decimal {
  return new Prisma.Decimal(walletTopUpAmountSchema.parse(amount));
}

export function createWalletPricingSnapshot(
  input: WalletPricingSnapshotInput
): WalletPricingSnapshot {
  const fxRate = toDecimal(input.fxRateBdtPerUsd, "FX rate");
  const markup = toDecimal(input.markupPercent, "Markup");

  if (!fxRate.gt(0) || fxRate.decimalPlaces() > 6) {
    throw new RangeError("FX rate must be positive and use at most 6 decimal places.");
  }

  if (
    markup.isNegative() ||
    markup.gt(WALLET_MAXIMUM_MARKUP_PERCENT) ||
    markup.decimalPlaces() > 4
  ) {
    throw new RangeError("Markup must be between 0 and 100 with at most 4 decimal places.");
  }

  return {
    fxRateBdtPerUsd: fxRate.toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP),
    markupPercent: markup.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP),
  };
}

export function calculateWalletCharge(
  providerCostUsdInput: WalletDecimalInput,
  pricing: WalletPricingSnapshot
): WalletCharge {
  const providerCostUsd = toDecimal(providerCostUsdInput, "Provider cost");

  if (providerCostUsd.isNegative()) {
    throw new RangeError("Provider cost cannot be negative.");
  }

  const normalizedProviderCostUsd = providerCostUsd.toDecimalPlaces(
    WALLET_USD_SCALE,
    Prisma.Decimal.ROUND_HALF_UP
  );
  const providerCostBdt = normalizedProviderCostUsd
    .mul(pricing.fxRateBdtPerUsd)
    .toDecimalPlaces(WALLET_BDT_SCALE, Prisma.Decimal.ROUND_HALF_UP);
  const merchantChargeBdt = normalizedProviderCostUsd
    .mul(pricing.fxRateBdtPerUsd)
    .mul(new Prisma.Decimal(1).plus(pricing.markupPercent.div(100)))
    .toDecimalPlaces(WALLET_BDT_SCALE, Prisma.Decimal.ROUND_HALF_UP);

  return {
    providerCostUsd: normalizedProviderCostUsd,
    fxRateBdtPerUsd: pricing.fxRateBdtPerUsd,
    markupPercent: pricing.markupPercent,
    providerCostBdt,
    markupBdt: merchantChargeBdt.minus(providerCostBdt),
    merchantChargeBdt,
  };
}

export function assertSufficientWalletBalance(
  availableBalanceBdt: WalletDecimalInput,
  requestedAmountBdt: WalletDecimalInput
): void {
  const availableBalance = toDecimal(availableBalanceBdt, "Available balance");
  const requestedAmount = toDecimal(requestedAmountBdt, "Requested amount");

  if (availableBalance.isNegative() || !requestedAmount.gt(0)) {
    throw new RangeError("Available balance must be non-negative and requested amount must be positive.");
  }

  if (availableBalance.lt(requestedAmount)) {
    throw new WalletInsufficientBalanceError();
  }
}

export function calculateRefundableAmount(
  amounts: RefundableFundingAmounts
): Prisma.Decimal {
  const funded = toDecimal(amounts.fundedBdt, "Funded amount");
  const spent = toDecimal(amounts.spentBdt, "Spent amount");
  const reserved = toDecimal(amounts.reservedBdt, "Reserved amount");
  const refunded = toDecimal(amounts.refundedBdt, "Refunded amount");
  const refundReserved = toDecimal(amounts.refundReservedBdt, "Refund-reserved amount");
  const refundable = funded.minus(spent).minus(reserved).minus(refunded).minus(refundReserved);

  if (
    funded.isNegative() ||
    spent.isNegative() ||
    reserved.isNegative() ||
    refunded.isNegative() ||
    refundReserved.isNegative() ||
    refundable.isNegative()
  ) {
    throw new RangeError("Funding lot amounts violate the refundable balance invariant.");
  }

  return refundable.toDecimalPlaces(WALLET_BDT_SCALE, Prisma.Decimal.ROUND_HALF_UP);
}

export function assertRefundAmountEligible(
  refundableAmountBdt: WalletDecimalInput,
  requestedAmountBdt: WalletDecimalInput
): Prisma.Decimal {
  const refundableAmount = toDecimal(refundableAmountBdt, "Refundable amount");
  const requestedAmount = toDecimal(requestedAmountBdt, "Requested refund amount");

  if (refundableAmount.isNegative() || !requestedAmount.gt(0)) {
    throw new RangeError("Refundable amount must be non-negative and refund request must be positive.");
  }

  if (requestedAmount.gt(refundableAmount)) {
    throw new RangeError("Requested refund exceeds the refundable funding balance.");
  }

  return requestedAmount.toDecimalPlaces(WALLET_BDT_SCALE, Prisma.Decimal.ROUND_HALF_UP);
}
